import { type JointPlace, select, selectJoints } from '../editor';
import type { JointShape } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  NOTHING,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import { Stroke, type Swath } from './stroke';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/**
 * How far to each side a drag paints, in CSS pixels. Less than a press reaches, so that a drag along
 * one row of joints leaves the next row out.
 */
const BRUSH = 11;

/** A stroke or press that ended before the joints it could mean were on screen. */
interface Ended {
  readonly stroke: Stroke<JointShape>;
  readonly moved: boolean;
}

/** Picks joints, and nothing else, so that the members they are on do not get in the way. */
export class JointTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  /** A press that waits until the joints it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;
  private painting = false;
  private stroke: Stroke<JointShape> | null = null;
  /** Those that wait, oldest first. */
  private ended: Ended[] = [];

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
  }

  /** Whether a drag selects all joints that it passes, and a press adds one or takes it out. */
  get paints(): boolean {
    return this.painting;
  }

  togglePaint(): void {
    this.cancel();
    this.painting = !this.painting;
  }

  override get pointed(): Pointed {
    const { stroke } = this;
    if (!this.painting) return this.pressable;
    // All of them are meant, so there is nothing to choose between.
    const picked = stroke ? [...stroke.over].map(asChoice) : this.choicesAt(this.place);
    return { target: null, among: [], picked };
  }

  /** What a press would select, or nothing if that is selected already. */
  private get pressable(): Pointed {
    const choices = this.choicesAt(this.place);
    const [only] = choices;
    if (choices.length !== 1 || only?.kind !== 'joint') return pointedAmong(choices);
    const { drawnJoints } = this.targets;
    const isSelected = drawnJoints.length === 1 && drawnJoints[0] === only.joint;
    return isSelected ? NOTHING : pointedAmong(choices);
  }

  override get brush(): readonly Swath[] {
    return this.stroke?.hasMoved ? this.stroke.swaths : [];
  }

  override get busy(): boolean {
    return this.stroke !== null;
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.choicesAt(this.place);
    this.place = at;
    if (!sameChoices(before, this.choicesAt(at))) this.options.onMarks();
  }

  override grab(at: ScreenPoint): boolean {
    if (!this.painting) return false;
    // A press lights up more than a drag from there would select.
    this.hover(null);
    this.stroke = new Stroke(at);
    this.extend(this.stroke, at);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    const { stroke } = this;
    if (!stroke || !moved) return;
    this.extend(stroke, at);
    this.follow(stroke);
    // The brush has moved, whether or not it passed anything.
    this.options.onMarks();
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    const { stroke } = this;
    if (!stroke) return;
    if (moved) this.extend(stroke, at);
    this.stroke = null;
    this.ended.push({ stroke, moved });
    this.finishEnded();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.selectPressed();
  }

  override membersDrawn(): void {
    this.selectPressed();
    this.finishEnded();
    if (this.stroke?.hasMoved) {
      this.follow(this.stroke);
      this.options.onMarks();
    }
  }

  override cancel(): void {
    this.waitingTap = null;
    this.place = null;
    this.stroke = null;
    this.ended = [];
  }

  override putDown(): void {
    this.painting = false;
  }

  override dropWaiting(): void {
    this.waitingTap = null;
    this.ended = [];
  }

  override viewMoved(): void {
    this.waitingTap = null;
    this.stroke?.interrupt();
    // A press that waits would mean another place now.
    this.ended = this.ended.filter(({ moved }) => moved);
    this.hover(null);
  }

  /** Selects the joint that was pressed, or lets the player choose between those there. */
  private selectPressed(): void {
    const { waitingTap: at, targets } = this;
    if (!at || !targets.upToDate) return;
    this.waitingTap = null;
    const { editor } = this.options;
    const choices = this.choicesAt(at);
    if (choices.length === 0) editor.apply((design) => select(design, null), false);
    this.chooser.offer(at, choices, (choice) => {
      this.chooser.close();
      if (choice.kind === 'joint') {
        editor.apply((design) => selectJoints(design, [choice.joint]), false);
      }
    });
  }

  private extend(stroke: Stroke<JointShape>, at: ScreenPoint): void {
    const place = this.options.camera.pointAt(at);
    if (place) stroke.extend(place, this.targets.reachAt(at, BRUSH));
  }

  private follow(stroke: Stroke<JointShape>): void {
    if (!this.targets.upToDate) return;
    stroke.follow(this.options.drawn().joints, (from, to, reach) =>
      this.targets.jointsAlong(from, to, reach),
    );
  }

  private finishEnded(): void {
    while (this.targets.upToDate) {
      const next = this.ended.shift();
      if (!next) return;
      if (next.moved) this.finishDrag(next.stroke);
      else this.finishPress(next.stroke.start);
    }
  }

  /** It only ever adds, so that passing over a joint twice does no harm. */
  private finishDrag(stroke: Stroke<JointShape>): void {
    this.follow(stroke);
    this.selectAll([...new Set([...this.targets.drawnJoints, ...stroke.over])]);
  }

  /** Adds what is there, or takes it out if all of it was selected. */
  private finishPress(at: ScreenPoint): void {
    const selected = this.targets.drawnJoints;
    const pressed = this.targets.jointsAt(at, REACH);
    const isTakenOut = pressed.every((joint) => selected.includes(joint));
    this.selectAll(
      isTakenOut
        ? selected.filter((joint) => !pressed.includes(joint))
        : [...new Set([...selected, ...pressed])],
    );
  }

  private selectAll(joints: readonly JointPlace[]): void {
    this.options.editor.apply((design) => selectJoints(design, joints), false);
  }

  private choicesAt(at: ScreenPoint | null): Choice[] {
    if (!at || !this.targets.upToDate) return [];
    return this.targets.jointsAt(at, REACH).map(asChoice);
  }
}

const asChoice = (joint: JointShape): Choice => ({ kind: 'joint', joint });

import { type JointPlace, select, selectJoints } from '../editor';
import type { JointShape, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  NOTHING,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/**
 * How far to each side a drag paints, in CSS pixels. Less than a press reaches, so that a drag along
 * one row of joints leaves the next row out.
 */
const BRUSH = 11;

/** A straight part of a drag. */
interface Stretch {
  readonly from: Point;
  readonly to: Point;
  /** How far to each side it paints, in metres. */
  readonly reach: number;
}

/** A drag that paints. */
interface Stroke {
  /** Where it began, for a press that does not move. */
  readonly start: ScreenPoint;
  /** Where the pointer went. On the structure, so that it still holds after a zoom. */
  readonly path: Stretch[];
  /** Where the pointer was last, or null once the view has moved under it. */
  last: Point | null;
  /** The joints along the path so far. */
  readonly over: Set<JointShape>;
  /** The drawn joints that this was worked out for, and how much of the path. */
  among: readonly JointShape[] | null;
  read: number;
}

/** A stroke or press that ended before the joints it could mean were on screen. */
interface Ended {
  readonly stroke: Stroke;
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
  private stroke: Stroke | null = null;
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
    this.stroke = {
      start: at,
      path: [],
      last: null,
      over: new Set(),
      among: null,
      read: 0,
    };
    this.extend(this.stroke, at);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    const { stroke } = this;
    if (!stroke || !moved) return;
    const before = stroke.over.size;
    this.extend(stroke, at);
    this.follow(stroke);
    if (stroke.over.size !== before) this.options.onMarks();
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
    if (this.stroke && this.stroke.path.length > 1) {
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
    // A drag goes on from where the pointer is now, without a line to there.
    if (this.stroke) this.stroke.last = null;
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

  private extend(stroke: Stroke, at: ScreenPoint): void {
    const place = this.options.camera.pointAt(at);
    if (!place) return;
    const reach = this.targets.reachAt(at, BRUSH);
    stroke.path.push({ from: stroke.last ?? place, to: place, reach });
    stroke.last = place;
  }

  /** Finds the joints along what is new of the path, or along all of it once others are drawn. */
  private follow(stroke: Stroke): void {
    if (!this.targets.upToDate) return;
    const { joints } = this.options.drawn();
    if (stroke.among !== joints) {
      stroke.over.clear();
      stroke.read = 0;
      stroke.among = joints;
    }
    for (; stroke.read < stroke.path.length; stroke.read++) {
      const stretch = stroke.path[stroke.read];
      if (!stretch) return;
      const { from, to, reach } = stretch;
      for (const joint of this.targets.jointsAlong(from, to, reach)) stroke.over.add(joint);
    }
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
  private finishDrag(stroke: Stroke): void {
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

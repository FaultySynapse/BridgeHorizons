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
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/**
 * How far to each side a drag paints, in CSS pixels. Less than a press reaches, so that a drag along
 * one row of joints leaves the next row out.
 */
const BRUSH = 11;

/** A drag that paints. It ends up as a selection once all that it passed is known. */
interface Stroke {
  /** Where the pointer was, with the first place twice. */
  readonly path: ScreenPoint[];
  /** The joints along the path so far. */
  readonly over: Set<JointShape>;
  /** The drawn joints that this was worked out for, and up to where on the path. */
  among: readonly JointShape[] | null;
  read: number;
  /** How the press ended, or null while it goes on. */
  end: 'drag' | 'press' | null;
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
    return this.stroke !== null && this.stroke.end === null;
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.choicesAt(this.place);
    this.place = at;
    if (!sameChoices(before, this.choicesAt(at))) this.options.onMarks();
  }

  override grab(at: ScreenPoint): boolean {
    if (!this.painting) return false;
    this.place = null;
    this.stroke = { path: [at, at], over: new Set(), among: null, read: 1, end: null };
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (!this.stroke || !moved) return;
    this.stroke.path.push(at);
    const before = this.stroke.over.size;
    this.follow(this.stroke);
    if (this.stroke.over.size !== before) this.options.onMarks();
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    if (!this.stroke) return;
    if (moved) this.stroke.path.push(at);
    this.stroke.end = moved ? 'drag' : 'press';
    this.finishStroke();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.selectPressed();
  }

  override membersDrawn(): void {
    this.selectPressed();
    if (this.stroke?.end) this.finishStroke();
    else if (this.stroke && this.stroke.path.length > 2) {
      this.follow(this.stroke);
      this.options.onMarks();
    }
  }

  override cancel(): void {
    this.waitingTap = null;
    this.place = null;
    this.stroke = null;
  }

  override putDown(): void {
    this.painting = false;
  }

  override dropWaiting(): void {
    this.waitingTap = null;
    if (this.stroke?.end) this.stroke = null;
  }

  override viewMoved(): void {
    this.waitingTap = null;
    this.stroke = null;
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

  /** Finds the joints along what is new of the path, or along all of it once others are drawn. */
  private follow(stroke: Stroke): void {
    if (!this.targets.upToDate) return;
    const { joints } = this.options.drawn();
    if (stroke.among !== joints) {
      stroke.over.clear();
      stroke.read = 1;
      stroke.among = joints;
    }
    for (; stroke.read < stroke.path.length; stroke.read++) {
      const [from, to] = [stroke.path[stroke.read - 1], stroke.path[stroke.read]];
      if (!from || !to) return;
      for (const joint of this.targets.jointsAlong(from, to, BRUSH)) stroke.over.add(joint);
    }
  }

  /** A drag only ever adds, so that passing over a joint twice does no harm. */
  private finishStroke(): void {
    const { stroke, targets } = this;
    const at = stroke?.path[0];
    if (!stroke || !at || !targets.upToDate) return;
    this.stroke = null;
    const selected = targets.drawnJoints;
    if (stroke.end === 'drag') {
      this.follow(stroke);
      this.selectAll([...new Set([...selected, ...stroke.over])]);
      return;
    }
    const pressed = targets.jointsAt(at, REACH);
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

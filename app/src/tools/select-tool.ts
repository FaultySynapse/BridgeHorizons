import { selectGroup } from '../editor';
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
import type { Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/**
 * How far to each side a drag reaches, in CSS pixels. Little, so that it only selects what it crosses,
 * and a drag through a row of posts leaves the deck below them.
 */
const BRUSH = 6;

/** A drag or press that ended before the members it could mean were on screen. */
interface Ended {
  readonly stroke: Stroke<number>;
  readonly moved: boolean;
}

/**
 * Selects every member that a drag crosses, to change them together. A press adds one or takes it out.
 *
 * PLACEHOLDER: which changes there are, and that a drag selects what it crosses (#227).
 */
export class SelectTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;
  /** The drag under way, over the indices of members. */
  private stroke: Stroke<number> | null = null;
  /** Those that wait, oldest first. */
  private ended: Ended[] = [];

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
  }

  /** How many members are selected, also by the drag under way. */
  get count(): number {
    return this.selected.length;
  }

  override get pointed(): Pointed {
    const picked = this.selected.map((member): Choice => ({ kind: 'member', member }));
    // While dragging all of them are meant, so there is nothing to choose between.
    const under = this.stroke ? NOTHING : pointedAmong(this.choicesAt(this.place));
    return { ...under, picked };
  }

  private get selected(): number[] {
    const { group, structure } = this.options.editor.design;
    // After members came or went, what is drawn has other indices until it catches up.
    if (this.options.drawn().members.length !== structure.members.length) return [];
    const swept = this.stroke && this.targets.upToDate ? this.stroke.over : [];
    return [...new Set([...group, ...swept])];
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
    // A press lights up more than a drag from there would select.
    this.hover(null);
    this.stroke = new Stroke(at);
    this.extend(this.stroke, at);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (!this.stroke || !moved) return;
    this.extend(this.stroke, at);
    this.follow(this.stroke);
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

  override membersDrawn(): void {
    this.finishEnded();
    if (this.stroke?.hasMoved && this.follow(this.stroke)) this.options.onMarks();
  }

  override dropWaiting(): void {
    // Escape only stops the drag under way.
    if (!this.stroke) this.ended = [];
  }

  /** A drag that ended before the one under way still counts, such as when two fingers move the view. */
  override cancel(): void {
    this.place = null;
    if (this.stroke) this.stroke = null;
    else this.ended = [];
  }

  override putDown(): void {
    this.ended = [];
  }

  override viewMoved(): void {
    this.stroke?.interrupt();
    // A press that waits would mean another place now.
    this.ended = this.ended.filter(({ moved }) => moved);
    this.hover(null);
  }

  private extend(stroke: Stroke<number>, at: ScreenPoint): void {
    const place = this.options.camera.pointAt(at);
    if (place) stroke.extend(place, this.targets.reachAt(at, BRUSH));
  }

  private follow(stroke: Stroke<number>): boolean {
    if (!this.targets.upToDate) return false;
    return stroke.follow(this.options.drawn().shapes, (from, to, reach) =>
      this.targets.membersAlong(from, to, reach),
    );
  }

  private finishEnded(): void {
    while (this.targets.upToDate) {
      const next = this.ended.shift();
      if (!next) return;
      const { stroke, moved } = next;
      if (moved) {
        this.follow(stroke);
        // It only ever adds, so that crossing a member twice does no harm.
        this.select([...this.group, ...stroke.over]);
      } else {
        this.selectPressed(stroke.start);
      }
    }
  }

  /** Adds what was pressed or takes it out, or lets the player choose between those there. */
  private selectPressed(at: ScreenPoint): void {
    const choices = this.choicesAt(at);
    // A list would be in the way of what the player went on to since.
    if (choices.length > 1 && (this.stroke || this.ended.length > 0)) return;
    this.chooser.offer(at, choices, (choice) => {
      this.chooser.close();
      if (choice.kind !== 'member') return;
      const others = this.group.filter((member) => member !== choice.member);
      const isTakenOut = others.length < this.group.length;
      this.select(isTakenOut ? others : [...others, choice.member]);
    });
  }

  private get group(): readonly number[] {
    return this.options.editor.design.group;
  }

  private select(members: Iterable<number>): void {
    this.options.editor.apply((design) => selectGroup(design, members), false);
  }

  private choicesAt(at: ScreenPoint | null): Choice[] {
    return at && this.targets.upToDate ? this.targets.choicesAsBuilt(at) : [];
  }
}

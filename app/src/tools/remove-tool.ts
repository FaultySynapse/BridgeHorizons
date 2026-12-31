import { removeMembers } from '../editor';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  NOTHING,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import { Stroke } from './stroke';
import type { Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/**
 * How far to each side a drag reaches, in CSS pixels. Little, so that it only takes what it crosses,
 * and a drag through a row of posts leaves the deck below them.
 */
const BRUSH = 4;

/** A drag or press that ended before the members it could mean were on screen. */
interface Ended {
  readonly stroke: Stroke<number>;
  readonly moved: boolean;
}

/**
 * Removes every member that a drag crosses, as one edit, or the one that is pressed.
 *
 * PLACEHOLDER: they go as soon as the drag ends, without asking (#227).
 */
export class RemoveTool extends Tool {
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

  /** How many members go if the drag ends here. */
  get sweptCount(): number {
    return this.stroke && this.targets.upToDate ? this.stroke.over.size : 0;
  }

  override get pointed(): Pointed {
    if (!this.stroke) return pointedAmong(this.choicesAt(this.place));
    if (!this.targets.upToDate) return NOTHING;
    // All of them are meant, so there is nothing to choose between.
    const picked = [...this.stroke.over].map((member): Choice => ({ kind: 'member', member }));
    return { ...NOTHING, picked };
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
    // A press lights up more than a drag from there would take.
    this.hover(null);
    this.stroke = new Stroke(at);
    this.extend(this.stroke, at);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (!this.stroke || !moved) return;
    this.extend(this.stroke, at);
    if (this.follow(this.stroke)) this.options.onMarks();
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

  override takeBack(): boolean {
    return this.ended.pop() !== undefined;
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

  /** One that changes the design makes the others wait until that is drawn. */
  private finishEnded(): void {
    while (this.targets.upToDate) {
      const next = this.ended.shift();
      if (!next) return;
      const { stroke, moved } = next;
      if (moved) {
        this.follow(stroke);
        this.remove(stroke.over);
      } else {
        this.removePressed(stroke.start);
      }
    }
  }

  /** Removes what was pressed, or lets the player choose between those there. */
  private removePressed(at: ScreenPoint): void {
    const choices = this.choicesAt(at);
    // A list would be in the way of what the player went on to since.
    if (choices.length > 1 && (this.stroke || this.ended.length > 0)) return;
    this.chooser.offer(at, choices, (choice) => {
      this.chooser.close();
      if (choice.kind === 'member') this.remove([choice.member]);
    });
  }

  private remove(members: Iterable<number>): void {
    this.options.editor.apply((design) => removeMembers(design, members));
  }

  private choicesAt(at: ScreenPoint | null): Choice[] {
    return at && this.targets.upToDate ? this.targets.choicesAsBuilt(at) : [];
  }
}

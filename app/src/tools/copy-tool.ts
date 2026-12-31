import {
  addCopies,
  confirmPattern,
  type Design,
  indicesOf,
  samePoint,
  snapToGrid,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { Member, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  NOTHING,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import type { Targets } from './targets';
import { type Span, Tool, type ToolOptions } from './tool';

interface Drag {
  readonly from: Point;
  readonly to: Point;
  /** What it copies. */
  readonly members: Member[];
  /** Whether it copies only one of those, which the player picks from a list after the drag. */
  readonly isUnclear: boolean;
}

/**
 * Repeats members along a line. A press picks a member or lets go of it, and a drag shows where the
 * first copy of all that are picked goes. More copies follow at equal steps.
 */
export class CopyTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  private picked: Member[] = [];
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;
  private drag: Drag | null = null;
  /** Presses that wait until the members they could mean are on screen, oldest first. */
  private waitingTaps: ScreenPoint[] = [];

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
  }

  /** How many members are picked. */
  get pickedCount(): number {
    return this.picked.length;
  }

  override get subject(): Subject {
    return { ...this.dragged.structure, active: null };
  }

  override get dragged(): Design {
    const { step, drag } = this;
    if (!drag || !step || drag.isUnclear) return this.options.editor.design;
    return this.withCopy(drag.members, step);
  }

  override get span(): Span | null {
    const { drag, step } = this;
    if (!drag || !step || (step.x === 0 && step.y === 0)) return null;
    return { from: drag.from, to: { x: drag.from.x + step.x, y: drag.from.y + step.y } };
  }

  override get pointed(): Pointed {
    const { drag } = this;
    if (drag?.isUnclear) return NOTHING;
    if (drag) return { ...NOTHING, picked: this.choicesOf(drag.members) };
    return {
      ...pointedAmong(this.pointedChoices(this.place)),
      picked: this.choicesOf(this.picked),
    };
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.pointedChoices(this.place);
    this.place = at;
    if (!sameChoices(before, this.pointedChoices(at))) this.options.onMarks();
  }

  /** A drag that begins on another member copies only that. Without any, it moves the view. */
  override grab(at: ScreenPoint): boolean {
    const from = this.options.camera.pointAt(at);
    const under = this.membersAt(at);
    const isOther = under.length > 0 && !under.some((member) => this.picked.includes(member));
    const members = isOther ? under : this.picked;
    if (!from || members.length === 0) return false;
    this.drag = { from, to: from, members, isUnclear: isOther && under.length > 1 };
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    const { drag, step } = this;
    const to = moved ? this.options.camera.pointAt(at) : drag?.from;
    if (!drag || !to) return;
    this.drag = { ...drag, to };
    if (!samePoint(step, this.step)) this.options.onPreview();
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    if (!this.drag) return;
    if (!moved) {
      this.drag = null;
      this.tap(at);
      return;
    }
    this.move(at, moved);
    const { drag, step } = this;
    this.cancel();
    if (!step || (step.x === 0 && step.y === 0)) return;
    if (!drag.isUnclear) {
      this.copy(drag.members, step);
      return;
    }
    const start = this.targets.pixelNear(at, drag.from);
    this.offer(start, drag.members, (member) => this.copy([member], step));
  }

  override tap(at: ScreenPoint): void {
    this.waitingTaps.push(at);
    this.membersDrawn();
  }

  override membersDrawn(): void {
    while (this.targets.upToDate) {
      const at = this.waitingTaps.shift();
      if (!at) return;
      this.offer(at, this.membersAt(at), (member) => this.toggle(member));
    }
  }

  override get busy(): boolean {
    return this.drag !== null;
  }

  /** Lets go of the member that was picked last. */
  override takeBack(): boolean {
    if (this.waitingTaps.pop()) return true;
    this.chooser.close();
    const had = this.picked.length > 0;
    this.picked = this.picked.slice(0, -1);
    if (had) this.options.onMarks();
    return had;
  }

  /** What is picked stays, so that the player can move the view with two fingers. */
  override cancel(): void {
    this.drag = null;
    this.place = null;
    this.waitingTaps = [];
  }

  override putDown(): void {
    this.picked = [];
  }

  override designChanged(): void {
    const { members } = this.options.editor.design.structure;
    this.picked = this.picked.filter((member) => members.includes(member));
    this.drag = null;
  }

  override viewMoved(): void {
    this.waitingTaps = [];
    // A drag goes on from where it is.
    if (this.busy) this.place = null;
    else this.hover(null);
  }

  /** How far the drag went, in whole steps of the grid. */
  private get step(): Point | null {
    const { drag, options } = this;
    if (!drag) return null;
    return snapToGrid({ x: drag.to.x - drag.from.x, y: drag.to.y - drag.from.y }, options.gridStep);
  }

  private withCopy(members: Member[], step: Point): Design {
    const { design } = this.options.editor;
    return addCopies(design, { originals: indicesOf(design.structure, members), step, count: 1 });
  }

  private copy(members: Member[], step: Point): void {
    const { editor } = this.options;
    const copied = this.withCopy(members, step);
    this.chooser.close();
    if (copied === editor.design) return;
    this.picked = [];
    editor.apply(() => copied);
  }

  private toggle(member: Member): void {
    this.chooser.close();
    this.picked = this.picked.includes(member)
      ? this.picked.filter((other) => other !== member)
      : [...this.picked, member];
    // What was copied before is done, because the player went on.
    this.options.editor.apply(confirmPattern, false);
    this.options.onMarks();
  }

  /** Goes on with the only one of these members, or with the one that the player picks. */
  private offer(at: ScreenPoint, members: Member[], use: (member: Member) => void): void {
    const choices = this.choicesOf(members);
    this.chooser.offer(at, choices, (choice) => {
      // By place in the list, because what is drawn can change while it is open.
      const member = members[choices.indexOf(choice)];
      if (member) use(member);
    });
  }

  private pointedChoices(at: ScreenPoint | null): Choice[] {
    return at && this.targets.upToDate ? this.choicesOf(this.membersAt(at)) : [];
  }

  private choicesOf(members: Member[]): Choice[] {
    const { members: drawn } = this.options.drawn();
    return members.map((member) => ({ kind: 'member', member: drawn.indexOf(member) }));
  }

  /** The members that a press could mean, circles first. */
  private membersAt(at: ScreenPoint): Member[] {
    const { drawn, editor } = this.options;
    const { members } = drawn();
    const found = this.targets
      .choicesAt(at)
      .flatMap((choice) => (choice.kind === 'member' ? (members[choice.member] ?? []) : []));
    // What is drawn can be a moment behind the design.
    return found.filter((member) => editor.design.structure.members.includes(member));
  }
}

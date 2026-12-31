import {
  addCopies,
  confirmPattern,
  type Design,
  indicesOf,
  samePoint,
  snapToGrid,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { Member, MemberPart, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import type { Targets } from './targets';
import { type Span, Tool, type ToolOptions } from './tool';

/**
 * Repeats members along a line. A press picks a member or lets go of it, and a drag shows where the
 * first copy of all that are picked goes. More copies follow at equal steps.
 */
export class CopyTool extends Tool {
  private readonly targets: Targets;
  private picked: Member[] = [];
  private pointedMember: Member | null = null;
  private drag: { readonly from: Point; readonly to: Point; readonly members: Member[] } | null =
    null;
  /** Presses that wait until the members they could mean are on screen, oldest first. */
  private waitingTaps: ScreenPoint[] = [];

  constructor(options: ToolOptions, targets: Targets) {
    super(options);
    this.targets = targets;
  }

  /** How many members are picked. */
  get pickedCount(): number {
    return this.picked.length;
  }

  override get subject(): Subject {
    return { ...this.dragged.structure, active: null };
  }

  override get dragged(): Design {
    const { design } = this.options.editor;
    const { step, drag } = this;
    if (!drag || !step) return design;
    return addCopies(design, {
      originals: indicesOf(design.structure, drag.members),
      step,
      count: 1,
    });
  }

  override get span(): Span | null {
    const { drag, step } = this;
    if (!drag || !step || (step.x === 0 && step.y === 0)) return null;
    return { from: drag.from, to: { x: drag.from.x + step.x, y: drag.from.y + step.y } };
  }

  override get pointed(): MemberPart[] {
    const { members, shapes } = this.options.drawn();
    const lit = this.drag ? this.drag.members : [...this.picked, this.pointedMember];
    return members.flatMap((member, index) => {
      if (!lit.includes(member)) return [];
      const areas = shapes[index]?.areas ?? [];
      return areas.map((area) => ({ member: index, area, isTrimmed: false, toggled: [] }));
    });
  }

  override hover(at: ScreenPoint | null): void {
    const pointed = at && this.targets.upToDate ? this.memberAt(at) : null;
    if (pointed === this.pointedMember) return;
    this.pointedMember = pointed;
    this.options.onMarks();
  }

  /** A drag that begins on another member copies only that. Without any, it moves the view. */
  override grab(at: ScreenPoint): boolean {
    const from = this.options.camera.pointAt(at);
    const under = this.memberAt(at);
    const members = under && !this.picked.includes(under) ? [under] : this.picked;
    if (!from || members.length === 0) return false;
    this.drag = { from, to: from, members };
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
    const { dragged } = this;
    this.cancel();
    const { editor } = this.options;
    if (dragged === editor.design) return;
    this.picked = [];
    editor.apply(() => dragged);
  }

  override tap(at: ScreenPoint): void {
    this.waitingTaps.push(at);
    this.membersDrawn();
  }

  override membersDrawn(): void {
    while (this.targets.upToDate) {
      const at = this.waitingTaps.shift();
      if (!at) return;
      const member = this.memberAt(at);
      if (!member) continue;
      this.picked = this.picked.includes(member)
        ? this.picked.filter((other) => other !== member)
        : [...this.picked, member];
      // What was copied before is done, because the player went on.
      this.options.editor.apply(confirmPattern, false);
      this.options.onMarks();
    }
  }

  override get busy(): boolean {
    return this.drag !== null;
  }

  /** Lets go of the member that was picked last. */
  override takeBack(): boolean {
    if (this.waitingTaps.pop()) return true;
    const had = this.picked.length > 0;
    this.picked = this.picked.slice(0, -1);
    if (had) this.options.onMarks();
    return had;
  }

  /** What is picked stays, so that the player can move the view with two fingers. */
  override cancel(): void {
    this.drag = null;
    this.pointedMember = null;
    this.waitingTaps = [];
  }

  override putDown(): void {
    this.picked = [];
  }

  override designChanged(): void {
    const { members } = this.options.editor.design.structure;
    this.picked = this.picked.filter((member) => members.includes(member));
    this.drag = null;
    this.pointedMember = null;
  }

  override viewMoved(): void {
    this.waitingTaps = [];
  }

  /** How far the drag went, in whole steps of the grid. */
  private get step(): Point | null {
    const { drag, options } = this;
    if (!drag) return null;
    return snapToGrid({ x: drag.to.x - drag.from.x, y: drag.to.y - drag.from.y }, options.gridStep);
  }

  /** A circle goes before what it holds together. */
  private memberAt(at: ScreenPoint): Member | null {
    const index = this.targets.circlesAt(at)[0] ?? this.targets.memberAt(at);
    const member = index === null ? undefined : this.options.drawn().members[index];
    // What is drawn can be a moment behind the design.
    return member && this.options.editor.design.structure.members.includes(member) ? member : null;
  }
}

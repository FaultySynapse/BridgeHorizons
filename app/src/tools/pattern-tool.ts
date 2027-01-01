import {
  addPattern,
  type Design,
  type Pattern,
  type PatternKind,
  patternMembers,
  railsInBox,
  samePoint,
  snapToGrid,
  usualCount,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { MaterialId, Member, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  NOTHING,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import { PatternShaping } from './pattern-shaping';
import type { Targets } from './targets';
import { type Handles, type Span, Tool, type ToolOptions } from './tool';

/** What the next pattern is. */
export interface PatternStyle {
  readonly kind: PatternKind;
  readonly material: MaterialId;
}

/**
 * Makes many members at once. A drag draws a truss from corner to corner, and a press on each of two
 * members fills the space between them. Until the player is done with what was made, it can only be
 * changed.
 */
export class PatternTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  private readonly style: () => PatternStyle;
  override readonly shaping: PatternShaping;
  /** Where the current drag began, and where the pointer is. */
  private start: Point | null = null;
  private cursor: Point | null = null;
  private moved = false;
  /** The first of the two members to fill between. */
  private first: Member | null = null;
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;
  /** Presses that wait until the members they could mean are on screen, oldest first. */
  private waitingTaps: ScreenPoint[] = [];
  private refused = false;

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser, style: () => PatternStyle) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
    this.style = style;
    this.shaping = new PatternShaping(options, targets);
  }

  /** Whether the first of two members is picked. */
  get hasFirst(): boolean {
    return this.first !== null;
  }

  /** Whether the last two members that were picked have no room between them. */
  get hasNoRoom(): boolean {
    return this.refused;
  }

  override get subject(): Subject {
    const subject = { ...this.dragged.structure, active: null };
    const { truss } = this;
    if (!truss) return subject;
    return { ...subject, members: [...subject.members, ...patternMembers(truss)] };
  }

  override get dragged(): Design {
    return this.shaping.dragged;
  }

  override get handles(): Handles {
    const { start, span, cursor, shaping } = this;
    if (start) return { points: span ? [span.from] : [], current: cursor, additions: [] };
    return { points: shaping.points, current: shaping.current ?? cursor, additions: [] };
  }

  override get span(): Span | null {
    const { start, cursor, moved, shaping } = this;
    if (shaping.holds) return shaping.span;
    return start && cursor && moved && !samePoint(start, cursor)
      ? { from: start, to: cursor }
      : null;
  }

  override get pointed(): Pointed {
    if (this.span || this.hasMade) return NOTHING;
    const pointed = pointedAmong(this.choicesAt(this.place));
    const first = this.first ? this.options.drawn().members.indexOf(this.first) : -1;
    return first === -1 ? pointed : { ...pointed, picked: [{ kind: 'member', member: first }] };
  }

  override hover(at: ScreenPoint | null): void {
    const cursor = at && (this.hasMade ? this.shaping.pointAt(at) : this.gridPointAt(at));
    const before = this.choicesAt(this.place);
    this.place = at;
    if (samePoint(cursor, this.cursor) && sameChoices(before, this.choicesAt(at))) return;
    this.cursor = cursor;
    this.options.onMarks();
  }

  override grab(at: ScreenPoint): boolean {
    if (this.hasMade) {
      if (!this.shaping.grab(at)) return false;
      this.cursor = null;
      this.options.onMarks();
      return true;
    }
    this.refused = false;
    this.start = this.gridPointAt(at);
    this.cursor = this.start;
    this.options.onMarks();
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (this.shaping.holds) {
      this.shaping.move(at, moved);
      return;
    }
    const cursor = this.gridPointAt(at);
    if (!this.start || (samePoint(cursor, this.cursor) && moved === this.moved)) return;
    this.cursor = cursor;
    this.moved = moved;
    this.options.onPreview();
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    if (this.shaping.holds) {
      this.shaping.drop(at, moved);
      return;
    }
    if (!this.start) return;
    if (!moved) {
      this.endDrag();
      this.tap(at);
      return;
    }
    this.cursor = this.gridPointAt(at);
    this.moved = true;
    const { truss } = this;
    this.cancel();
    this.first = null;
    this.refused = false;
    if (truss) this.options.editor.apply((design) => addPattern(design, truss));
  }

  override tap(at: ScreenPoint): void {
    this.refused = false;
    this.waitingTaps.push(at);
    this.membersDrawn();
  }

  override membersDrawn(): void {
    // One that changes the design makes the others wait until that is drawn.
    while (this.targets.upToDate) {
      const at = this.waitingTaps.shift();
      if (!at) return;
      const choices = this.choicesAt(at);
      if (choices.length === 0) this.pick(null);
      this.chooser.offer(at, choices, (choice) => {
        if (choice.kind === 'member')
          this.pick(this.options.drawn().members[choice.member] ?? null);
      });
    }
  }

  override get busy(): boolean {
    return this.start !== null || this.shaping.holds;
  }

  override takeBack(): boolean {
    if (this.waitingTaps.pop()) return true;
    if (!this.first) return false;
    this.pickFirst(null);
    return true;
  }

  /** The first member stays picked, so that the player can move the view with two fingers. */
  override cancel(): void {
    this.shaping.cancel();
    this.endDrag();
    this.place = null;
    this.waitingTaps = [];
  }

  override putDown(): void {
    this.first = null;
    this.refused = false;
  }

  override designChanged(): void {
    this.shaping.cancel();
    // It can be gone, such as after an undo.
    const { members } = this.options.editor.design.structure;
    if (this.first && (this.hasMade || !members.includes(this.first))) this.first = null;
    this.refused = false;
  }

  override viewMoved(): void {
    this.waitingTaps = [];
    // A drag goes on from where it is.
    if (this.busy) this.place = null;
    else this.hover(null);
  }

  /** Whether there is a pattern that can still change. */
  private get hasMade(): boolean {
    return this.options.editor.design.pattern !== null;
  }

  /** The truss that would be drawn if the drag ended here. */
  private get truss(): Pattern | null {
    const { options } = this;
    const span = this.start && this.span;
    const { heightOf, limits } = options.patterns;
    const height = heightOf(this.style().material);
    const rails = span && railsInBox(span.from, span.to, height, limits.narrowest);
    return rails && this.patternOn(rails, true);
  }

  private patternOn(rails: Pattern['rails'], ownRails: boolean): Pattern {
    const { kind, material } = this.style();
    const { heightOf, limits } = this.options.patterns;
    const count = usualCount(kind, rails, limits.mostSteps);
    return { kind, material, count, height: heightOf(material), rails, ownRails };
  }

  /** A press beside all members, or on the first one again, lets go of that. */
  private pick(member: Member | null): void {
    const { first } = this;
    if (!first || !member || member === first) {
      this.pickFirst(member === first ? null : member);
      return;
    }
    const [a, b] = [this.railOf(first), this.railOf(member)];
    this.pickFirst(null);
    if (!a || !b) return;
    const { editor } = this.options;
    const before: Design = editor.design;
    editor.apply((design) => addPattern(design, this.patternOn([a, b], false)));
    this.refused = editor.design === before;
    if (this.refused) this.options.onMarks();
  }

  private pickFirst(member: Member | null): void {
    this.chooser.close();
    this.first = member;
    this.refused = false;
    this.options.onMarks();
  }

  /** The middle of a member, also where its thickness lies beside its line. */
  private railOf(member: Member): Pattern['rails'][0] | null {
    const { members, shapes } = this.options.drawn();
    const axis = shapes[members.indexOf(member)]?.axis;
    return axis && axis.length > 1 ? axis : null;
  }

  /** The members at a pixel that something can be built along. Ready-made shapes cannot. */
  private choicesAt(at: ScreenPoint | null): Choice[] {
    if (!at || !this.targets.upToDate) return [];
    return this.targets.pathsAt(at);
  }

  private endDrag(): void {
    this.start = null;
    this.cursor = null;
    this.moved = false;
  }

  private gridPointAt(at: ScreenPoint): Point | null {
    const point = this.options.camera.pointAt(at);
    return point && snapToGrid(point, this.options.gridStep());
  }
}

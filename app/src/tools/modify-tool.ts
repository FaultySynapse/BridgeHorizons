import { type Design, isCircle, select, selectedMember, selectJoint } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { ScreenPoint } from '../ui/gestures';
import {
  type Choice,
  type Chooser,
  hasChoice,
  type Pointed,
  pointedAmong,
  sameChoices,
} from './choices';
import { Shaping } from './shaping';
import type { Targets } from './targets';
import { type Handles, type Span, Tool, type ToolOptions } from './tool';

/** Selects a member or a joint, and shapes the selected member. What is left when no tool is picked. */
export class ModifyTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  override readonly shaping: Shaping;
  /** A press that waits until the members it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;
  /** The same for a press on a point that was selected already. */
  private waitingAgain: ScreenPoint | null = null;
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
    this.shaping = new Shaping(options, targets);
  }

  override designChanged(): void {
    this.shaping.cancel();
  }

  override membersDrawn(): void {
    const { waitingAgain } = this;
    if (waitingAgain && this.targets.upToDate) {
      this.waitingAgain = null;
      this.pressSelected(waitingAgain, false);
    }
    this.selectPressed();
  }

  override get subject(): Subject {
    return this.shaping.subject;
  }

  override get handles(): Handles {
    return this.shaping.handles;
  }

  override get span(): Span | null {
    return this.shaping.span;
  }

  override get dragged(): Design {
    return this.shaping.dragged;
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.choicesAt(this.place);
    this.place = at;
    this.shaping.hover(at);
    if (!sameChoices(before, this.choicesAt(at))) this.options.onMarks();
  }

  override get pointed(): Pointed {
    return pointedAmong(this.choicesAt(this.place));
  }

  override grab(at: ScreenPoint): boolean {
    this.dropWaiting();
    return this.shaping.grab(at);
  }

  override move(at: ScreenPoint, moved: boolean): void {
    this.shaping.move(at, moved);
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    const grip = this.shaping.drop(at, moved);
    if (grip) this.pressSelected(at, grip.on === 'point' && !grip.again);
  }

  override get busy(): boolean {
    return this.shaping.holds;
  }

  override cancel(): void {
    this.dropWaiting();
    this.place = null;
    this.shaping.cancel();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.selectPressed();
  }

  override dropWaiting(): void {
    this.waitingTap = null;
    this.waitingAgain = null;
  }

  /** A waiting press would mean another place now. */
  override viewMoved(): void {
    this.dropWaiting();
    this.hover(null);
  }

  /**
   * A press on the selected member that did not move. On its path or a dot it means a point near it,
   * or what is under it. `selects` says that it has just selected a point, which is then all that it
   * means, unless another is as near.
   */
  private pressSelected(at: ScreenPoint, selects: boolean): void {
    const { selection } = this.options.editor.design;
    if (!selection) return;
    const points = this.pointsAt(at);
    const isNew = !points.some(({ point }) => point === selection.point);
    if (points.length > 0 && (selects || isNew)) {
      this.offer(at, points);
      return;
    }
    if (!this.targets.upToDate) {
      if (points.length === 0) this.tap(at);
      else this.waitingAgain = at;
      return;
    }
    // A press can be a little beside the point, and still means what that lies on.
    const point = selectedMember(this.options.editor.design)?.stations[points[0]?.point ?? -1];
    const under = point ? this.targets.pixelNear(at, point.position) : at;
    const choices = this.targets.choicesAt(under);
    const here = this.targets.choicesAt(at).filter((choice) => !hasChoice(choices, choice));
    const others = [...choices, ...here];
    const isAlone = others.every(
      (choice) => choice.kind === 'member' && choice.member === selection.member,
    );
    // With nothing else there, a point stays selected. So does a circle after a press beside it.
    if (others.length > 0 && !(isAlone && points.length > 0))
      this.offer(at, [...points, ...others]);
  }

  /** The points of the selected member that a press could mean. */
  private pointsAt(at: ScreenPoint): (Choice & { kind: 'point' })[] {
    const { selection } = this.options.editor.design;
    // A circle has no point besides itself.
    if (!selection || isCircle(selectedMember(this.options.editor.design))) return [];
    const { member } = selection;
    return this.shaping.pointsAt(at).map((point) => ({ kind: 'point', member, point }));
  }

  private selectPressed(): void {
    const { waitingTap: at, targets } = this;
    if (!at) return;
    const { editor, drawn } = this.options;
    const choices = targets.choicesAt(at);
    if (targets.upToDate) {
      this.waitingTap = null;
      if (choices.length === 0) editor.apply((design) => select(design, null), false);
      this.offer(at, choices);
      return;
    }
    // What is drawn can be a moment behind the design, such as right after a member is finished.
    // Then only a single member that has not changed since is a sure answer.
    const [only] = choices;
    if (choices.length > 1 || (only && only.kind !== 'member')) return;
    const { members } = editor.design.structure;
    const before = drawn().members;
    const target = only && before[only.member];
    const member = target ? members.indexOf(target) : -1;
    if (member === -1 && before !== members) return;
    this.waitingTap = null;
    editor.apply((design) => select(design, member === -1 ? null : { member, point: null }), false);
  }

  private offer(at: ScreenPoint, choices: readonly Choice[]): void {
    this.chooser.offer(at, choices, (choice) => {
      this.chooser.close();
      this.options.editor.apply((design) => selectChoice(design, choice), false);
    });
  }

  /** What a press would mean, or nothing if that is selected already. */
  private choicesAt(at: ScreenPoint | null): Choice[] {
    if (!at || this.shaping.holds || !this.targets.upToDate) return [];
    const { selection } = this.options.editor.design;
    // Its points show where they are. What is under them takes another press.
    if (this.pointsAt(at).length > 0) return [];
    const choices = this.targets.choicesAt(at);
    const [only] = choices;
    const isSelected = only?.kind === 'member' && only.member === selection?.member;
    return choices.length === 1 && isSelected ? [] : choices;
  }
}

function selectChoice(design: Design, choice: Choice): Design {
  switch (choice.kind) {
    case 'joint':
      return selectJoint(design, choice.joint);
    case 'member':
      return select(design, { member: choice.member, point: null });
    case 'point':
      return select(design, { member: choice.member, point: choice.point });
    case 'part':
      return design;
  }
}

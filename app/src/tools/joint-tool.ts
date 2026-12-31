import { select, selectJoint } from '../editor';
import type { ScreenPoint } from '../ui/gestures';
import { type Choice, type Chooser, type Pointed, pointedAmong, sameChoices } from './choices';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/** Picks joints, and nothing else, so that the members they are on do not get in the way. */
export class JointTool extends Tool {
  private readonly targets: Targets;
  private readonly chooser: Chooser;
  /** A press that waits until the joints it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;
  /** Where the pointer is. */
  private place: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets, chooser: Chooser) {
    super(options);
    this.targets = targets;
    this.chooser = chooser;
  }

  override get pointed(): Pointed {
    return pointedAmong(this.choicesAt(this.place));
  }

  override hover(at: ScreenPoint | null): void {
    const before = this.choicesAt(this.place);
    this.place = at;
    if (!sameChoices(before, this.choicesAt(at))) this.options.onMarks();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.membersDrawn();
  }

  /** Selects the joint that was pressed, or lets the player choose between those there. */
  override membersDrawn(): void {
    const { waitingTap: at, targets } = this;
    if (!at || !targets.upToDate) return;
    this.waitingTap = null;
    const { editor } = this.options;
    const choices = this.choicesAt(at);
    if (choices.length === 0) editor.apply((design) => select(design, null), false);
    this.chooser.offer(at, choices, (choice) => {
      this.chooser.close();
      if (choice.kind === 'joint') {
        editor.apply((design) => selectJoint(design, choice.joint), false);
      }
    });
  }

  override cancel(): void {
    this.waitingTap = null;
    this.place = null;
  }

  override dropWaiting(): void {
    this.waitingTap = null;
  }

  override viewMoved(): void {
    this.dropWaiting();
    this.hover(null);
  }

  private choicesAt(at: ScreenPoint | null): Choice[] {
    if (!at || !this.targets.upToDate) return [];
    return this.targets.jointsAt(at, REACH).map((joint) => ({ kind: 'joint', joint }));
  }
}

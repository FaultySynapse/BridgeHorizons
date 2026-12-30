import { select, selectJoint } from '../editor';
import type { ScreenPoint } from '../ui/gestures';
import { REACH, type Targets } from './targets';
import { Tool, type ToolOptions } from './tool';

/** Picks joints, and nothing else, so that the members they are on do not get in the way. */
export class JointTool extends Tool {
  private readonly targets: Targets;
  /** A press that waits until the joints it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    super(options);
    this.targets = targets;
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.membersDrawn();
  }

  /** Selects the joint that was pressed. Pressing the same place again goes round all joints there. */
  override membersDrawn(): void {
    const { waitingTap: at, targets } = this;
    if (!at || !targets.upToDate) return;
    this.waitingTap = null;
    const found = targets.jointsAt(at, REACH);
    const current = targets.drawnJoint;
    const next = found[current ? (found.indexOf(current) + 1) % found.length : 0];
    const { editor } = this.options;
    editor.apply((design) => (next ? selectJoint(design, next) : select(design, null)), false);
  }

  override cancel(): void {
    this.waitingTap = null;
  }

  override viewMoved(): void {
    this.waitingTap = null;
  }
}

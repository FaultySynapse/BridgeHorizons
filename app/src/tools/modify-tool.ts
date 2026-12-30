import { type Design, select, selectJoint } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { JointShape } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { Shaping } from './shaping';
import { CROWDED_REACH, REACH, type Targets } from './targets';
import { type Handles, type Span, Tool, type ToolOptions } from './tool';

/** Selects a member or a joint, and shapes the selected member. What is left when no tool is picked. */
export class ModifyTool extends Tool {
  private readonly targets: Targets;
  private readonly shaping: Shaping;
  /** A press that waits until the members it could mean are on screen. */
  private waitingTap: ScreenPoint | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    super(options);
    this.targets = targets;
    this.shaping = new Shaping(options, targets, (at) => options.hasOther(at));
  }

  override designChanged(): void {
    this.shaping.cancel();
  }

  override membersDrawn(): void {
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
    this.shaping.hover(at);
  }

  override grab(at: ScreenPoint): boolean {
    this.waitingTap = null;
    return this.shaping.grab(at);
  }

  override move(at: ScreenPoint, moved: boolean): void {
    this.shaping.move(at, moved);
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    const grip = this.shaping.drop(at, moved);
    if (!grip) return;
    if (grip.on !== 'point') this.pressDot(at);
    // Points lie on joints, so pressing one again goes on to what is under it.
    else if (grip.again && this.targets.upToDate && !this.pressCircle(at)) this.pressJoint(at);
  }

  override get busy(): boolean {
    return this.shaping.holds;
  }

  override cancel(): void {
    this.waitingTap = null;
    this.shaping.cancel();
  }

  override tap(at: ScreenPoint): void {
    this.waitingTap = at;
    this.selectPressed();
  }

  /** A waiting press would mean another place now. */
  override viewMoved(): void {
    this.waitingTap = null;
  }

  /** A press on the path or a dot that did not move, and so means a point near it or what is under it. */
  private pressDot(at: ScreenPoint): void {
    const { editor, camera } = this.options;
    const { selection } = editor.design;
    const place = camera.pointAt(at);
    const point = place && this.shaping.pointAt(at, place, REACH);
    if (selection && point !== null && point !== selection.point) {
      editor.apply((design) => select(design, { member: selection.member, point }), false);
    } else if (point !== null) {
      if (this.targets.upToDate) this.pressJoint(at);
    } else if (this.jointsAt(at).length > 0 || this.targets.memberAt(at) !== null) {
      this.tap(at);
    }
    // With nothing there, such as beside a circle, the member stays selected.
  }

  private selectPressed(): void {
    if (!this.waitingTap) return;
    if (this.targets.upToDate) {
      if (this.pressCircle(this.waitingTap) || this.pressJoint(this.waitingTap)) {
        this.waitingTap = null;
        return;
      }
    } else if (this.jointsAt(this.waitingTap).length > 0) {
      return;
    }
    const { editor } = this.options;
    const { members } = editor.design.structure;
    const drawn = this.options.drawn().members;
    const hit = this.targets.memberAt(this.waitingTap);
    const target = hit === null ? undefined : drawn[hit];
    const member = target ? members.indexOf(target) : -1;
    // What is drawn can be a moment behind the design, such as right after a member is finished.
    // Then only a member that has not changed since is a sure answer.
    if (member === -1 && drawn !== members) return;
    this.waitingTap = null;
    editor.apply((design) => select(design, member === -1 ? null : { member, point: null }), false);
  }

  private jointsAt(at: ScreenPoint): JointShape[] {
    return this.targets.jointsAt(at, CROWDED_REACH);
  }

  /**
   * Selects the joint at a pixel, or the next one there. Returns false when past the last. What is
   * drawn must be up to date.
   */
  private pressJoint(at: ScreenPoint): boolean {
    const found = this.jointsAt(at);
    const current = this.targets.drawnJoint;
    const next = found[current ? found.indexOf(current) + 1 : 0];
    if (next) this.options.editor.apply((design) => selectJoint(design, next), false);
    return next !== undefined;
  }

  /**
   * Selects the circle at a pixel, or the next one there. They lie on the joints with all that they
   * go through, so they go before those. Returns false when past the last. What is
   * drawn must be up to date.
   */
  private pressCircle(at: ScreenPoint): boolean {
    const { editor } = this.options;
    const { design } = editor;
    // From one of the joints there, it goes on to the next.
    if (design.joint) return false;
    const under = this.targets.circlesAt(at);
    const member = under[under.indexOf(design.selection?.member ?? -1) + 1];
    if (member === undefined) return false;
    editor.apply((design) => select(design, { member, point: null }), false);
    return true;
  }
}

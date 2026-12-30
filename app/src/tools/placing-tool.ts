import {
  beginMember,
  type Design,
  type MemberStyle,
  placePoint,
  previewDraft,
  samePoint,
  snapToGrid,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { type Handles, Tool } from './tool';

/** A tool where each press places a point of a new member, which shows while the pointer moves. */
export abstract class PlacingTool extends Tool {
  protected abstract get style(): MemberStyle;
  /** Height of a new point. */
  protected abstract get height(): number;
  protected abstract get gridStep(): number;

  private cursor: Point | null = null;
  /** Whether the current press began with this tool, and so places a point. */
  private placing = false;

  override get subject(): Subject {
    return { ...super.subject, active: previewDraft(this.drawing, this.cursor, this.height) };
  }

  override get handles(): Handles {
    const points = this.drawing.draft?.stations.map(({ position }) => position) ?? [];
    return { points, current: this.cursor, additions: [] };
  }

  override hover(at: ScreenPoint | null): void {
    this.aim(at);
  }

  override grab(at: ScreenPoint): boolean {
    this.placing = true;
    this.aim(at);
    return true;
  }

  override move(at: ScreenPoint): void {
    if (this.placing) this.aim(at);
  }

  override drop(at: ScreenPoint): void {
    if (!this.placing) return;
    const point = this.gridPointAt(at);
    this.cancel();
    if (!point) return;
    const { style, height } = this;
    this.options.editor.apply((design) => placePoint(beginMember(design, style), point, height));
  }

  override cancel(): void {
    this.cursor = null;
    this.placing = false;
  }

  /** The design with a member begun. Its first point is what makes that an edit. */
  private get drawing(): Design {
    return beginMember(this.options.editor.design, this.style);
  }

  /** Shows where a point would go. */
  private aim(at: ScreenPoint | null): void {
    const next = at && this.gridPointAt(at);
    if (samePoint(next, this.cursor)) return;
    this.cursor = next;
    this.options.onPreview();
  }

  private gridPointAt(at: ScreenPoint): Point | null {
    const point = this.options.camera.pointAt(at);
    return point && snapToGrid(point, this.gridStep);
  }
}

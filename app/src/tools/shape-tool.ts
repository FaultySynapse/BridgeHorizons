import { addMember, type MemberStyle, samePoint, snapToGrid } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { Member, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { type Handles, Tool, type ToolOptions } from './tool';

/**
 * Adds a ready-made shape. PLACEHOLDER: one press places a circle. The core has other shapes, which
 * nothing offers yet (#158).
 */
export class ShapeTool extends Tool {
  private readonly style: () => MemberStyle;
  /** Where the shape would go. */
  private cursor: Point | null = null;
  /** Whether the current press began with this tool, and so places a shape. */
  private placing = false;

  constructor(options: ToolOptions, style: () => MemberStyle) {
    super(options);
    this.style = style;
  }

  override get subject(): Subject {
    return { ...super.subject, active: this.cursor && this.circleAt(this.cursor) };
  }

  override get handles(): Handles {
    return { points: [], current: this.cursor, additions: [] };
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
    if (point) this.options.editor.apply((design) => addMember(design, this.circleAt(point)));
  }

  override get busy(): boolean {
    return this.placing;
  }

  override cancel(): void {
    this.cursor = null;
    this.placing = false;
  }

  private circleAt(position: Point): Member {
    const { material } = this.style();
    const stations = [{ position, height: this.options.circle.size }];
    return { material, curve: 'circle', stations };
  }

  private aim(at: ScreenPoint | null): void {
    const next = at && this.gridPointAt(at);
    if (samePoint(next, this.cursor)) return;
    this.cursor = next;
    this.options.onPreview();
  }

  private gridPointAt(at: ScreenPoint): Point | null {
    const point = this.options.camera.pointAt(at);
    return point && snapToGrid(point, this.options.circle.gridStep);
  }
}

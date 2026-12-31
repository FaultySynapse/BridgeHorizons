import { addMember, circleAt, samePoint, shapeAround, shapeBetween, snapToGrid } from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { MaterialId, Member, Point, ShapeType } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { type Handles, type Span, Tool, type ToolOptions } from './tool';

/** What the next shape is. */
export interface NewShape {
  readonly shape: ShapeType;
  readonly material: MaterialId;
}

/**
 * Adds a ready-made shape. One press places it at a common size. A drag draws it from one end to the
 * other, except for a circle, which follows the pointer because its place matters most.
 */
export class ShapeTool extends Tool {
  private readonly next: () => NewShape;
  /** Where the pointer is. */
  private cursor: Point | null = null;
  /** Where the current press began, if that was with this tool. */
  private start: Point | null = null;
  /** Whether that press has become a drag. */
  private moved = false;

  constructor(options: ToolOptions, next: () => NewShape) {
    super(options);
    this.next = next;
  }

  override get subject(): Subject {
    return { ...super.subject, active: this.shape };
  }

  override get handles(): Handles {
    const { span, cursor } = this;
    return { points: span ? [span.from] : [], current: cursor, additions: [] };
  }

  /** From one end to the other, once a drag has set them apart. */
  override get span(): Span | null {
    const { start, cursor, moved } = this;
    if (!start || !cursor || !moved || samePoint(start, cursor)) return null;
    return this.next().shape === 'circle' ? null : { from: start, to: cursor };
  }

  override hover(at: ScreenPoint | null): void {
    this.aim(at, false);
  }

  override grab(at: ScreenPoint): boolean {
    this.start = this.gridPointAt(at);
    this.aim(at, false);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (this.start) this.aim(at, moved);
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    if (!this.start) return;
    this.cursor = this.gridPointAt(at);
    this.moved = moved;
    const { shape } = this;
    this.cancel();
    if (shape) this.options.editor.apply((design) => addMember(design, shape));
  }

  override get busy(): boolean {
    return this.start !== null;
  }

  override cancel(): void {
    this.cursor = null;
    this.start = null;
    this.moved = false;
  }

  /** The shape as it would be if the press ended here. */
  private get shape(): Member | null {
    const { cursor, start, span } = this;
    const { shapes } = this.options;
    const { shape, material } = this.next();
    if (!cursor) return null;
    if (shape === 'circle') return circleAt(material, cursor, shapes.circle);
    if (span) return shapeBetween(shape, material, span.from, span.to);
    return shapeAround(shape, material, start ?? cursor, shapes.length);
  }

  private aim(at: ScreenPoint | null, moved: boolean): void {
    const cursor = at && this.gridPointAt(at);
    if (samePoint(cursor, this.cursor) && moved === this.moved) return;
    this.cursor = cursor;
    this.moved = moved;
    this.options.onPreview();
  }

  private gridPointAt(at: ScreenPoint): Point | null {
    const point = this.options.camera.pointAt(at);
    return point && snapToGrid(point, this.options.shapes.gridStep);
  }
}

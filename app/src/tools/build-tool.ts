import {
  addNewMember,
  type Design,
  type MemberStyle,
  memberBetween,
  samePoint,
  select,
  snapToGrid,
  startMember,
} from '../editor';
import type { Subject } from '../editor/live-shapes';
import type { Member, Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { Shaping } from './shaping';
import type { Targets } from './targets';
import { type Handles, type Span, Tool, type ToolOptions } from './tool';

/**
 * Draws a new member with one drag from its start to its end, or by pressing both. After that it can
 * be shaped by dragging it, until the player draws the next one elsewhere or says that it is done.
 */
export class BuildTool extends Tool {
  private readonly style: () => MemberStyle;
  private readonly shaping: Shaping;
  /** Where the current press began, if that is to draw. */
  private pressed: Point | null = null;
  /** Where the next point would go. */
  private cursor: Point | null = null;

  constructor(options: ToolOptions, targets: Targets, style: () => MemberStyle) {
    super(options);
    this.style = style;
    // Nothing else can be picked with this tool.
    this.shaping = new Shaping(options, targets, () => false);
  }

  override get subject(): Subject {
    if (this.shaping.holds) return this.shaping.subject;
    return { ...super.subject, active: this.preview };
  }

  override get handles(): Handles {
    const { start, preview, cursor } = this;
    if (start) {
      // The middle shows where an arch would have its top.
      const [a, b] = preview?.stations ?? [];
      const middle = a && b && middleOf(a.position, b.position);
      return { points: [start], current: cursor, additions: middle ? [middle] : [] };
    }
    const { points, current, additions } = this.shaping.handles;
    return { points, current: cursor ?? current, additions };
  }

  override get span(): Span | null {
    if (this.shaping.holds) return this.shaping.span;
    const { start, cursor } = this;
    return start && cursor && !samePoint(start, cursor) ? { from: start, to: cursor } : null;
  }

  override get dragged(): Design {
    return this.shaping.dragged;
  }

  override hover(at: ScreenPoint | null): void {
    const isOver = !this.start && this.shaping.hover(at);
    this.aim(isOver ? null : at);
  }

  override grab(at: ScreenPoint): boolean {
    if (!this.start && this.shaping.grab(at)) {
      this.cursor = null;
      return true;
    }
    this.pressed = this.gridPointAt(at);
    this.aim(at);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    if (this.shaping.holds) this.shaping.move(at, moved);
    else if (this.pressed) this.aim(at);
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    const { editor, height } = this.options;
    if (this.shaping.holds) {
      const grip = this.shaping.drop(at, moved);
      if (grip?.on !== 'path') return;
      // The controls are for the whole member again.
      editor.apply((design) => {
        const { selection } = design;
        return selection ? select(design, { ...selection, point: null }) : design;
      }, false);
      return;
    }
    const { start, pressed } = this;
    const end = this.gridPointAt(at);
    this.cancel();
    if (!pressed || !start || !end) return;
    if (!moved && !editor.design.draft) {
      editor.apply((design) => startMember(design, this.style(), end));
      return;
    }
    const member = memberBetween(this.style(), start, end, height);
    if (member) editor.apply((design) => addNewMember(design, member));
  }

  override cancel(): void {
    this.pressed = null;
    this.cursor = null;
    this.shaping.cancel();
  }

  override designChanged(): void {
    this.shaping.cancel();
  }

  /** Where the member that is being drawn begins. */
  private get start(): Point | null {
    return this.options.editor.design.draft?.start ?? this.pressed;
  }

  /** That member as it would be if it ended at the cursor. */
  private get preview(): Member | null {
    const { start, cursor } = this;
    return start && cursor && memberBetween(this.style(), start, cursor, this.options.height);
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
    return point && snapToGrid(point, this.options.gridStep);
  }
}

function middleOf(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

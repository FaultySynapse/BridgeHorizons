import {
  canMovePattern,
  type Design,
  movePattern,
  movePatternPoint,
  patternPoints,
  rounded,
  samePoint,
  snapToGrid,
} from '../editor';
import { pointWithin } from '../editor/hit';
import { distance, SAME_PLACE } from '../editor/rails';
import type { Point } from '../engine';
import type { ScreenPoint } from '../ui/gestures';
import { REACH, type Targets } from './targets';
import type { Pull, Pullable, Span, ToolOptions } from './tool';

interface Drag {
  /** Which of the points of the pattern. */
  readonly index: number;
  /** Where the press began, on the drawing plane. */
  readonly from: Point;
  /** Where the point was. */
  readonly start: Point;
  /** Where it would go. */
  readonly to: Point;
}

/** Changes the pattern or copies that were just made, by dragging their points or from a button. */
export class PatternShaping implements Pullable {
  private readonly options: ToolOptions;
  private readonly targets: Targets;
  /** The point that is dragged, or `button` while that is held. */
  private drag: Drag | 'button' | null = null;
  /** The design as it would be if the drag ended now, or null if that changes nothing. */
  private result: Design | null = null;

  constructor(options: ToolOptions, targets: Targets) {
    this.options = options;
    this.targets = targets;
  }

  get holds(): boolean {
    return this.drag !== null;
  }

  get pulls(): Pull | null {
    return this.drag === 'button' ? 'pattern' : null;
  }

  get dragged(): Design {
    return this.result ?? this.options.editor.design;
  }

  get points(): Point[] {
    return patternPoints(this.dragged).map(({ at }) => at);
  }

  /** The point that is dragged, or null. */
  get current(): Point | null {
    return this.points[this.moving ?? -1] ?? null;
  }

  /** How far the pattern moved, or else how far the dragged point is from what it belongs to. */
  get span(): Span | null {
    const { drag, result } = this;
    if (!drag || !result) return null;
    const after = patternPoints(result)[this.moving ?? 0];
    const from = drag === 'button' ? patternPoints(this.options.editor.design)[0]?.at : after?.from;
    return from && after ? { from, to: after.at } : null;
  }

  /**
   * The index of the point that is dragged, or null. Where two members meet, each has an end there, and
   * the one that can follow the pointer moves.
   */
  private get moving(): number | null {
    const { drag, points } = this;
    if (!drag || drag === 'button') return null;
    const before = patternPoints(this.options.editor.design);
    const off = points.map((point, i) =>
      distance(before[i]?.at, drag.start) < SAME_PLACE ? distance(point, drag.to) : Infinity,
    );
    const least = Math.min(...off);
    return (off[drag.index] ?? Infinity) <= least ? drag.index : off.indexOf(least);
  }

  /** The point of the new pattern that a press would take hold of. */
  pointAt(at: ScreenPoint): Point | null {
    return this.points[this.indexAt(at) ?? -1] ?? null;
  }

  /** Takes hold of a point. Returns whether there is one. */
  grab(at: ScreenPoint): boolean {
    const index = this.indexAt(at);
    const from = this.options.camera.pointAt(at);
    const start = this.points[index ?? -1];
    if (index === null || !from || !start) return false;
    this.drag = { index, from, start, to: start };
    return true;
  }

  move(at: ScreenPoint, moved: boolean): void {
    const { drag } = this;
    if (!drag || drag === 'button') return;
    const { camera, editor, gridStep } = this.options;
    const { index, from, start } = drag;
    const now = moved ? camera.pointAt(at) : from;
    if (!now) return;
    // By as much as the pointer did, so that it does not jump to an off-centre press.
    const place = { x: start.x + now.x - from.x, y: start.y + now.y - from.y };
    // The step from the originals to the first copy is on the grid. Their middle need not be.
    const origin = editor.design.copies && patternPoints(editor.design)[index]?.from;
    const { x, y } = origin ?? { x: 0, y: 0 };
    const snapped = snapToGrid({ x: place.x - x, y: place.y - y }, gridStep);
    // Rounded like the points, so that the same place is the same.
    const to = moved ? { x: rounded(x + snapped.x), y: rounded(y + snapped.y) } : start;
    this.drag = { ...drag, to };
    this.show(samePoint(to, start) ? null : movePatternPoint(editor.design, index, to));
  }

  /** Lets go. A press that did not move changes nothing. */
  drop(at: ScreenPoint, moved: boolean): void {
    this.move(at, moved);
    this.release();
  }

  hold(pull: Pull): boolean {
    if (this.holds || pull !== 'pattern') return false;
    if (!canMovePattern(this.options.editor.design)) return false;
    this.drag = 'button';
    return true;
  }

  pull(from: ScreenPoint, to: ScreenPoint): void {
    if (this.drag !== 'button') return;
    const { camera, editor, fineness, shapes } = this.options;
    const [a, b] = [camera.pointAt(from), camera.pointAt(to)];
    if (!a || !b) return;
    const far = { x: (b.x - a.x) * fineness, y: (b.y - a.y) * fineness };
    const by = snapToGrid(far, shapes.gridStep);
    this.show(by.x === 0 && by.y === 0 ? null : movePattern(editor.design, by));
  }

  release(): void {
    const { result, points } = this;
    this.cancel();
    // An end can be dragged past the end of its member, and so stay where it was.
    if (result && this.isElsewhere(points)) this.options.editor.apply(() => result);
  }

  step(pull: Pull, across: number, up: number): void {
    if (this.holds || pull !== 'pattern') return;
    const { editor, shapes } = this.options;
    const by = { x: across * shapes.gridStep, y: up * shapes.gridStep };
    editor.apply((design) => movePattern(design, by));
  }

  /** Forgets the press. It belongs to the design it began in, so also call this when that changes. */
  cancel(): void {
    this.drag = null;
    this.result = null;
  }

  /** Where nothing would be left of the pattern, it waits at the last place that is possible. */
  private show(next: Design | null): void {
    if (next === this.options.editor.design) return;
    const before = this.points;
    this.result = next;
    if (this.isElsewhere(before)) this.options.onPreview();
  }

  private isElsewhere(before: Point[]): boolean {
    return this.points.some((point, i) => !samePoint(point, before[i]));
  }

  private indexAt(at: ScreenPoint): number | null {
    const place = this.options.camera.pointAt(at);
    return place && pointWithin(this.points, place, this.targets.reachAt(at, REACH));
  }
}

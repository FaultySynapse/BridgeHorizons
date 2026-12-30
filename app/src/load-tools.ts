import type { Point, TestLoad } from './engine';
import type { TestLoads } from './test-loads';
import type { ScreenPoint } from './ui/gestures';
import type { PointerInputHandlers } from './ui/pointer-input';

export interface LoadToolsOptions {
  loads: TestLoads;
  /** Mass of a new load, in kilograms. */
  mass: number;
  /** What takes every press that is not about loads. */
  others: PointerInputHandlers;
  /** Whether the player can place and move loads now. */
  canLoad(): boolean;
  /** The point on the drawing plane under a pixel. */
  pointAt(at: ScreenPoint): Point | null;
  /** The index of the load drawn at or near a pixel. */
  loadAt(at: ScreenPoint): number | null;
  /** Where a load is drawn, which may be above or below its own position. */
  footOf(load: TestLoad): Point;
  /**
   * Called for a press that did not move, unless it is on a load or places something. It can be on a
   * point or dot, which lie over much of a member on a phone.
   */
  onTap(at: ScreenPoint): void;
  /** Called when placing starts or ends. */
  onPlacing(): void;
}

interface Drag {
  /** From the press to the load's foot. */
  readonly offset: Point;
  /** Where the load goes back to, or null if it is new. */
  readonly start: Point | null;
}

/** Decides what pressing on the view does to loads, and passes on every other press. */
export class LoadTools implements PointerInputHandlers {
  private readonly options: LoadToolsOptions;
  private waiting = false;
  private drag: Drag | null = null;
  /** Whether a press that others took is on a member, and does not draw one. */
  private onMember = false;

  constructor(options: LoadToolsOptions) {
    this.options = options;
  }

  /** Whether the next press places a load. */
  get placing(): boolean {
    return this.waiting;
  }

  startPlacing(): void {
    this.setPlacing(this.options.canLoad());
  }

  stopPlacing(): void {
    this.setPlacing(false);
  }

  grab(at: ScreenPoint): boolean {
    const { loads, mass, others, canLoad, pointAt, loadAt, footOf } = this.options;
    const point = canLoad() ? pointAt(at) : null;
    this.onMember = point !== null;
    if (!point) return others.grab(at);
    if (this.waiting) {
      // It can still be dragged into place before it is let go.
      this.drag = { offset: { x: 0, y: 0 }, start: null };
      this.setPlacing(false);
      loads.add(point, mass);
      return true;
    }
    // A point of the selected member is smaller, so it goes first.
    if (others.grab(at)) return true;
    const index = loadAt(at);
    const load = index === null ? undefined : loads.all[index];
    if (index === null || !load) return false;
    const foot = footOf(load);
    this.drag = {
      offset: { x: foot.x - point.x, y: foot.y - point.y },
      start: load.position,
    };
    loads.select(index);
    return true;
  }

  move(at: ScreenPoint, moved: boolean): void {
    if (!this.drag) this.options.others.move(at, moved);
    else if (moved) this.follow(this.drag, at);
  }

  drop(at: ScreenPoint, moved: boolean): void {
    const { drag } = this;
    this.drag = null;
    if (!drag) {
      if (this.onMember && !moved) this.options.onTap(at);
      this.options.others.drop(at, moved);
    }
    if (drag && moved) this.follow(drag, at);
  }

  cancel(): void {
    const { loads, others } = this.options;
    const { drag } = this;
    this.drag = null;
    if (!drag) others.cancel();
    else if (drag.start) loads.move(drag.start);
    else {
      loads.remove();
      // The player may only have wanted to zoom in first.
      this.startPlacing();
    }
  }

  tap(at: ScreenPoint): void {
    this.options.loads.select(null);
    this.options.onTap(at);
    this.options.others.tap(at);
  }

  hover(at: ScreenPoint | null): void {
    this.options.others.hover(at);
  }

  pan(from: ScreenPoint, to: ScreenPoint): void {
    this.options.others.pan(from, to);
  }

  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void {
    this.options.others.pinch(from, to, scale);
  }

  zoom(at: ScreenPoint, scale: number): void {
    this.options.others.zoom(at, scale);
  }

  private follow({ offset }: Drag, at: ScreenPoint): void {
    const point = this.options.pointAt(at);
    if (point) this.options.loads.move({ x: point.x + offset.x, y: point.y + offset.y });
  }

  private setPlacing(placing: boolean): void {
    if (placing === this.waiting) return;
    this.waiting = placing;
    this.options.onPlacing();
  }
}

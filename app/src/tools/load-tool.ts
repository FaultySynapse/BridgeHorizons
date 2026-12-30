import type { Point, TestLoad } from '../engine';
import type { TestLoads } from '../test-loads';
import type { ScreenPoint } from '../ui/gestures';
import { Tool, type ToolOptions } from './tool';

export interface LoadOptions {
  readonly all: TestLoads;
  /** Mass of a new load, in kilograms. */
  readonly mass: number;
  /** The index of the load drawn at or near a pixel. */
  loadAt(at: ScreenPoint): number | null;
  /** Where a load is drawn, which may be above or below its own position. */
  footOf(load: TestLoad): Point;
}

interface Drag {
  /** From the press to the load's foot. */
  readonly offset: Point;
  /** Where the load goes back to, or null if it is new. */
  readonly start: Point | null;
  /** What was selected before. */
  readonly selected: number | null;
}

/** Puts test loads on the structure, and moves them. They are no part of the design. */
export class LoadTool extends Tool {
  private readonly loads: LoadOptions;
  private drag: Drag | null = null;

  constructor(options: ToolOptions, loads: LoadOptions) {
    super(options);
    this.loads = loads;
  }

  /** Takes hold of the load there, or else places one. It can still be dragged before it is let go. */
  override grab(at: ScreenPoint): boolean {
    const { camera, editor } = this.options;
    const { all, mass, loadAt, footOf } = this.loads;
    const point = camera.pointAt(at);
    if (!point) return false;
    const { selected } = all;
    const index = loadAt(at);
    const load = index === null ? undefined : all.all[index];
    if (load) {
      const foot = footOf(load);
      this.drag = {
        offset: { x: foot.x - point.x, y: foot.y - point.y },
        start: load.position,
        selected,
      };
      all.select(index);
      return true;
    }
    // With nothing to stand on, a press moves the view.
    if (editor.design.structure.members.length === 0) return false;
    this.drag = { offset: { x: 0, y: 0 }, start: null, selected };
    all.add(point, mass);
    return true;
  }

  override move(at: ScreenPoint, moved: boolean): void {
    const point = this.drag && moved ? this.options.camera.pointAt(at) : null;
    if (!this.drag || !point) return;
    const { offset } = this.drag;
    this.loads.all.move({ x: point.x + offset.x, y: point.y + offset.y });
  }

  override drop(at: ScreenPoint, moved: boolean): void {
    this.move(at, moved);
    this.drag = null;
  }

  override get busy(): boolean {
    return this.drag !== null;
  }

  /** A pinch begins like a press, so everything goes back to how it was. */
  override cancel(): void {
    const { drag } = this;
    const { all } = this.loads;
    this.drag = null;
    if (!drag) return;
    if (drag.start) all.move(drag.start);
    else all.remove();
    all.select(drag.selected);
  }

  /** Loads stay where they are, but only this tool can change them. */
  override putDown(): void {
    this.loads.all.select(null);
  }
}

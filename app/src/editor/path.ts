import type { Point, Station } from '../engine';
import type { Addition } from './adjust';
import { snapToGrid } from './design';

// Places along a member, and between its points.

/** How exactly a path passes through the points of its member, in metres. */
const EXACT = 1e-6;

export interface PlaceOnPath extends Addition {
  /** From where the player looked. */
  readonly distance: number;
}

/**
 * The place on a member that is nearest to a point, as a point that the member could gain there.
 * `path` is made of short straight steps through all of its stations, in order.
 */
export function nearestOnPath(stations: Station[], path: Station[], at: Point): PlaceOnPath | null {
  let nearest: PlaceOnPath | null = null;
  let index = 1;
  for (const [i, a] of path.entries()) {
    const b = path[i + 1];
    if (!b) break;
    const [dx, dy] = [b.position.x - a.position.x, b.position.y - a.position.y];
    const length = dx * dx + dy * dy;
    const along =
      length > 0 ? ((at.x - a.position.x) * dx + (at.y - a.position.y) * dy) / length : 0;
    const t = Math.max(0, Math.min(1, along));
    const position = { x: a.position.x + t * dx, y: a.position.y + t * dy };
    const distance = distanceBetween(position, at);
    if (!nearest || distance < nearest.distance) {
      const height = a.height + t * (b.height - a.height);
      nearest = { index, station: { position, height }, distance };
    }
    const next = stations[index];
    if (next && distanceBetween(next.position, b.position) < EXACT) index++;
  }
  return nearest;
}

/**
 * The nearest place for a point between two others: on the grid, or as far from the one as from the
 * other. The middle is often not on the grid, and an arch should still be able to have its top there.
 */
export function snapBetween(at: Point, step: number, a: Point, b: Point): Point {
  const onGrid = snapToGrid(at, step);
  const length = distanceBetween(a, b);
  if (length === 0) return onGrid;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const across = { x: (a.y - b.y) / length, y: (b.x - a.x) / length };
  const offset = (at.x - middle.x) * across.x + (at.y - middle.y) * across.y;
  const steps = Math.round(offset / step) * step;
  const even = { x: middle.x + steps * across.x + 0, y: middle.y + steps * across.y + 0 };
  // Where both are the same place, that of the grid has no rounding errors.
  return distanceBetween(even, at) < distanceBetween(onGrid, at) - EXACT ? even : onGrid;
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

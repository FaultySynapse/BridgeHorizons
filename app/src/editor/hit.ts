import type { Outline, Point } from '../engine';

/** The index of the nearest point within reach, or null. Of equals, the later one wins. */
export function pointWithin(points: Point[], at: Point, reach: number): number | null {
  return nearest(
    points.map(({ x, y }) => Math.hypot(x - at.x, y - at.y)),
    reach,
  );
}

/** The index of the member under a point, or of the nearest within reach. The newest wins. */
export function memberWithin(outlines: Outline[], at: Point, reach: number): number | null {
  return nearest(
    outlines.map((outline) => distanceTo(outline, at)),
    reach,
  );
}

function nearest(distances: number[], reach: number): number | null {
  let best: number | null = null;
  let least = reach;
  for (const [index, distance] of distances.entries()) {
    if (distance <= least) {
      best = index;
      least = distance;
    }
  }
  return best;
}

/** Distance from a point to a closed outline, or zero inside it. */
function distanceTo(outline: Outline, { x, y }: Point): number {
  let inside = false;
  let least = Number.POSITIVE_INFINITY;
  let ax = outline.at(-2) ?? Number.NaN;
  let ay = outline.at(-1) ?? Number.NaN;
  for (let i = 0; i + 1 < outline.length; i += 2) {
    const bx = outline[i] as number;
    const by = outline[i + 1] as number;
    const [dx, dy] = [bx - ax, by - ay];
    // Counts the edges to the right of the point. An odd number means that it is inside.
    if (ay > y !== by > y && x < ax + (dx * (y - ay)) / dy) inside = !inside;
    const length = dx * dx + dy * dy;
    const along = length > 0 ? ((x - ax) * dx + (y - ay) * dy) / length : 0;
    const t = Math.max(0, Math.min(1, along));
    least = Math.min(least, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    ax = bx;
    ay = by;
  }
  return inside ? 0 : least;
}

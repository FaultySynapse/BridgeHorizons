import type { AnalysisMesh, Point } from '../engine';

/** A place in the material of an analysed structure: a triangle, and how much each corner counts. */
export interface Held {
  readonly triangle: number;
  readonly weights: readonly [number, number, number];
}

/** How far a place has moved, in metres. */
export function shiftOf(
  { triangle, weights }: Held,
  { triangles }: AnalysisMesh,
  displacements: ArrayLike<number>,
): Point {
  const along = (axis: 0 | 1) =>
    weights.reduce((sum, weight, corner) => {
      const node = triangles[3 * triangle + corner] ?? 0;
      return sum + weight * (displacements[2 * node + axis] ?? 0);
    }, 0);
  return { x: along(0), y: along(1) };
}

/** Where a point is in the material of a member, or null. */
export function hold(
  at: Point,
  member: number,
  { nodes, triangles, members }: AnalysisMesh,
): Held | null {
  const end = members?.[member] ?? 0;
  for (let triangle = members?.[member - 1] ?? 0; triangle < end; triangle++) {
    const [a, b, c] = [0, 1, 2].map((corner) => {
      const node = triangles[3 * triangle + corner] ?? 0;
      return { x: (nodes[2 * node] ?? 0) - at.x, y: (nodes[2 * node + 1] ?? 0) - at.y };
    }) as [Point, Point, Point];
    const parts = [cross(b, c), cross(c, a), cross(a, b)] as const;
    const whole = parts[0] + parts[1] + parts[2];
    if (whole <= 0 || Math.min(...parts) < -ROUNDING * whole) continue;
    return { triangle, weights: [parts[0] / whole, parts[1] / whole, parts[2] / whole] };
  }
  return null;
}

/** Of a triangle's area, so that a point on the line between two is in one of them. */
const ROUNDING = 1e-6;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;

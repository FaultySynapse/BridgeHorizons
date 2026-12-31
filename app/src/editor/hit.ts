import type { MemberArea, MemberShape, Outline, Point } from '../engine';

/** The index of the nearest point within reach, or null. Of equals, the later one wins. */
export function pointWithin(points: Point[], at: Point, reach: number): number | null {
  return nearest(
    points.map(({ x, y }) => Math.hypot(x - at.x, y - at.y)),
    reach,
  );
}

/**
 * The indices of all members that a press could mean: the nearest within reach, and those hardly
 * further away. The nearest first, and of those as near the newest.
 */
export function membersWithin(
  members: Pick<MemberShape, 'areas'>[],
  at: Point,
  reach: number,
  slack: number,
): number[] {
  const distances = members.map(({ areas }) => distanceToAny(areas, at));
  return allNearest(distances, reach, slack);
}

/** The same for points. */
export function pointsWithin(points: Point[], at: Point, reach: number, slack: number): number[] {
  const distances = points.map(({ x, y }) => Math.hypot(x - at.x, y - at.y));
  return allNearest(distances, reach, slack);
}

/** Whether an area comes this close to a point. */
export function isNear(area: MemberArea, at: Point, reach: number): boolean {
  return distanceTo(area, at) <= reach;
}

/** Whether an area has a point. Its edge counts, though the core rounds where that is. */
export function isInside(area: MemberArea, at: Point): boolean {
  return distanceTo(area, at) < 1e-6;
}

function allNearest(distances: number[], reach: number, slack: number): number[] {
  const least = Math.min(...distances);
  if (least > reach) return [];
  const distance = (index: number) => distances[index] ?? Infinity;
  return [...distances.keys()]
    .filter((index) => distance(index) <= least + slack)
    .sort((a, b) => distance(a) - distance(b) || b - a);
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

function distanceToAny(areas: MemberArea[], at: Point): number {
  return Math.min(...areas.map((area) => distanceTo(area, at)));
}

/** Distance from a point to an area, or zero inside it. */
function distanceTo({ outline, holes }: MemberArea, at: Point): number {
  const rings = [outline, ...holes].map((ring) => locate(ring, at));
  // Inside a hole is inside two rings.
  const inside = rings.filter((ring) => ring.inside).length % 2 === 1;
  return inside ? 0 : Math.min(...rings.map((ring) => ring.distance));
}

/** Whether a closed ring surrounds a point, and the distance between them. */
function locate(ring: Outline, { x, y }: Point): { inside: boolean; distance: number } {
  let inside = false;
  let least = Number.POSITIVE_INFINITY;
  let ax = ring.at(-2) ?? Number.NaN;
  let ay = ring.at(-1) ?? Number.NaN;
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const bx = ring[i] as number;
    const by = ring[i + 1] as number;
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
  return { inside, distance: least };
}

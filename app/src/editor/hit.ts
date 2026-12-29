import type { MemberArea, Outline, Point } from '../engine';

/** The index of the nearest point within reach, or null. Of equals, the later one wins. */
export function pointWithin(points: Point[], at: Point, reach: number): number | null {
  return nearest(
    points.map(({ x, y }) => Math.hypot(x - at.x, y - at.y)),
    reach,
  );
}

/** The index of the member under a point, or of the nearest within reach. The newest wins. */
export function memberWithin(members: MemberArea[], at: Point, reach: number): number | null {
  return nearest(
    members.map((member) => distanceTo(member, at)),
    reach,
  );
}

/** The indices of all areas under a point or within reach, the nearest first. */
export function areasWithin(areas: MemberArea[], at: Point, reach: number): number[] {
  return areas
    .map((area, index) => ({ index, distance: distanceTo(area, at) }))
    .filter(({ distance }) => distance <= reach)
    .sort((a, b) => a.distance - b.distance)
    .map(({ index }) => index);
}

export function isInside(area: MemberArea, at: Point): boolean {
  return distanceTo(area, at) === 0;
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

/** Distance from a point to a member, or zero inside it. */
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

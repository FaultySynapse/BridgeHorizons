import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Role } from './meetings';
import {
  add,
  along,
  centreOf,
  cross,
  dot,
  hasRoom,
  isIn,
  left,
  length,
  minus,
  pointsOf,
  type Stretch,
  unit,
} from './plane';
import { wayInto } from './seams';

/** PLACEHOLDER (#159): shapes chosen by eye. Lengths in metres, and shares of what they are part of. */
const NECK = [0.24, 0.76] as const;
const TAIL = { flare: 0.17, reach: 0.62, end: 0.06 };
/** How far a tail starts before the edge of the host, so that no gap shows. */
const OVERLAP = 0.02;
const SHORTEST = 0.08;
export const PEG_RADIUS = 0.055;

/**
 * The end of the guest where it locks into the host: its shape, and the line around it, which runs
 * on along the seam on both sides. Null if there is no room, or if it does not end.
 */
export function tailOf(
  guest: Role,
  seam: Stretch,
  host: MemberShape,
): { area: Point[]; edge: Point[] } | null {
  const { on, ends } = guest;
  if (!ends) return null;
  const way = { x: ends * on.way.x, y: ends * on.way.y };
  const [from, to] = [along(seam.points, 0), along(seam.points, 1)];
  const across = minus(to, from);
  const wide = length(across);
  // Where the guest comes out again it has no tail.
  if (dot(wayInto(seam, way), way) <= 0) return null;
  const slant = Math.max(0.5, Math.abs(cross(unit(across), way)));
  const out = TAIL.flare * wide;
  const side = unit(across);
  const [a, b] = [along(seam.points, NECK[0]), along(seam.points, NECK[1])];
  for (let r = (TAIL.reach * Math.min(on.height, wide)) / slant; r > SHORTEST; r *= 0.85) {
    const [c, d] = [add(add(a, way, r), side, -out), add(add(b, way, r), side, out)];
    if (![c, d].every((corner) => isIn(add(corner, way, TAIL.end), host))) continue;
    const area = [add(a, way, -OVERLAP), a, c, d, b, add(b, way, -OVERLAP)];
    return { area, edge: [from, a, c, d, b, to] };
  }
  return null;
}

/** Pegs on both sides of the middle of the guest, so that mirrored joints have them mirrored. */
export function pegsIn(guest: Role, host: Role, region: MemberArea): Point[] {
  const middle = centreOf(pointsOf(region.outline));
  const { way, height } = guest.on;
  const [u, v] = [0.17 * host.on.height, height < 0.7 ? 0 : 0.14 * height];
  const spots = [-u, u].flatMap((du) =>
    [...new Set([-v, v])].map((dv) => add(add(middle, way, du), left(way), dv)),
  );
  const roomy = spots.filter((at) => hasRoom(at, region, 1.4 * PEG_RADIUS));
  return roomy.length > 0 ? roomy : [middle];
}

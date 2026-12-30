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

/** PLACEHOLDER (#159): shapes chosen by eye. Lengths in metres, and shares of what they are part of. */
const NECK = [0.24, 0.76] as const;
const TAIL = { flare: 0.17, reach: 0.62, end: 0.06 };
const TAB = { flare: 0, reach: 1.6, end: 0.1 };
/** How far a tab starts before the edge of the host, so that no gap shows. */
const OVERLAP = 0.02;
const SHORTEST = 0.08;
export const PEG_RADIUS = 0.05;

/**
 * The end of the guest as it shows in the host: a tail that locks in, or a straight tab. `edges` are
 * those of the host where the guest reaches them. Null if there is no room, or if it does not end.
 */
export function endOf(
  guest: Role,
  edges: readonly Stretch[],
  host: MemberShape,
  kind: 'tail' | 'tab',
): Point[] | null {
  const { on, ends, axis } = guest;
  if (!ends) return null;
  // Where it comes in, and not where it might come out again.
  const [edge] = edges
    .map(({ points }) => ({ points, s: ends * axis.nearest(along(points, 0.5)).s }))
    .sort((a, b) => a.s - b.s);
  if (!edge) return null;
  const { flare, reach: longest, end } = kind === 'tail' ? TAIL : TAB;
  const way = { x: ends * on.way.x, y: ends * on.way.y };
  const across = minus(along(edge.points, 1), along(edge.points, 0));
  const wide = length(across);
  const slant = Math.max(0.5, Math.abs(cross(unit(across), way)));
  const side = left(way);
  const out = flare * wide * (dot(across, side) < 0 ? -1 : 1);
  const [a, b] = [along(edge.points, NECK[0]), along(edge.points, NECK[1])];
  for (let r = (longest * Math.min(on.height, wide)) / slant; r > SHORTEST; r *= 0.85) {
    const [c, d] = [add(add(a, way, r), side, -out), add(add(b, way, r), side, out)];
    if (![c, d].every((corner) => isIn(add(corner, way, end), host))) continue;
    return [add(a, way, -OVERLAP), a, c, d, b, add(b, way, -OVERLAP)];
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

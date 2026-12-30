import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Role } from './meetings';
import {
  add,
  along,
  areaOf,
  cross,
  cutUp,
  dot,
  inwards,
  isOn,
  length,
  minus,
  mix,
  pointsOf,
  type Stretch,
  stretches,
  strip,
  tidy,
  unit,
} from './plane';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
const FINGER = { wide: 0.085, deep: 0.15 };
const CORNER = 0.26;

/**
 * Where the guest is cut to fit the host. `over` are those that cover both there, so that where
 * several members meet, each seam ends at the next one.
 */
export function seamsIn(
  host: MemberShape,
  guest: MemberShape,
  { outline }: MemberArea,
  over: readonly MemberArea[],
): Stretch[] {
  const ring = pointsOf(outline);
  const isNear = (axis: 'x' | 'y', at: Point) => {
    const values = ring.map((point) => point[axis]);
    return at[axis] > Math.min(...values) - 0.01 && at[axis] < Math.max(...values) + 0.01;
  };
  return host.areas
    .flatMap(({ outline, holes }) => [outline, ...holes])
    .flatMap((edge) => stretches(tidy(pointsOf(edge)), guest.areas, 'inside'))
    .filter(({ points }) => {
      const middle = points[Math.floor(points.length / 2)];
      return middle && isNear('x', middle) && isNear('y', middle);
    })
    .flatMap((seam) => (over.length > 0 ? cutUp(seam, over, 'outside') : [seam]))
    .filter(({ points }) => sizeOf(points) > 0.03)
    .filter(({ points, inwards }) => {
      // There is nothing to join where the guest ends right at the edge of the host.
      const i = Math.floor(points.length / 2);
      const [a, b, way] = [points[i - 1], points[i], inwards[i]];
      return !a || !b || !way || isOn(add(mix(a, b, 0.5), way, -0.02), guest);
    });
}

const sizeOf = (points: readonly Point[]) =>
  points.slice(1).reduce((sum, at, i) => sum + length(minus(at, points[i] ?? at)), 0);

/** A line of some width along an open or closed line. */
export const lineAlong = (seam: Stretch, width: number) =>
  areaOf(strip(seam, -width / 2, width / 2));

/** Sharp fingers of the guest that go into the host along a seam, and their edge. */
export function fingersAlong(
  seam: Stretch,
  { on }: Role,
): { area: MemberArea; edge: Stretch } | null {
  const { points } = seam;
  const size = sizeOf(points);
  const [a, b] = [points[0], points.at(-1)];
  if (!a || !b || size < FINGER.wide) return null;
  const across = unit(minus(b, a));
  // Along the guest, as boards are cut, and into the host.
  const into = wayInto(seam, on.way);
  const slant = Math.max(0.5, Math.abs(cross(across, into)));
  const count = Math.max(1, Math.round(size / FINGER.wide));
  const zigzag = [a];
  for (let i = 0; i < count; i++) {
    const root = along(points, (i + 0.5) / count);
    zigzag.push(add(root, into, FINGER.deep / 2 / slant));
    if (i + 1 < count) {
      zigzag.push(add(along(points, (i + 1) / count), into, -FINGER.deep / 2 / slant));
    }
  }
  zigzag.push(b);
  const behind = [...points].reverse().map((at) => add(at, into, (-0.6 * FINGER.deep) / slant));
  const ring = [...zigzag, ...behind];
  const edge = { points: zigzag, inwards: inwards(ring).slice(0, zigzag.length), closed: false };
  return { area: areaOf(ring), edge };
}

/** The way along a member that leads into the host whose edge this is. */
export function wayInto({ points, inwards }: Stretch, way: Point): Point {
  const inside = inwards[Math.floor(points.length / 2)] ?? way;
  return dot(inside, way) < 0 ? { x: -way.x, y: -way.y } : way;
}

/** Plates that round off the corners between two members, on both ends of a seam. */
export function cornersAt(
  seam: Stretch,
  { on, member }: Role,
  host: MemberShape,
  others: readonly MemberShape[],
): MemberArea[] {
  const { points, closed } = seam;
  const [a, b] = [points[0], points.at(-1)];
  if (!a || !b || closed) return [];
  const out = wayInto(seam, on.way);
  return [[a, unit(minus(a, b))] as const, [b, unit(minus(b, a))] as const].flatMap(
    ([at, aside]) => {
      const back = { x: -out.x, y: -out.y };
      // Smaller in a wide corner, where a large one would reach far.
      const open = 1 - 0.5 * Math.max(0, -dot(aside, back));
      const reach = CORNER * open;
      const [p, q] = [add(at, aside, reach), add(at, back, reach)];
      const middle = add(add(at, aside, 0.3 * reach), back, 0.3 * reach);
      if (others.some((other) => isOn(middle, other))) return [];
      // Nor would it touch a guest that gets narrower there, as a triangle does.
      const guest = others[member];
      if (guest && !isOn(add(add(at, back, 0.7 * reach), aside, -0.03), guest)) return [];
      // The host may end there too, and then there is no corner.
      if (!isOn(add(add(at, aside, 0.5 * reach), out, 0.02), host)) return [];
      const curve = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        // Hollow, towards the corner.
        return add(add(add({ x: 0, y: 0 }, p, (1 - t) ** 2), at, 2 * t * (1 - t)), q, t ** 2);
      });
      // A little into both, so that no gap shows.
      const inside = add(add(at, aside, -0.02), back, -0.02);
      return [areaOf([inside, ...curve])];
    },
  );
}

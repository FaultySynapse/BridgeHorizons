import type { MemberArea, MemberShape, Point, Station } from '../../engine';
import { isInside } from '../bracing';

export const add = (a: Point, b: Point, t = 1): Point => ({ x: a.x + t * b.x, y: a.y + t * b.y });
export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const length = (a: Point) => Math.hypot(a.x, a.y);
export const unit = (a: Point): Point => {
  const l = length(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
/** Turned a quarter to the left. */
export const left = ({ x, y }: Point): Point => ({ x: -y, y: x });
export const mix = (a: Point, b: Point, t: number): Point => add(a, minus(b, a), t);

export function pointsOf(ring: ArrayLike<number>): Point[] {
  return Array.from({ length: ring.length / 2 }, (_, i) => ({
    x: ring[2 * i] ?? 0,
    y: ring[2 * i + 1] ?? 0,
  }));
}

export const ringOf = (points: readonly Point[]) =>
  new Float64Array(points.flatMap(({ x, y }) => [x, y]));

export const areaOf = (points: readonly Point[]): MemberArea => ({
  outline: ringOf(points),
  holes: [],
});

/** Whether a member has material there. */
export const isOn = (at: Point, { areas }: Pick<MemberShape, 'areas'>) =>
  areas.some((area) => isIn(at, area));

export const isIn = (at: Point, { outline, holes }: MemberArea) =>
  isInside(at, outline) && !holes.some((hole) => isInside(at, hole));

/** Positive if it runs anticlockwise. */
export function signedArea(points: readonly Point[]): number {
  return points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length] ?? p), 0) / 2;
}

export function centreOf(points: readonly Point[]): Point {
  const origin = points[0] ?? { x: 0, y: 0 };
  let [x, y, all] = [0, 0, 0];
  points.forEach((point, i) => {
    const a = minus(point, origin);
    const b = minus(points[(i + 1) % points.length] ?? point, origin);
    const part = cross(a, b);
    x += (a.x + b.x) * part;
    y += (a.y + b.y) * part;
    all += part;
  });
  if (Math.abs(all) < 1e-9) return origin;
  return { x: origin.x + x / (3 * all), y: origin.y + y / (3 * all) };
}

/** The smallest shape without dents around some points, anticlockwise. */
export function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: readonly Point[]) => {
    const kept: Point[] = [];
    for (const point of list) {
      while (kept.length > 1) {
        const [a, b] = [kept.at(-2) as Point, kept.at(-1) as Point];
        if (cross(minus(b, a), minus(point, b)) > 1e-9) break;
        kept.pop();
      }
      kept.push(point);
    }
    return kept.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** For each corner of a ring, the way inwards. Its length keeps edges parallel when moved along. */
export function inwards(points: readonly Point[]): Point[] {
  const turn = signedArea(points) < 0 ? -1 : 1;
  const count = points.length;
  return points.map((point, i) => {
    const before = unit(minus(point, points[(i + count - 1) % count] ?? point));
    const after = unit(minus(points[(i + 1) % count] ?? point, point));
    const middle = unit(add(before, after));
    const spread = Math.max(0.35, dot(middle, before));
    const way = left(middle);
    return { x: (turn * way.x) / spread, y: (turn * way.y) / spread };
  });
}

/** Without corners that repeat, or that are on the line between their neighbours. */
export function tidy(ring: readonly Point[]): Point[] {
  const apart = ring.filter((p, i) => length(minus(p, ring.at(i - 1) ?? p)) > 1e-4);
  return apart.filter((p, i) => {
    const before = unit(minus(p, apart.at(i - 1) ?? p));
    const after = unit(minus(apart[(i + 1) % apart.length] ?? p, p));
    return Math.abs(cross(before, after)) > 1e-5 || dot(before, after) < 0;
  });
}

/** A stretch of an edge, with the way inwards at each point. */
export interface Stretch {
  readonly points: readonly Point[];
  readonly inwards: readonly Point[];
  readonly closed: boolean;
}

/** The parts of a ring that are in (or out of) other shapes. */
export function stretches(
  ring: readonly Point[],
  others: readonly MemberArea[],
  wanted: 'inside' | 'outside',
): Stretch[] {
  return cutUp({ points: ring, inwards: inwards(ring), closed: true }, others, wanted);
}

/** The parts of a stretch that are in (or out of) other shapes. */
export function cutUp(
  { points: ring, inwards: ways, closed }: Stretch,
  others: readonly MemberArea[],
  wanted: 'inside' | 'outside',
): Stretch[] {
  const edges = others.flatMap(({ outline, holes }) =>
    [outline, ...holes].flatMap((other) => {
      const corners = pointsOf(other);
      return corners.map((a, i) => [a, corners[(i + 1) % corners.length] ?? a] as const);
    }),
  );
  const found: { points: Point[]; inwards: Point[]; closed: boolean }[] = [];
  let open: { points: Point[]; inwards: Point[]; closed: boolean } | null = null;
  let whole = true;
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    if (!closed && j === 0) return;
    const b = ring[j] ?? a;
    const along = minus(b, a);
    const cuts = [0, 1];
    for (const [c, d] of edges) {
      const other = minus(d, c);
      const across = cross(along, other);
      if (Math.abs(across) < 1e-12) continue;
      const t = cross(minus(c, a), other) / across;
      const u = cross(minus(c, a), along) / across;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [from = 0, to = 1] = [cuts[k], cuts[k + 1]];
      if (to - from < 1e-6) continue;
      const middle = mix(a, b, (from + to) / 2);
      const isWanted = others.some((other) => isIn(middle, other)) === (wanted === 'inside');
      if (!isWanted) {
        open = null;
        whole = false;
        continue;
      }
      const wayAt = (t: number) =>
        t === 0 ? (ways[i] ?? a) : t === 1 ? (ways[j] ?? a) : square(along, ways[i]);
      if (!open) {
        open = { points: [mix(a, b, from)], inwards: [wayAt(from)], closed: false };
        found.push(open);
      }
      open.points.push(mix(a, b, to));
      open.inwards.push(wayAt(to));
    }
  });
  const [first] = found;
  const last = found.at(-1);
  if (!closed) return found;
  if (whole && first) {
    first.points.pop();
    first.inwards.pop();
    return [{ ...first, closed: true }];
  }
  // One that runs on past the start of the ring.
  const start = ring[0];
  if (first && last && first !== last && start) {
    const meets = length(minus(last.points.at(-1) ?? start, first.points[0] ?? start)) < 1e-9;
    if (meets) {
      last.points.push(...first.points.slice(1));
      last.inwards.push(...first.inwards.slice(1));
      found.shift();
    }
  }
  return found;
}

function square(along: Point, like: Point | undefined): Point {
  const way = left(unit(along));
  return like && dot(way, like) < 0 ? { x: -way.x, y: -way.y } : way;
}

/** A place on the middle line of a member. */
export interface OnAxis {
  /** Metres from its start. */
  readonly s: number;
  readonly at: Point;
  readonly way: Point;
  readonly height: number;
}

export interface Axis {
  readonly length: number;
  at(s: number): OnAxis;
  nearest(point: Point): OnAxis;
}

export function axisOf(stations: readonly Station[]): Axis {
  const starts = [0];
  stations.slice(1).forEach(({ position }, i) => {
    const before = stations[i]?.position ?? position;
    starts.push((starts[i] ?? 0) + length(minus(position, before)));
  });
  const total = starts.at(-1) ?? 0;
  const at = (s: number): OnAxis => {
    let i = 0;
    while (i + 2 < stations.length && (starts[i + 1] ?? 0) < s) i++;
    const a = stations[i];
    const b = stations[i + 1] ?? a;
    if (!a || !b) return { s: 0, at: { x: 0, y: 0 }, way: { x: 1, y: 0 }, height: 0 };
    const span = (starts[i + 1] ?? 0) - (starts[i] ?? 0) || 1;
    const t = (s - (starts[i] ?? 0)) / span;
    const inside = Math.min(1, Math.max(0, t));
    const way = a === b ? { x: 1, y: 0 } : unit(minus(b.position, a.position));
    return {
      s,
      at: mix(a.position, b.position, t),
      way,
      height: a.height + inside * (b.height - a.height),
    };
  };
  const nearest = (point: Point) => {
    let best = 0;
    let least = Infinity;
    for (let i = 0; i + 1 < stations.length; i++) {
      const [a, b] = [stations[i]?.position ?? point, stations[i + 1]?.position ?? point];
      const along = minus(b, a);
      const size = dot(along, along) || 1;
      const t = Math.min(1, Math.max(0, dot(minus(point, a), along) / size));
      const distance = length(minus(point, add(a, along, t)));
      if (distance < least) [best, least] = [(starts[i] ?? 0) + t * Math.sqrt(size), distance];
    }
    return at(best);
  };
  return { length: total, at, nearest };
}

/** The band between two distances inwards from an edge. An open end runs on a little. */
export function strip(
  { points, inwards, closed }: Stretch,
  from: number,
  to: number,
  extra = 0,
): Point[] {
  const run = [...points];
  const ways = [...inwards];
  const [a, b, y, z] = [points[0], points[1], points.at(-2), points.at(-1)];
  if (closed) {
    run.push(...points.slice(0, 1));
    ways.push(...inwards.slice(0, 1));
  } else if (a && b && y && z) {
    run[0] = add(a, unit(minus(a, b)), extra);
    run[run.length - 1] = add(z, unit(minus(z, y)), extra);
  }
  const side = (by: number) => run.map((p, i) => add(p, ways[i] ?? p, by));
  return [...side(from), ...side(to).reverse()];
}

/** The place at a share of the way along a line. */
export function along(points: readonly Point[], share: number): Point {
  const sizes = points.map((p, i) => length(minus(p, points[i - 1] ?? p)));
  let rest = share * sizes.reduce((a, b) => a + b, 0);
  for (let i = 1; i < points.length; i++) {
    const [a, b, size] = [points[i - 1], points[i], sizes[i] ?? 0];
    if (a && b && size > 0 && (rest <= size || i === points.length - 1))
      return mix(a, b, rest / size);
    rest -= size;
  }
  return points[0] ?? { x: 0, y: 0 };
}

export const disc = (middle: Point, radius: number, sides = 36) =>
  ringOf(
    Array.from({ length: sides }, (_, i) => (2 * Math.PI * i) / sides).map((angle) =>
      add(middle, { x: Math.cos(angle), y: Math.sin(angle) }, radius),
    ),
  );

/** Whether everything this close to a place is in an area. */
export const hasRoom = (at: Point, area: MemberArea, room: number) =>
  pointsOf(disc(at, room, 8)).every((point) => isIn(point, area));

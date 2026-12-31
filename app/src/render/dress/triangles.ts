import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import type { MemberArea, Point } from '../../engine';
import type { Piece } from './pieces';
import {
  add,
  cross,
  dot,
  isIn,
  left,
  length,
  minus,
  mix,
  pointsOf,
  signedArea,
  tidy,
  unit,
} from './plane';

/** Triangles with three corners each, and texture coordinates in metres. */
export interface Triangles {
  readonly position: number[];
  readonly normal: number[];
  readonly uv: number[];
}

/** The longest edge that still follows a bent grain well, in metres. */
const FINE = 0.6;
/** How far inside a side to look which way the grain runs there, in metres. */
const INSIDE = 0.01;

const NONE = [0, 0] as const;

/** The surface of a piece. */
export function trianglesOf(piece: Piece): Triangles {
  const made = nearSideOf(piece);
  return piece.twinAbout === undefined ? made : withTwin(made, piece.twinAbout);
}

/** With a mirror image of it, which faces the other way. */
function withTwin({ position, normal, uv }: Triangles, about: number): Triangles {
  const twin: Triangles = { position: [...position], normal: [...normal], uv: [...uv] };
  for (let first = 0; first < position.length / 3; first += 3) {
    // The other way around, to be seen from the other side.
    for (const corner of [first, first + 2, first + 1]) {
      const [x = 0, y = 0, z = 0] = position.slice(3 * corner, 3 * corner + 3);
      const [nx = 0, ny = 0, nz = 0] = normal.slice(3 * corner, 3 * corner + 3);
      twin.position.push(x, y, 2 * about - z);
      twin.normal.push(nx, ny, -nz);
      twin.uv.push(uv[2 * corner] ?? 0, uv[2 * corner + 1] ?? 0);
    }
  }
  return twin;
}

function nearSideOf(piece: Piece): Triangles {
  const { area, back, front, grain, bends, faceOnly } = piece;
  const chamfer = Math.min(piece.chamfer ?? 0, front - back);
  const made: Triangles = { position: [], normal: [], uv: [] };
  const edges = ringsOf(area).map((ring) => slope(ring, chamfer, piece.smooth ?? []));
  const rings = edges.map(({ low }) => low);
  const inner = edges.map(({ high }) => high);

  const face = (outlines: readonly Point[][], z: number, up: 1 | -1) => {
    const { points, corners } = cover(outlines, bends === true);
    const uvs = points.map(grain);
    for (let i = 0; i < corners.length; i += 3) {
      for (const k of up === 1 ? [i, i + 1, i + 2] : [i, i + 2, i + 1]) {
        const corner = corners[k] ?? 0;
        const { x, y } = points[corner] as Point;
        const [u, v] = uvs[corner] as readonly [number, number];
        made.position.push(x, y, z);
        made.normal.push(0, 0, up);
        made.uv.push(u, v);
      }
    }
  };
  /** A band around a ring, from `low` to `high`. */
  const band = (low: Point[], high: Point[], from: number, to: number, tilt: number) => {
    const [below, above] = [low.map(grain), low === high ? null : high.map(grain)];
    low.forEach((a, i) => {
      const j = (i + 1) % low.length;
      const [b, c, d] = [low[j] ?? a, high[j] ?? a, high[i] ?? a];
      const along = minus(b, a);
      const size = length(along) / Math.sqrt(1 - tilt * tilt);
      if (size === 0) return;
      const normal = { x: along.y / size, y: -along.x / size };
      const [u0, v0] = grain(add(a, normal, -INSIDE));
      const [u1, v1] = grain(add(b, normal, -INSIDE));
      const over = above ?? below;
      const isEnd = Math.abs(v1 - v0) > Math.abs(u1 - u0);
      for (const [at, z, [u, v]] of [
        [a, from, below[i] ?? NONE],
        [b, from, below[j] ?? NONE],
        [c, to, over[j] ?? NONE],
        [a, from, below[i] ?? NONE],
        [c, to, over[j] ?? NONE],
        [d, to, over[i] ?? NONE],
      ] as const) {
        made.position.push(at.x, at.y, z);
        made.normal.push(normal.x, normal.y, tilt);
        made.uv.push(isEnd ? u + z : u, isEnd ? v : v + z);
      }
    });
  };

  const { front: near, back: far } = piece.shows ?? {};
  if (near) for (const part of near) face(ringsOf(part), front, 1);
  else face(inner, front, 1);
  if (faceOnly) return made;
  if (far) for (const part of far) face(ringsOf(part), back, -1);
  else face(rings, back, -1);
  rings.forEach((ring, i) => {
    band(ring, ring, back, front - chamfer, 0);
    if (chamfer > 0) band(ring, inner[i] ?? ring, front - chamfer, front, Math.SQRT1_2);
  });
  return made;
}

/** The edges of an area, with material on the left of each. */
const ringsOf = ({ outline, holes }: MemberArea) =>
  [outline, ...holes].map((ring, i) => {
    const points = tidy(pointsOf(ring));
    return signedArea(points) > 0 === (i === 0) ? points : points.reverse();
  });

/**
 * Where the slope along the edge of a face starts and ends, as many places each. There is none where
 * the edge is `smooth`.
 */
function slope(
  ring: Point[],
  size: number,
  smooth: readonly MemberArea[],
): { low: Point[]; high: Point[] } {
  if (size === 0) return { low: ring, high: ring };
  const edges = smooth.length > 0 ? splitAt(ring, smooth) : ring.map((at) => ({ at, size: 1 }));
  const [low, high]: [Point[], Point[]] = [[], []];
  const put = (at: Point, way: Point, by: number) => {
    low.push(at);
    high.push(add(at, way, by));
  };
  edges.forEach(({ at, size: after }, i) => {
    const { at: last, size: before } = edges.at(i - 1) as Edge;
    const next = (edges[(i + 1) % edges.length] as Edge).at;
    const [from, to] = [unit(minus(at, last)), unit(minus(next, at))];
    if (before === after) {
      const middle = unit(add(from, to));
      put(at, left(middle), (size * after) / Math.max(0.35, dot(middle, from)));
      return;
    }
    const turn = cross(from, to);
    if (Math.abs(turn) > 0.3) {
      // Along the edge without a slope.
      if (after === 0) put(at, to, size / turn);
      else put(at, from, -size / turn);
      return;
    }
    // The slope runs out before it gets there.
    if (before > 0)
      put(add(at, from, -Math.min(size, length(minus(at, last)) / 2)), left(from), size);
    put(at, at, 0);
    if (after > 0) put(add(at, to, Math.min(size, length(minus(next, at)) / 2)), left(to), size);
  });
  return { low, high };
}

/** A corner, and whether the edge from there on has a slope. */
interface Edge {
  readonly at: Point;
  readonly size: 0 | 1;
}

/** With more corners, where the edges run into any of the areas. */
function splitAt(ring: readonly Point[], areas: readonly MemberArea[]): Edge[] {
  const others = areas.flatMap(({ outline, holes }) => [outline, ...holes].map(pointsOf));
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const along = minus(b, a);
    const cuts = [0, 1];
    for (const other of others) {
      other.forEach((d, k) => {
        const c = other.at(k - 1) ?? d;
        const way = minus(d, c);
        const across = cross(along, way);
        if (Math.abs(across) < 1e-12) return;
        const t = cross(minus(c, a), way) / across;
        const u = cross(minus(c, a), along) / across;
        if (t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1) cuts.push(t);
      });
    }
    cuts.sort((s, t) => s - t);
    return cuts.slice(1).map((to, k): Edge => {
      const from = cuts[k] ?? 0;
      const isFlat = areas.some((area) => isIn(mix(a, b, (from + to) / 2), area));
      return { at: mix(a, b, from), size: isFlat ? 0 : 1 };
    });
  });
}

/** All of these in one. */
export function geometryOf(parts: readonly Triangles[]): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
  ] as const) {
    const values = new Float32Array(parts.reduce((sum, part) => sum + part[name].length, 0));
    let from = 0;
    for (const part of parts) {
      values.set(part[name], from);
      from += part[name].length;
    }
    geometry.setAttribute(name, new BufferAttribute(values, size));
  }
  return geometry;
}

/** Triangles between places, as three indices each, anticlockwise. */
interface Cover {
  readonly points: Point[];
  readonly corners: number[];
}

/** Fills an outline with holes. If it `bends`, no triangle is long. */
function cover(rings: readonly Point[][], bends: boolean): Cover {
  const [outline = [], ...holes] = rings.map((ring) => ring.map(({ x, y }) => new Vector2(x, y)));
  if (outline.length < 3) return { points: [], corners: [] };
  const points: Point[] = [outline, ...holes].flat();
  const flat = ShapeUtils.triangulateShape(outline, holes);
  return bends ? split(points, flat) : { points, corners: flat.flat() };
}

/** Halves long edges until none is left. Neighbours share the place where an edge is halved. */
function split(points: Point[], triangles: readonly number[][]): Cover {
  const middles = new Map<number, number>();
  const corners: number[] = [];
  /** The index of the middle of an edge, or -1 if it is short enough. */
  const middleOf = (i: number, j: number) => {
    const [a, b] = [points[i] as Point, points[j] as Point];
    if (length(minus(a, b)) <= FINE) return -1;
    const key = Math.min(i, j) * MOST + Math.max(i, j);
    const known = middles.get(key);
    if (known !== undefined) return known;
    middles.set(key, points.length);
    return points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) - 1;
  };
  const add = (a: number, b: number, c: number): void => {
    const [p, q, r] = [middleOf(a, b), middleOf(b, c), middleOf(c, a)];
    if (p < 0 && q < 0 && r < 0) {
      corners.push(a, b, c);
      return;
    }
    if (p < 0 || (r >= 0 && q < 0)) {
      // Turned so that those to halve come first.
      add(b, c, a);
    } else if (q < 0) {
      add(p, b, c);
      add(a, p, c);
    } else if (r < 0) {
      add(p, b, q);
      add(a, p, q);
      add(a, q, c);
    } else {
      add(p, b, q);
      add(a, p, r);
      add(r, q, c);
      add(p, q, r);
    }
  };
  for (const [a = 0, b = 0, c = 0] of triangles) add(a, b, c);
  return { points, corners };
}

/** More than the places in any piece. */
const MOST = 2 ** 24;

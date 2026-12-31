import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import type { MemberArea, Point } from '../../engine';
import { boxOf, tilesOf } from './areas';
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
  ringOf,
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

/** Tiles of this size still follow a bent grain or member well, in metres. */
const FINE = 0.7;
/** How far inside a side to look which way the grain runs there, in metres. */
const INSIDE = 0.01;

const NONE = [0, 0] as const;

/** The surface of a piece. If it `bends`, no triangle is long. */
export function trianglesOf(piece: Piece, bends = piece.bends === true): Triangles {
  const made = nearSideOf(piece, bends);
  return piece.twinAbout === undefined ? made : withTwin(made, piece.twinAbout);
}

/** With a mirror image of it, which faces the other way. */
function withTwin(made: Triangles, about: number): Triangles {
  const { position, normal, uv } = made;
  const count = position.length / 3;
  for (let first = 0; first < count; first += 3) {
    // The other way around, to be seen from the other side.
    for (const corner of [first, first + 2, first + 1]) {
      const [x, y, z] = [3 * corner, 3 * corner + 1, 3 * corner + 2];
      position.push(
        position[x] as number,
        position[y] as number,
        2 * about - (position[z] as number),
      );
      normal.push(normal[x] as number, normal[y] as number, -(normal[z] as number));
      uv.push(uv[2 * corner] as number, uv[2 * corner + 1] as number);
    }
  }
  return made;
}

/** The same without its twin. */
export function nearSideOf(piece: Piece, bends: boolean): Triangles {
  const { area, back, front, grain, faceOnly } = piece;
  const chamfer = Math.min(piece.chamfer ?? 0, front - back);
  const made: Triangles = { position: [], normal: [], uv: [] };
  const smooth = (chamfer > 0 ? (piece.smooth ?? []) : []).map(knownOf);
  const edges = ringsOf(area).map((ring) => slope(ring, chamfer, smooth));
  const rings = edges.map(({ low }) => low);
  const inner = edges.map(({ high }) => high);

  const face = (outlines: readonly Point[][], z: number, up: 1 | -1) => {
    for (const rings of bends ? tiled(outlines) : [outlines]) {
      const { points, corners } = cover(rings);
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
    }
  };
  /** A band around a ring, from `low` to `high`. `rim` is where its slope ends. */
  const band = (
    [low, high, rim]: readonly [Point[], Point[], Point[]],
    from: number,
    to: number,
    tilt: number,
  ) => {
    const [below, above] = [low.map(grain), low === high ? null : high.map(grain)];
    low.forEach((a, i) => {
      const j = (i + 1) % low.length;
      const [b, c, d] = [low[j] ?? a, high[j] ?? a, high[i] ?? a];
      const along = minus(b, a);
      const size = length(along) / Math.sqrt(1 - tilt * tilt);
      if (size === 0) return;
      // Without a slope, one band goes all the way up.
      const [e, f] = [rim[i], rim[j]];
      const isFlat = chamfer > 0 && e === a && f === b;
      if (isFlat && tilt > 0) return;
      const top = isFlat ? front : to;
      const normal = { x: along.y / size, y: -along.x / size };
      const [u0, v0] = grain(add(a, normal, -INSIDE));
      const [u1, v1] = grain(add(b, normal, -INSIDE));
      const over = above ?? below;
      const isEnd = Math.abs(v1 - v0) > Math.abs(u1 - u0);
      for (const [at, z, [u, v]] of [
        [a, from, below[i] ?? NONE],
        [b, from, below[j] ?? NONE],
        [c, top, over[j] ?? NONE],
        [a, from, below[i] ?? NONE],
        [c, top, over[j] ?? NONE],
        [d, top, over[i] ?? NONE],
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
    const rim = inner[i] ?? ring;
    band([ring, ring, rim], back, front - chamfer, 0);
    if (chamfer > 0) band([ring, rim, rim], front - chamfer, front, Math.SQRT1_2);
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
  smooth: readonly Known[],
): { low: Point[]; high: Point[] } {
  if (size === 0) return { low: ring, high: ring };
  const edges = smooth.length > 0 ? splitAt(ring, smooth) : ring.map((at) => ({ at, size: 1 }));
  const [low, high]: [Point[], Point[]] = [[], []];
  const put = (at: Point, way: Point, by: number) => {
    low.push(at);
    high.push(by === 0 ? at : add(at, way, by));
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

/** An area, and what is asked of it for every edge. */
const knownOf = (area: MemberArea) => ({
  area,
  box: boxOf(area),
  rings: [area.outline, ...area.holes].map(pointsOf),
});
type Known = ReturnType<typeof knownOf>;

/** With more corners, where the edges run into any of the areas. */
function splitAt(ring: readonly Point[], others: readonly Known[]): Edge[] {
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const along = minus(b, a);
    const near = others.filter(
      ({ box: [left, low, right, high] }) =>
        Math.min(a.x, b.x) <= right &&
        Math.max(a.x, b.x) >= left &&
        Math.min(a.y, b.y) <= high &&
        Math.max(a.y, b.y) >= low,
    );
    if (near.length === 0) return [{ at: a, size: 1 }];
    const cuts = [0, 1];
    for (const other of near.flatMap(({ rings }) => rings)) {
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
    const edges = cuts.slice(1).map((to, k): Edge => {
      const from = cuts[k] ?? 0;
      const isFlat = near.some(({ area }) => isIn(mix(a, b, (from + to) / 2), area));
      return { at: mix(a, b, from), size: isFlat ? 0 : 1 };
    });
    return edges.filter(({ size }, k) => k === 0 || size !== edges[k - 1]?.size);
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

/** Fills an outline with holes. */
function cover(rings: readonly Point[][]): Cover {
  const [outline = [], ...all] = rings.map((ring) => ring.map(({ x, y }) => new Vector2(x, y)));
  // Rounding can leave less than a triangle of a hole.
  const holes = all.filter(({ length }) => length > 2);
  if (outline.length < 3) return { points: [], corners: [] };
  return {
    points: [outline, ...holes].flat(),
    corners: ShapeUtils.triangulateShape(outline, holes).flat(),
  };
}

/** An outline with holes in small parts, each with an outline and holes of its own. */
function tiled(rings: readonly Point[][]): Point[][][] {
  const [outline = [], ...holes] = rings;
  if (outline.length < 3) return [];
  const area = { outline: ringOf(outline), holes: holes.map(ringOf) };
  return tilesOf(area, FINE).map(ringsOf);
}

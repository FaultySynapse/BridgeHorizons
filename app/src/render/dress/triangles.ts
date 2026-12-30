import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import type { Point } from '../../engine';
import type { Piece } from './pieces';
import { add, inwards, length, minus, pointsOf, signedArea, tidy } from './plane';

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
  // Material is on the left of every edge.
  const rings = [area.outline, ...area.holes].map((ring, i) => {
    const points = tidy(pointsOf(ring));
    return signedArea(points) > 0 === (i === 0) ? points : points.reverse();
  });
  const inner = rings.map((ring, i) => {
    const side = i === 0 ? chamfer : -chamfer;
    const ways = inwards(ring);
    return ring.map((at, k) => add(at, ways[k] ?? at, side));
  });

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

  face(inner, front, 1);
  if (faceOnly) return made;
  face(rings, back, -1);
  rings.forEach((ring, i) => {
    band(ring, ring, back, front - chamfer, 0);
    if (chamfer > 0) band(ring, inner[i] ?? ring, front - chamfer, front, Math.SQRT1_2);
  });
  return made;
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

import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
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
    const flat = cover(outlines);
    for (const [a, b, c] of bends ? split(flat) : flat) {
      for (const at of up === 1 ? [a, b, c] : [a, c, b]) {
        made.position.push(at.x, at.y, z);
        made.normal.push(0, 0, up);
        made.uv.push(...grain(at));
      }
    }
  };
  /** A band around a ring, from `low` to `high`. */
  const band = (low: Point[], high: Point[], from: number, to: number, tilt: number) => {
    low.forEach((a, i) => {
      const j = (i + 1) % low.length;
      const [b, c, d] = [low[j] ?? a, high[j] ?? a, high[i] ?? a];
      const along = minus(b, a);
      const size = length(along) / Math.sqrt(1 - tilt * tilt);
      if (size === 0) return;
      const normal = { x: along.y / size, y: -along.x / size };
      const [u0, v0] = grain(add(a, normal, -INSIDE));
      const [u1, v1] = grain(add(b, normal, -INSIDE));
      const isEnd = Math.abs(v1 - v0) > Math.abs(u1 - u0);
      for (const [at, z] of [
        [a, from],
        [b, from],
        [c, to],
        [a, from],
        [c, to],
        [d, to],
      ] as const) {
        const [u, v] = grain(at);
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
    geometry.setAttribute(name, new Float32BufferAttribute(values, size));
  }
  return geometry;
}

type Triangle = readonly [Point, Point, Point];

/** Fills an outline with holes, anticlockwise. */
function cover(rings: readonly Point[][]): Triangle[] {
  const [outline = [], ...holes] = rings.map((ring) => ring.map(({ x, y }) => new Vector2(x, y)));
  if (outline.length < 3) return [];
  const all = [outline, ...holes].flat();
  return ShapeUtils.triangulateShape(outline, holes).flatMap(([i = 0, j = 0, k = 0]) => {
    const [a, b, c] = [all[i], all[j], all[k]];
    return a && b && c ? [[a, b, c] as const] : [];
  });
}

/** Halves long edges until none is left. Neighbours split a shared edge at the same place. */
function split(triangles: readonly Triangle[]): Triangle[] {
  const isLong = (a: Point, b: Point) => length(minus(a, b)) > FINE;
  const half = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  return triangles.flatMap(([a, b, c]): Triangle[] => {
    const [ab, bc, ca] = [isLong(a, b), isLong(b, c), isLong(c, a)];
    if (!ab && !bc && !ca) return [[a, b, c]];
    // Turned so that those to split come first.
    if (!ab || (ca && !bc)) return split([[b, c, a]]);
    const [p, q, r] = [half(a, b), half(b, c), half(c, a)];
    if (!bc)
      return split([
        [a, p, c],
        [p, b, c],
      ]);
    if (!ca)
      return split([
        [p, b, q],
        [a, p, q],
        [a, q, c],
      ]);
    return split([
      [a, p, r],
      [p, b, q],
      [r, q, c],
      [p, q, r],
    ]);
  });
}

import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import type { RoadLine } from './road-line';

/** PLACEHOLDER (#17): sizes chosen by eye, in metres. */
const KERB = { low: 0, high: 0.2, depth: 0.14 };
const RAILS = [
  { low: 0.55, high: 0.6, depth: 0.05 },
  { low: 0.95, high: 1.0, depth: 0.05 },
];
const POST = { low: 0, high: 0.95, depth: 0.06 };
const POST_SPACING = 2;
/** An end needs no post of its own with another this close. */
const CROWDED = 0.3;
/** Numbers for each piece of a line. */
const PIECE = 4;

/** Kerbs and railings along both edges of a road. They are for looks only: nothing can hit them. */
export class Railings {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly inner: number;

  /** `inner` is how far the edge of the road is from the middle of the bridge, in metres. */
  constructor(inner: number) {
    this.inner = inner;
    // Flat, so that they need no normals, which would have to change with every movement.
    const steel = { color: 0x9aa3a6, metalness: 0.6, roughness: 0.5, flatShading: true };
    this.object = new Mesh(
      new BufferGeometry(),
      new MeshStandardMaterial({ ...steel, transparent: true }),
    );
    this.object.castShadow = true;
    this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** `built` is the same road before it moved, where posts keep their places. */
  set(line: RoadLine, built: RoadLine, opacity: number): void {
    this.object.visible = line.length > 0;
    if (!this.object.visible) return;
    this.object.material.opacity = opacity;
    const positions: number[] = [];
    const posts = postsOn(line, built);
    for (const side of [-1, 1]) {
      for (const { low, high, depth } of [KERB, ...RAILS]) {
        const middle = side * (this.inner + KERB.depth / 2);
        for (let i = 0; i < line.length; i += PIECE) {
          const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.slice(i, i + PIECE);
          beam(positions, x0 < x1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0], low, high, middle, depth);
        }
      }
      for (const { x, y } of posts) {
        const [left, right] = [x - POST.depth / 2, x + POST.depth / 2];
        const middle = side * (this.inner + KERB.depth / 2);
        beam(positions, [left, y, right, y], POST.low, POST.high, middle, POST.depth);
      }
    }
    this.object.geometry.dispose();
    this.object.geometry = new BufferGeometry();
    this.object.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  }
}

/**
 * Where posts stand: at even steps along the built road, and at each end of the line, which breaks
 * add to. They move with the road.
 */
export function postsOn(line: RoadLine, built: RoadLine): { x: number; y: number }[] {
  const posts: { x: number; y: number }[] = [];
  const ends = new Map<string, { x: number; y: number; count: number }>();
  for (let i = 0; i < line.length; i += PIECE) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.slice(i, i + PIECE);
    const [from = 0, , to = 0] = built.slice(i, i + PIECE);
    const [least, most] = [Math.min(from, to), Math.max(from, to)];
    // One end of each piece counts, so that a post between two pieces is not there twice.
    for (let k = Math.floor(least / POST_SPACING) + 1; k * POST_SPACING <= most; k++) {
      const share = (k * POST_SPACING - from) / (to - from);
      posts.push({ x: x0 + share * (x1 - x0), y: y0 + share * (y1 - y0) });
    }
    for (const [x, y] of [
      [x0, y0],
      [x1, y1],
    ] as const) {
      const key = `${x.toFixed(4)} ${y.toFixed(4)}`;
      const end = ends.get(key) ?? { x, y, count: 0 };
      end.count++;
      ends.set(key, end);
    }
  }
  for (const { x, y, count } of ends.values()) {
    const isNear = posts.some((post) => Math.hypot(post.x - x, post.y - y) < CROWDED);
    if (count === 1 && !isNear) posts.push({ x, y });
  }
  return posts;
}

/** The faces of a beam that can be seen or throw a shadow. It goes from left to right. */
function beam(
  positions: number[],
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  low: number,
  high: number,
  middle: number,
  depth: number,
): void {
  const [front, back] = [middle + depth / 2, middle - depth / 2];
  const face = (...corners: [number, number, number][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) positions.push(...(corners[i] ?? []));
  };
  const [a, b, c, d] = [y0 + low, y1 + low, y1 + high, y0 + high];
  face([x0, a, front], [x1, b, front], [x1, c, front], [x0, d, front]);
  face([x0, d, front], [x1, c, front], [x1, c, back], [x0, d, back]);
  face([x1, b, back], [x0, a, back], [x0, d, back], [x1, c, back]);
}

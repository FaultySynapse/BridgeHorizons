import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Mesh,
  MeshStandardMaterial,
} from 'three';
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
    const posts = postsOn(line, built);
    const beams = 2 * ((1 + RAILS.length) * (line.length / PIECE) + posts.length);
    const positions = this.roomFor(beams);
    let at = 0;
    for (const side of [-1, 1]) {
      const middle = side * (this.inner + KERB.depth / 2);
      for (const shape of [KERB, ...RAILS]) {
        for (let i = 0; i < line.length; i += PIECE) {
          const [x0, y0, x1, y1] = [line[i], line[i + 1], line[i + 2], line[i + 3]] as Ends;
          if (x0 < x1) at = writeBeam(positions, at, x0, y0, x1, y1, shape, middle);
          else at = writeBeam(positions, at, x1, y1, x0, y0, shape, middle);
        }
      }
      for (const { x, y } of posts) {
        const half = POST.depth / 2;
        at = writeBeam(positions, at, x - half, y, x + half, y, POST, middle);
      }
    }
    const { geometry } = this.object;
    geometry.setDrawRange(0, beams * FACES * 6);
    geometry.getAttribute('position').needsUpdate = true;
  }

  /** Kept from frame to frame, because a new one for each takes phones too long. */
  private roomFor(beams: number): Float32Array {
    const { geometry } = this.object;
    const known = geometry.getAttribute('position') as BufferAttribute | undefined;
    if (known && known.count >= beams * FACES * 4) return known.array as Float32Array;
    const faces = Math.ceil(1.5 * beams) * FACES;
    const positions = new Float32Array(faces * 4 * 3);
    const corners = new Uint32Array(faces * 6);
    for (let face = 0; face < faces; face++) {
      corners.set(
        [0, 1, 2, 0, 2, 3].map((corner) => 4 * face + corner),
        6 * face,
      );
    }
    geometry.dispose();
    this.object.geometry = new BufferGeometry();
    const attribute = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
    this.object.geometry.setAttribute('position', attribute);
    this.object.geometry.setIndex(new BufferAttribute(corners, 1));
    return positions;
  }
}

type Ends = [number, number, number, number];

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
    if (count > 1) continue;
    const isNear = posts.some((post) => Math.hypot(post.x - x, post.y - y) < CROWDED);
    if (!isNear) posts.push({ x, y });
  }
  return posts;
}

const FACES = 3;

/**
 * Writes the front, top and back of a beam from left to right. Its underside and ends are left out,
 * because they are hardly seen. Returns where the next one goes.
 */
function writeBeam(
  positions: Float32Array,
  at: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  { low, high, depth }: typeof KERB,
  middle: number,
): number {
  const [front, back] = [middle + depth / 2, middle - depth / 2];
  let next = at;
  const corner = (x: number, y: number, z: number) => {
    positions[next++] = x;
    positions[next++] = y;
    positions[next++] = z;
  };
  corner(x0, y0 + low, front);
  corner(x1, y1 + low, front);
  corner(x1, y1 + high, front);
  corner(x0, y0 + high, front);

  corner(x0, y0 + high, front);
  corner(x1, y1 + high, front);
  corner(x1, y1 + high, back);
  corner(x0, y0 + high, back);

  corner(x1, y1 + low, back);
  corner(x0, y0 + low, back);
  corner(x0, y0 + high, back);
  corner(x1, y1 + high, back);
  return next;
}

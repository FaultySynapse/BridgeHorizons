import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  type ColorRepresentation,
  type Material,
  Matrix4,
  Mesh,
  type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN } from '../daylight';

/** Texture coordinates in metres for a plane, or for a box of this size. */
export function inMetres(geometry: BufferGeometry, width: number, height: number, depth = 0): void {
  const uv = geometry.getAttribute('uv');
  const sides = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ] as const;
  for (let i = 0; i < uv.count; i++) {
    const [across, up] = depth > 0 ? (sides[Math.floor(i / 4)] ?? [1, 1]) : [width, height];
    uv.setXY(i, across * uv.getX(i), up * uv.getY(i));
  }
}

/** Texture coordinates by the place, seen from wherever each part of it faces. */
export function byPlace(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(2 * position.count);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const isFront = Math.abs(normal.getZ(i)) > 0.7;
    const isSide = Math.abs(normal.getX(i)) > 0.7;
    uv.set(isFront ? [x, y] : isSide ? [z, y] : [x, z], 2 * i);
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}

/**
 * A surface through rows of points, which all have the same number of them. It faces the reader if
 * rows go up and points go right, and away if `flipped`.
 */
export function loft(rows: readonly (readonly Vector3[])[], flipped = false): BufferGeometry {
  const width = rows[0]?.length ?? 0;
  const geometry = new BufferGeometry().setFromPoints(rows.flat());
  const index: number[] = [];
  for (let row = 0; row + 1 < rows.length; row++) {
    for (let i = 0; i + 1 < width; i++) {
      const a = row * width + i;
      const [b, c, d] = [a + 1, a + width, a + width + 1];
      index.push(...(flipped ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
  }
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  byPlace(geometry);
  return geometry;
}

/** The same for something steep. Its picture goes along the first point of each row, and up. */
export function wall(rows: readonly (readonly Vector3[])[], flipped = false): BufferGeometry {
  const geometry = loft(rows, flipped);
  const uv = geometry.getAttribute('uv');
  let along = 0;
  let i = 0;
  for (const [index, row] of rows.entries()) {
    const [here, before] = [row[0], rows[index - 1]?.[0]];
    if (here && before) along += Math.hypot(here.x - before.x, here.z - before.z);
    for (const { y } of row) uv.setXY(i++, along, y);
  }
  return geometry;
}

type Triple = readonly [number, number, number];
export type Spot = readonly [x: number, y: number];

/** Swaps two corners of a level triangle that faces down. */
function turnUp(position: BufferGeometry['attributes'][string], first: number): void {
  const [a, b, c] = [first, first + 1, first + 2];
  const [bx, bz] = [position.getX(b), position.getZ(b)];
  const [cx, cz] = [position.getX(c), position.getZ(c)];
  const [ax, az] = [position.getX(a), position.getZ(a)];
  if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) >= 0) return;
  position.setXYZ(b, cx, position.getY(b), cz);
  position.setXYZ(c, bx, position.getY(c), bz);
}

/** Collects shapes of many colours that share a material, to draw them as one. */
export class Batch {
  private readonly shapes: BufferGeometry[] = [];

  add(geometry: BufferGeometry, colour: ColorRepresentation): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const { r, g, b } = new Color(colour);
    const { count } = flat.getAttribute('position');
    const colours = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) colours.set([r, g, b], 3 * i);
    flat.setAttribute('color', new BufferAttribute(colours, 3));
    this.shapes.push(flat);
    return this;
  }

  /** A box of this width, height and depth, standing on a place and turned about it. */
  box([width, height, depth]: Triple, at: Triple, colour: ColorRepresentation, turn = 0): this {
    const box = new BoxGeometry(width, height, depth);
    inMetres(box, width, height, depth);
    return this.add(
      box
        .translate(0, height / 2, 0)
        .rotateY(turn)
        .translate(...at),
      colour,
    );
  }

  /** All of another, moved to a place. */
  addAll(other: Batch, place = new Matrix4()): this {
    // A copy, because the other can be this one.
    for (const shape of [...other.shapes]) this.shapes.push(shape.clone().applyMatrix4(place));
    return this;
  }

  /** All of it as one, or nothing if it is empty. */
  meshes(material: Material): Mesh[] {
    const merged = this.merged();
    return merged ? [new Mesh(merged, material)] : [];
  }

  /**
   * The shadow of all of it on level ground at this height. The real shadows only reach a little way
   * around the bridge. `limit` moves an x to where that ground ends.
   */
  shadows(height: number, material: Material, limit = (x: number, _z: number) => x): Mesh[] {
    const shadow = this.merged();
    if (!shadow) return [];
    const position = shadow.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const up = Math.max(0, position.getY(i) - height) / SUN.y;
      const z = position.getZ(i) - up * SUN.z;
      position.setXYZ(i, limit(position.getX(i) - up * SUN.x, z), height + 0.05, z);
    }
    // Every shape gives a triangle that faces up and one that faces down in the same place. Where
    // these were lit in different ways, they would flicker.
    for (let i = 0; i < position.count; i += 3) turnUp(position, i);
    const normal = shadow.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
    return [new Mesh(shadow, material)];
  }

  private merged(): BufferGeometry | null {
    return this.shapes.length > 0 ? mergeGeometries(this.shapes) : null;
  }
}

import type { BufferGeometry } from 'three';
import type { Point, Station } from '../engine';

/** Tells how far along a member a place is, and how far from its middle, in metres. */
export type Grain = (at: Point) => readonly [along: number, across: number];

interface Piece {
  readonly start: Point;
  readonly way: Point;
  readonly length: number;
  /** Metres along the member before it. */
  readonly from: number;
}

/** The grain of a member, which follows its bends. A circle has it straight across. */
export function grainOf(axis: readonly Station[]): Grain {
  const [first] = axis;
  if (!first || axis.length === 1) return ({ x, y }) => [x, y];
  let passed = 0;
  const pieces = axis.slice(1).flatMap(({ position: end }, i): Piece[] => {
    const start = axis[i]?.position ?? end;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length === 0) return [];
    const way = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    const piece = { start, way, length, from: passed };
    passed += length;
    return [piece];
  });
  // Plain numbers, because this runs for every corner of what is drawn, at every change.
  const count = pieces.length;
  const [xs, ys] = [pieces.map(({ start }) => start.x), pieces.map(({ start }) => start.y)];
  const [ux, uy] = [pieces.map(({ way }) => way.x), pieces.map(({ way }) => way.y)];
  return ({ x, y }) => {
    let nearest = Infinity;
    let found = 0;
    let reached = 0;
    for (let i = 0; i < count; i++) {
      const dx = x - (xs[i] as number);
      const dy = y - (ys[i] as number);
      const wx = ux[i] as number;
      const wy = uy[i] as number;
      const { length } = pieces[i] as Piece;
      let along = dx * wx + dy * wy;
      if (along < 0) along = 0;
      else if (along > length) along = length;
      const px = dx - along * wx;
      const py = dy - along * wy;
      const distance = px * px + py * py;
      if (distance >= nearest) continue;
      nearest = distance;
      found = i;
      reached = along;
    }
    const piece = pieces[found];
    if (!piece) return [0, 0];
    const { start, way, from } = piece;
    return [from + reached, (y - start.y) * way.x - (x - start.x) * way.y];
  };
}

/** How far inside a face to look which way the grain runs there, in metres. */
const INSIDE = 0.01;

/** Gives a solid texture coordinates in metres: along the grain, and across it or into the depth. */
export function followGrain(geometry: BufferGeometry, grain: Grain): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const [along, across] = grain({ x, y });
    if (Math.abs(normal.getZ(i)) > 0.5) {
      uv.setXY(i, along, across);
      continue;
    }
    const [u, v] = grain({ x: x - INSIDE * normal.getX(i), y: y - INSIDE * normal.getY(i) });
    const isEnd = Math.abs(u - along) > Math.abs(v - across);
    if (isEnd) uv.setXY(i, along + z, across);
    else uv.setXY(i, along, across + z);
  }
}

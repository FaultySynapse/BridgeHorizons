import type { BufferGeometry } from 'three';
import type { Point, Station } from '../engine';

/** Tells how far along a member a place is, and how far from its middle, in metres. */
export type Grain = (at: Point) => readonly [along: number, across: number];

/** The grain of a member, which follows its bends. A circle has it straight across. */
export function grainOf(axis: readonly Station[]): Grain {
  const [first] = axis;
  if (!first || axis.length === 1) return ({ x, y }) => [x, y];
  let passed = 0;
  const pieces = axis.slice(1).flatMap(({ position: end }, i) => {
    const start = axis[i]?.position ?? end;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length === 0) return [];
    const way = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    const piece = { start, way, length, from: passed };
    passed += length;
    return [piece];
  });
  return ({ x, y }) => {
    let nearest = Infinity;
    let found: readonly [number, number] = [0, 0];
    for (const { start, way, length, from } of pieces) {
      const [dx, dy] = [x - start.x, y - start.y];
      const along = Math.min(length, Math.max(0, dx * way.x + dy * way.y));
      // Squared, because this runs for every corner of what is drawn, at every change.
      const [px, py] = [dx - along * way.x, dy - along * way.y];
      const distance = px * px + py * py;
      if (distance >= nearest) continue;
      nearest = distance;
      found = [from + along, dy * way.x - dx * way.y];
    }
    return found;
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

import { type BufferGeometry, ExtrudeGeometry, Shape } from 'three';
import type { Batch } from './shapes';

export const CONTAINERS = [0x9c3b2c, 0x2f5f86, 0x3d7a5a, 0xc98a35, 0x8a9096, 0x6b3f55, 0xd2cfc6];
/** In metres, as in real life: width, height and length. */
const BOX = [2.44, 2.6, 12.2] as const;

interface Afloat {
  readonly x: number;
  /** The height of the water. */
  readonly y: number;
  readonly z: number;
}

/** Pointed at the end that faces the player. */
function hull(beam: number, length: number, height: number, bow: number): BufferGeometry {
  const half = beam / 2;
  const plan = new Shape();
  plan.moveTo(-half, -length / 2);
  plan.lineTo(half, -length / 2);
  plan.lineTo(half, length / 2 - bow);
  plan.quadraticCurveTo(0.8 * half, length / 2 - 0.3 * bow, 0, length / 2);
  plan.quadraticCurveTo(-0.8 * half, length / 2 - 0.3 * bow, -half, length / 2 - bow);
  // What was up in the plan is towards the player, and its depth goes down.
  const body = new ExtrudeGeometry(plan, { depth: height, bevelEnabled: false, curveSegments: 6 });
  return body.rotateX(Math.PI / 2).translate(0, height, 0);
}

/** A ship with containers on deck, along the channel. */
export function containerShip(batch: Batch, { x, y, z }: Afloat, next: () => number): void {
  const [beam, length] = [27, 170];
  batch.add(hull(beam, length, 2.6, 30).translate(x, y - 1, z), 0x8c2f27);
  batch.add(hull(beam + 0.1, length + 0.2, 8.5, 30).translate(x, y + 1.6, z), 0x24384c);
  batch.box([beam - 1, 1.2, 14], [x, y + 10.1, z + length / 2 - 27], 0x4d5b66);
  const bridge = z - length / 2 + 26;
  for (let bay = 0; bay < 9; bay++) {
    const at = z + length / 2 - 42 - 13.6 * bay;
    if (Math.abs(at - bridge) < 13) continue;
    for (let across = -4; across <= 4; across++) {
      const high = 3 + Math.floor(3.4 * next());
      stack(batch, [x + 2.6 * across, y + 10.1, at], high, next);
    }
  }
  batch.box([beam - 3, 21, 9], [x, y + 10, bridge], 0xe6e5df);
  batch.box([beam + 3, 2.8, 7], [x, y + 31, bridge], 0xe6e5df);
  batch.box([beam + 2, 1.2, 0.3], [x, y + 32, bridge + 3.6], 0x26343e);
  batch.box([5, 9, 5], [x, y + 28, bridge - 9], 0x2f5f86);
}

/** Containers on top of each other, end on to the player. */
export function stack(
  batch: Batch,
  [x, y, z]: readonly [number, number, number],
  high: number,
  next: () => number,
): void {
  for (let i = 0; i < high; i++) {
    const colour = CONTAINERS[Math.floor(next() * CONTAINERS.length)] ?? 0;
    batch.box([...BOX], [x, y + 2.65 * i, z], colour);
  }
}

/** A crane on a quay. It reaches over the water to this side. */
export function crane(batch: Batch, { x, y, z }: Afloat, side: -1 | 1, colour: number): void {
  const [gauge, wide, high] = [20, 15, 34];
  for (const across of [-1, 1]) {
    for (const along of [-1, 1]) {
      batch.box([1.5, high, 1.5], [x + (across * gauge) / 2, y, z + (along * wide) / 2], colour);
    }
    batch.box([1.2, 1.6, wide], [x + (across * gauge) / 2, y + 11, z], colour);
    batch.box([1.2, 1.6, wide], [x + (across * gauge) / 2, y + high - 1.6, z], colour);
  }
  for (const along of [-1, 1]) {
    batch.box([gauge, 1.4, 1.2], [x, y + 11, z + (along * wide) / 2], colour);
    // The boom, from behind the crane to over the ship.
    batch.box([78, 2, 1.2], [x + side * 16, y + high, z + along * 3], colour);
    brace(batch, [x + side * 9, y + high + 20], [x + side * 50, y + high + 2], z + 3 * along);
    brace(batch, [x + side * 9, y + high + 20], [x - side * 20, y + high + 2], z + 3 * along);
    batch.box([1.2, 20, 1.2], [x + side * 9, y + high, z + along * 3], colour);
  }
  batch.box([11, 5, 8], [x - side * 12, y + high + 2, z], 0xdcdad2);
}

/** What runs along the boom of a crane, with a container on its ropes. */
export function trolley(batch: Batch, { x, y, z }: Afloat, side: -1 | 1): void {
  const at = x + side * 24;
  batch.box([3, 2.4, 3], [at, y + 31, z], 0x3b4449);
  for (const along of [-2, 2]) batch.box([0.15, 9, 0.15], [at, y + 22, z + along], 0x3b4449);
  batch.box([2.5, 2.6, 12], [at, y + 19.4, z], 0xc9762f);
}

type Spot = readonly [x: number, y: number];

function brace(batch: Batch, [x0, y0]: Spot, [x1, y1]: Spot, z: number): void {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const length = Math.hypot(dx, dy);
  const [nx, ny] = [(-dy / length) * 0.3, (dx / length) * 0.3];
  const bar = new Shape();
  bar.moveTo(x0 + nx, y0 + ny);
  bar.lineTo(x0 - nx, y0 - ny);
  bar.lineTo(x1 - nx, y1 - ny);
  bar.lineTo(x1 + nx, y1 + ny);
  const depth = 0.5;
  batch.add(
    new ExtrudeGeometry(bar, { depth, bevelEnabled: false }).translate(0, 0, z - depth / 2),
    0x5d666b,
  );
}

/** A small ship that goes from port to port, with its mast. What is under water does not count. */
export function coaster(batch: Batch): { width: number; height: number } {
  const [beam, length] = [11, 62];
  batch.add(hull(beam, length, 1.4, 13).translate(0, -0.8, 0), 0x8c2f27);
  batch.add(hull(beam + 0.1, length + 0.2, 2.6, 13).translate(0, 0.6, 0), 0x2f5d4f);
  batch.box([beam - 1, 1, 8], [0, 3.2, length / 2 - 11], 0xd9d6cc);
  // Hatches over the hold, and the house at the stern.
  for (let hatch = 0; hatch < 3; hatch++) {
    batch.box([beam - 3, 0.9, 10.5], [0, 3.2, 9.5 - 11.5 * hatch], 0xa7502f);
  }
  const stern = 7 - length / 2;
  batch.box([beam - 1.5, 3, 8], [0, 3.2, stern], 0xe6e5df);
  batch.box([beam - 0.5, 2, 5.5], [0, 6.2, stern + 0.6], 0xe6e5df);
  batch.box([beam - 1, 0.9, 0.2], [0, 6.9, stern + 3.4], 0x26343e);
  batch.box([1.8, 2, 1.8], [0, 7.4, stern - 2.8], 0x2f5f86);
  batch.box([0.25, 2, 0.25], [0, 8.2, stern + 1.5], 0xd9d6cc);
  batch.box([2.4, 0.15, 0.2], [0, 9.3, stern + 1.5], 0xd9d6cc);
  return { width: beam + 0.1, height: 10.2 };
}

/** A low boat for trips on a river. */
export function riverBoat(batch: Batch, { x, y, z }: Afloat): { width: number; height: number } {
  batch.add(hull(5.4, 30, 1.7, 7).translate(x, y - 0.4, z), 0xe9e7e0);
  batch.add(hull(5.5, 30.1, 0.4, 7).translate(x, y + 0.5, z), 0x2f5f86);
  batch.box([4.4, 2, 19], [x, y + 1.3, z - 3], 0x33434e);
  batch.box([4.8, 0.25, 20], [x, y + 3.3, z - 3], 0xf0eee8);
  batch.box([2.8, 1.7, 2.6], [x, y + 3.5, z + 4], 0xe9e7e0);
  return { width: 5.5, height: 5.2 };
}

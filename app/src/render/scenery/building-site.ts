import { ConeGeometry, CylinderGeometry } from 'three';
import type { Batch } from './shapes';

type Spot = readonly [x: number, y: number, z: number];

const STEEL = 0x8f4a34;
const WOOD = [0xc99a5e, 0xb98a50, 0xd4a86c] as const;
const CONCRETE = 0xb3b0a7;
const DARK = 0x2d3234;
const [WHITE, RED] = [0xece9e1, 0xc23b2a];
const ORANGE = 0xe06a24;

/** How high the arm of a tower crane is, in metres. */
export const CRANE = 19;

/** The mast of a tower crane, which its arm turns on. */
export function mast(batch: Batch, [x, y, z]: Spot, colour: number): void {
  batch.box([5, 0.8, 5], [x, y, z], CONCRETE);
  for (const across of [-0.9, 0.9]) {
    for (const along of [-0.9, 0.9]) {
      batch.box([0.28, CRANE, 0.28], [x + across, y, z + along], colour);
    }
  }
  for (let up = 2; up < CRANE; up += 2) {
    for (const edge of [-0.9, 0.9]) {
      batch.box([2, 0.16, 0.16], [x, y + up, z + edge], colour);
      batch.box([0.16, 0.16, 2], [x + edge, y + up, z], colour);
    }
  }
}

/** Its arm, to the right of where it turns, with a load of beams on the hook. */
export function arm(batch: Batch, colour: number): void {
  for (const along of [-0.7, 0.7]) batch.box([46, 0.3, 0.25], [11, CRANE, along], colour);
  batch.box([34, 0.25, 0.25], [17, CRANE + 1.5, 0], colour);
  for (let x = 1; x < 34; x += 2) batch.box([0.16, 1.5, 1.4], [x, CRANE, 0], colour);
  batch.box([1.1, 7, 1.1], [0, CRANE, 0], colour);
  batch.box([2, 2.4, 1.8], [1.4, CRANE - 2.2, 1.2], WHITE);
  batch.box([3.4, 2.6, 2.2], [-10, CRANE - 1.8, 0], CONCRETE);
  batch.box([0.12, 9, 0.12], [22, CRANE - 9, 0], DARK);
  batch.box([7, 0.7, 0.9], [22, CRANE - 9.9, 0], STEEL);
}

/** Boards in layers, with gaps between them. */
export function timber(batch: Batch, [x, y, z]: Spot, layers: number): void {
  for (const at of [-2, 2]) batch.box([0.3, 0.25, 2.6], [x + at, y, z], DARK);
  for (let layer = 0; layer < layers; layer++) {
    for (let i = 0; i < 4; i++) {
      const colour = WOOD[(layer + i) % WOOD.length] ?? WOOD[0];
      batch.box([7, 0.32, 0.54], [x, y + 0.25 + 0.38 * layer, z + 0.62 * (i - 1.5)], colour);
    }
  }
}

/** Steel beams with flanges, side by side. */
export function beams(batch: Batch, [x, y, z]: Spot, count: number): void {
  for (const at of [-3, 3]) batch.box([0.3, 0.3, 0.9 * count], [x + at, y, z], WOOD[1]);
  for (let i = 0; i < count; i++) {
    const beside = z + 0.9 * (i - (count - 1) / 2);
    batch.box([10, 0.12, 0.6], [x, y + 0.3, beside], STEEL);
    batch.box([10, 0.7, 0.12], [x, y + 0.4, beside], STEEL);
    batch.box([10, 0.12, 0.6], [x, y + 1.08, beside], STEEL);
  }
}

/** Concrete pipes in a pile, open towards the player. */
export function pipes(batch: Batch, [x, y, z]: Spot): void {
  const radius = 0.9;
  for (const [across, up] of [
    [-2, 0],
    [0, 0],
    [2, 0],
    [-1, 1],
    [1, 1],
    [0, 2],
  ] as const) {
    const at = [x + across * radius, y + radius * (1 + 1.74 * up), z] as const;
    const pipe = new CylinderGeometry(radius, radius, 5, 14).rotateX(Math.PI / 2);
    batch.add(pipe.translate(...at), CONCRETE);
    const hole = new CylinderGeometry(0.68, 0.68, 0.06, 14).rotateX(Math.PI / 2);
    batch.add(hole.translate(at[0], at[1], at[2] + 2.5), DARK);
  }
}

/** Blocks of concrete, one on top of two. */
export function blocks(batch: Batch, [x, y, z]: Spot): void {
  for (const at of [-1.15, 1.15]) batch.box([2.2, 1.2, 1.4], [x + at, y, z], CONCRETE);
  batch.box([2.2, 1.2, 1.4], [x, y + 1.2, z], 0xc2bfb6);
}

/** A heap of sand or gravel. */
export function heap(batch: Batch, [x, y, z]: Spot, high: number, colour: number): void {
  batch.add(new ConeGeometry(1.7 * high, high, 11).translate(x, y + high / 2, z), colour);
}

/** Offices in containers, one on the other. */
export function huts(batch: Batch, [x, y, z]: Spot, colours: readonly [number, number]): void {
  for (const [storey, colour] of colours.entries()) {
    const up = y + 2.8 * storey;
    batch.box([9, 2.7, 3], [x, up, z], colour);
    for (const at of [-2.8, 0, 2.8]) batch.box([1.5, 1.1, 0.1], [x + at, up + 1.1, z + 1.5], DARK);
  }
  batch.box([9.4, 0.15, 3.4], [x, y + 5.5, z], WHITE);
}

/** A barrier with red and white stripes, along the edge of a pit. */
export function barrier(batch: Batch, [x, y, z]: Spot): void {
  for (const at of [-1.3, 1.3]) batch.box([0.5, 0.12, 0.3], [x, y, z + at], DARK);
  for (const at of [-1.3, 1.3]) batch.box([0.1, 1.1, 0.1], [x, y, z + at], DARK);
  for (let i = 0; i < 6; i++) {
    batch.box([0.1, 0.34, 0.5], [x, y + 0.75, z + 0.5 * (i - 2.5)], i % 2 ? RED : WHITE);
  }
}

export function cone(batch: Batch, [x, y, z]: Spot): void {
  batch.box([0.6, 0.06, 0.6], [x, y, z], DARK);
  batch.add(new CylinderGeometry(0.05, 0.24, 0.8, 9).translate(x, y + 0.45, z), ORANGE);
  batch.add(new CylinderGeometry(0.13, 0.18, 0.2, 9).translate(x, y + 0.5, z), WHITE);
}

/** A building of which only the floors and columns are there yet. */
export function frame(batch: Batch, [x, y, z]: Spot, storeys: number): void {
  const [wide, deep, high] = [26, 14, 3.4];
  for (let storey = 0; storey <= storeys; storey++) {
    batch.box([wide, 0.35, deep], [x, y + high * storey, z], CONCRETE);
  }
  for (let storey = 0; storey < storeys; storey++) {
    for (const across of [-12, -6, 0, 6, 12]) {
      for (const along of [-6, 6]) {
        batch.box([0.6, high, 0.6], [x + across, y + high * storey, z + along], 0xa19e95);
      }
    }
  }
  // Bars for the next columns.
  for (const across of [-12, -6, 0, 6, 12]) {
    batch.box([0.3, 1.4, 0.3], [x + across, y + high * storeys, z + 6], STEEL);
  }
}

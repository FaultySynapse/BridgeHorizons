import { CylinderGeometry } from 'three';
import type { Batch } from './shapes';

const PAINTS = [0xe4e4e0, 0x2c3338, 0x8c2a24, 0x35587c, 0xa9adb0, 0x55635a, 0xd9d3c4];
const LORRIES = [0xd8d8d2, 0x3f6a8c, 0xa8502f, 0x5d7f56];
const DARK = 0x1c2226;

/** What stands on a road, and faces along it: 0 is away from the player. In metres and radians. */
interface Parked {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly turn: number;
}

/** A place beside and behind the middle of something that is turned. */
export function offset({ x, y, z, turn }: Parked, right: number, behind: number, up = 0) {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  return [x + cos * right + sin * behind, y + up, z - sin * right + cos * behind] as const;
}

/** Simple, because it is never seen from close by. */
export function car(batch: Batch, at: Parked, next: () => number): void {
  const paint = PAINTS[Math.floor(next() * PAINTS.length)] ?? 0;
  batch.box([1.8, 0.62, 4.3], offset(at, 0, 0, 0.32), paint, at.turn);
  batch.box([1.55, 0.48, 2.3], offset(at, 0, 0.25, 0.94), DARK, at.turn);
  batch.box([1.5, 0.06, 1.7], offset(at, 0, 0.3, 1.42), paint, at.turn);
  wheels(batch, at, [-1.35, 1.35], 0.8, 0.33);
}

export function lorry(batch: Batch, at: Parked, next: () => number): void {
  const paint = LORRIES[Math.floor(next() * LORRIES.length)] ?? 0;
  batch.box([2.4, 2.5, 2.1], offset(at, 0, -5, 0.6), paint, at.turn);
  batch.box([2.2, 0.8, 0.1], offset(at, 0, -6.06, 1.9), DARK, at.turn);
  batch.box([2.5, 2.8, 9.6], offset(at, 0, 1.1, 1.1), 0xd9d9d4, at.turn);
  wheels(batch, at, [-4.9, 3.6, 4.8], 1.05, 0.5);
}

function wheels(batch: Batch, at: Parked, axles: number[], out: number, radius: number): void {
  for (const axle of axles) {
    for (const side of [-1, 1]) {
      const wheel = new CylinderGeometry(radius, radius, 0.25, 10).rotateZ(Math.PI / 2);
      wheel.rotateY(at.turn).translate(...offset(at, side * out, axle, radius));
      batch.add(wheel, DARK);
    }
  }
}

/** A street lamp whose arm reaches to one side. */
export function lamp(batch: Batch, x: number, y: number, z: number, side: -1 | 1): void {
  batch.box([0.16, 8, 0.16], [x, y, z], 0x4b5256);
  batch.box([1.8, 0.1, 0.12], [x + side * 0.9, y + 7.9, z], 0x4b5256);
  batch.box([0.7, 0.12, 0.28], [x + side * 1.7, y + 7.8, z], 0xe8e6da);
}

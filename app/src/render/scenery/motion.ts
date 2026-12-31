import { type Material, type Mesh, type MeshLambertMaterial, type Object3D, Vector3 } from 'three';
import { clock } from '../haze';
import { Batch, loft } from './shapes';
import type { Surfaces } from './surfaces';

/** Puts something where it is after this many seconds. */
export type Step = (seconds: number) => void;

/** What moves around the bridge. Everything follows from the time alone, so it can start anywhere. */
export class Motion {
  private readonly steps: Step[] = [];

  each(step: Step): void {
    this.steps.push(step);
  }

  /** Keeps some objects moving, and gives them back. */
  add<T extends Object3D>(objects: T[], step: (object: Object3D, seconds: number) => void): T[] {
    for (const object of objects) this.each((seconds) => step(object, seconds));
    return objects;
  }

  clear(): void {
    this.steps.length = 0;
  }

  at(seconds: number): void {
    clock.value = seconds;
    for (const step of this.steps) step(seconds);
  }
}

/** From 0 to 1 and back to 0 at once, in this many seconds. */
export const loop = (seconds: number, period: number) => (((seconds / period) % 1) + 1) % 1;

/** Between -1 and 1, there and back in this many seconds. */
export const sway = (seconds: number, period: number, start = 0) =>
  Math.sin(2 * Math.PI * (seconds / period + start));

/** Rides up and down on small waves. It never gets higher than it was, to stay within its area. */
export function afloat(metres: number, period: number) {
  return (object: Object3D, seconds: number) => {
    object.position.y = metres * (sway(seconds, period) - 1);
  };
}

/** Lets the picture of water drift towards the player, at this many metres a second. */
export function drift(motion: Motion, material: Material, speed: number): void {
  const { map } = material as MeshLambertMaterial;
  if (!map) return;
  motion.each((seconds) => {
    // Never back to the start, because `unrepeated` makes each repeat of the picture look different.
    map.offset.y = -speed * map.repeat.y * seconds;
  });
}

/** Where something is that goes there and back between two places, and turns around at each. */
export function shuttle(seconds: number, length: number, speed: number, turning: number) {
  const going = length / speed;
  const at = loop(seconds, 2 * (going + turning)) * 2 * (going + turning);
  const isBack = at >= going + turning;
  const since = isBack ? at - going - turning : at;
  const along = Math.min(1, since / going);
  const turned = smooth(Math.max(0, since - going) / turning);
  return { share: isBack ? 1 - along : along, turn: Math.PI * (turned + (isBack ? 1 : 0)) };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export interface Flock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Of the circle that they fly in, in metres. */
  readonly radius: number;
  readonly count: number;
  readonly span: number;
  readonly colour: number;
  /** Seconds for a round, and for a beat of their wings. */
  readonly round: number;
  readonly beat: number;
}

/** Birds that circle over the land. */
export function birds(motion: Motion, surfaces: Surfaces, flock: Flock): Mesh[] {
  const { x, y, z, radius, count, span, colour, round, beat } = flock;
  const all = new Batch();
  for (let i = 0; i < count; i++) {
    // Loosely one behind the other, on alternate sides.
    const [out, back] = [(i % 2 ? 1 : -1) * span * (0.6 + 0.9 * i), -span * 1.5 * i];
    for (const side of [-1, 1]) {
      const [front, tail, tip] = [
        [0, 0, 0.25 * span],
        [0, 0, -0.25 * span],
        [(side * span) / 2, 0.3 * span, -0.15 * span],
      ].map(([right = 0, up = 0, ahead = 0]) => new Vector3(out + right, up, back + ahead)) as [
        Vector3,
        Vector3,
        Vector3,
      ];
      all.add(
        loft(
          [
            [tail, tip],
            [front, tip],
          ],
          side < 0,
        ),
        colour,
      );
    }
  }
  const meshes = all.meshes(surfaces('birds'));
  return motion.add(meshes, (object, seconds) => {
    const angle = 2 * Math.PI * loop(seconds, round);
    object.position.set(x + radius * Math.cos(angle), y, z + radius * Math.sin(angle));
    object.rotation.y = -angle;
    // They glide with their wings up for some of the time.
    object.scale.y = sway(seconds, 7) > 0.2 ? 0.6 : sway(seconds, beat);
  });
}

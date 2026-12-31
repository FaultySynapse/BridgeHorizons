import {
  BoxGeometry,
  ExtrudeGeometry,
  Mesh,
  type Object3D,
  PlaneGeometry,
  Shape,
  Vector2,
  Vector3,
} from 'three';
import type { Bank } from './land';
import { type Batch, byPlace, inMetres, loft, wall } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

/** How far the land goes to the sides near the bridge. It gets wider with distance. In metres. */
const WIDE = 260;
/** Behind the bridge, closer together where the player sees more. In metres. */
const STEPS = Array.from({ length: 60 }, (_, i) => 3 * i + 0.13 * i * i);

/** Where the gap goes behind the bridge. */
export interface Course {
  /** How far it has turned to the right, this many metres behind the bridge. */
  readonly bend?: (behind: number) => number;
  /** How much further away each side is by then. */
  readonly widen?: (behind: number) => number;
}

/** Rises smoothly from 0 to 1 between two values. */
export function ramp(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Where the land of a bank begins at this z. */
export function rimOf({ side, inner }: Bank, { bend, widen }: Course, { room }: Place) {
  return (z: number) => {
    const behind = Math.max(0, -room.front - z);
    return inner + (bend?.(behind) ?? 0) + side * (widen?.(behind) ?? 0);
  };
}

/** Keeps what lies on a bank from reaching out over the gap. */
export function limitTo(side: -1 | 1, rim: (z: number) => number) {
  return (x: number, z: number) => (side < 0 ? Math.min(x, rim(z)) : Math.max(x, rim(z)));
}

function rowsTo(far: number, front: number): number[] {
  return [...STEPS.filter((step) => step < far), far].map((step) => -front - step);
}

/** What is cut through at the front, and the road on it. */
export function cutBank(
  { side, outer, top }: Bank,
  { floor, room, surfaces }: Place,
  { land, cut }: { land: SurfaceName; cut: SurfaceName },
): Mesh[] {
  const height = top - floor + 1;
  // A little behind the front of the bridge, so that members show where they reach into it.
  const face = 0.998 * room.front;
  const depth = face + room.front;
  const box = new BoxGeometry(WIDE, height, depth);
  box.translate(outer + (side * WIDE) / 2, top - height / 2, face - depth / 2);
  byPlace(box);
  const [on, inside] = [surfaces(land), surfaces(cut)];

  const strip = new PlaneGeometry(WIDE, 2 * room.inner).rotateX(-Math.PI / 2);
  inMetres(strip, WIDE, 2 * room.inner);
  strip.translate(outer + (side * WIDE) / 2, top + 0.03, 0);
  return shaded([
    new Mesh(box, [inside, inside, on, inside, inside, inside]),
    new Mesh(strip, surfaces('road')),
  ]);
}

/** Level land behind the bridge, up to the gap. */
export function plain(
  bank: Bank,
  course: Course,
  place: Place,
  { land, far }: { land: SurfaceName; far: number },
): Mesh[] {
  const { side, outer, top } = bank;
  const rim = rimOf(bank, course, place);
  const rows = rowsTo(far, place.room.front).map((z) => [
    new Vector3(rim(z), top, z),
    new Vector3(outer + side * (WIDE - z), top, z),
  ]);
  return shaded([new Mesh(loft(rows, side < 0), place.surfaces(land))]);
}

/** A step of the side of a gap: how far it reaches in, in metres, and how far down, from 0 to 1. */
export type Step = readonly [into: number, down: number];

/** The side of the gap behind the bridge, from the land to below the floor. */
export function sideOfGap(
  bank: Bank,
  course: Course,
  place: Place,
  { face, far, steps }: { face: SurfaceName; far: number; steps: (behind: number) => Step[] },
): Mesh[] {
  const { side, top } = bank;
  const rim = rimOf(bank, course, place);
  const height = top - place.floor + 1;
  const rows = rowsTo(far, place.room.front).map((z) => {
    const behind = -place.room.front - z;
    // Straight down at first, where it meets the ground under the bridge.
    const share = ramp(0, 8, behind);
    return ([[0, 0], ...steps(behind)] as Step[]).map(
      ([into, down]) => new Vector3(rim(z) - side * share * into, top - height * down, z),
    );
  });
  return shaded([new Mesh(wall(rows, side > 0), place.surfaces(face))]);
}

/** A raised road, with a slope down to the floor behind it. */
export function embankment(bank: Bank, place: Place, crest: number): Mesh[] {
  const { side, inner, top } = bank;
  const { floor, room, surfaces } = place;
  const height = top - floor + 0.5;
  const profile = new Shape(
    [
      [room.front, top],
      [room.front + crest, top],
      [room.front + crest + 1.8 * height, top - height],
      [room.front, top - height],
    ].map(([x, y]) => new Vector2(x, y)),
  );
  const length = Math.abs(bank.outer + side * WIDE - inner);
  const slope = new ExtrudeGeometry(profile, { depth: length, bevelEnabled: false });
  // What was to the right is now behind, and what was to the front is on the right.
  slope.rotateY(Math.PI / 2).translate(side > 0 ? inner : inner - length, 0, 0);
  byPlace(slope);
  return shaded([new Mesh(slope, [surfaces('earth'), surfaces('grass')])]);
}

/**
 * Level water, or whatever else is at the bottom of the gap. The player may build below it, so it has
 * to be one of the surfaces that let that show.
 */
export function floorOf({ floor, surfaces }: Place, surface: SurfaceName): Mesh[] {
  const [width, depth] = [1600, 900];
  const plane = new PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  inMetres(plane, width, depth);
  const mesh = new Mesh(plane.translate(0, floor, -depth / 2 + 200), surfaces(surface));
  // Before the grid and everything else that is see-through.
  mesh.renderOrder = -1;
  return shaded([mesh]);
}

/** Flat things on the floor. Those that were added later lie on top. */
export function painted(marks: Batch, { surfaces }: Place): Mesh[] {
  const meshes = marks.meshes(surfaces('paint'));
  // After the floor, and before the grid.
  for (const mesh of meshes) mesh.renderOrder = -0.5;
  return shaded(meshes);
}

/** What the ground that the player builds on stands on, where it ends above the floor. */
export function footings({ footings, floor, room, surfaces }: Place, surface: SurfaceName): Mesh[] {
  return shaded(
    footings.map(({ left, right, top }) => {
      const height = top - floor + 1;
      const block = new BoxGeometry(right - left, height, 1.99 * room.front);
      block.translate((left + right) / 2, top - height / 2, 0);
      byPlace(block);
      return new Mesh(block, surfaces(surface));
    }),
  );
}

/** Lets things take the real shadows, for whatever is close to the bridge. */
export function shaded<T extends Object3D>(objects: T[]): T[] {
  for (const object of objects) object.receiveShadow = true;
  return objects;
}

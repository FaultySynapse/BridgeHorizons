import {
  BoxGeometry,
  ExtrudeGeometry,
  type Material,
  Mesh,
  type Object3D,
  PlaneGeometry,
  Shape,
  Vector2,
  Vector3,
} from 'three';
import type { Bank } from './land';
import { DRAWN, FACE } from './section';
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

/** How far parts of the cut reach over each other, or the sky shines through between them. In metres. */
export const LAP = 0.02;

/** What is cut through at the front, and the road on it. */
export function cutBank(
  { side, outer, top }: Bank,
  { floor, room, surfaces }: Place,
  { land, cut }: { land: SurfaceName; cut: SurfaceName },
): Mesh[] {
  // From the floor down it is one with the rest of the section.
  const height = top - floor + LAP;
  const face = FACE * room.front;
  const depth = face + room.front;
  const box = new BoxGeometry(WIDE + LAP, height, depth);
  box.translate(outer + (side * (WIDE - LAP)) / 2, top - height / 2, face - depth / 2);
  byPlace(box);
  // Only the top and the front. A side would show as a thin line at the edge of what stands beside it.
  const seen = [2, 4];
  box.groups = box.groups.filter(({ materialIndex = 0 }) => seen.includes(materialIndex));
  const [on, inside] = [surfaces(land), surfaces(cut)];

  const strip = new PlaneGeometry(WIDE, 2 * room.inner).rotateX(-Math.PI / 2);
  inMetres(strip, WIDE, 2 * room.inner);
  strip.translate(outer + (side * WIDE) / 2, top + 0.03, 0);
  const block = new Mesh(box, [inside, inside, on, inside, inside, inside]);
  // One with the rest of the cut, so that what is buried shows on both.
  block.renderOrder = DRAWN.face;
  return shaded([block, new Mesh(strip, surfaces('road'))]);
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

type Ends = readonly [from: number, to: number];

/** How far the floor comes forward from the cut through the ground, past the camera. In metres. */
export const FORWARD = 1000;

/** A level surface between the banks, `above` the bottom of the gap. */
export function level(
  { floor, gap }: Place,
  material: Material,
  width: number,
  depth: number,
  z: number,
  above = 0,
): Mesh {
  const plane = new PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  byPlace(plane.translate(gap.middle, floor + above, z));
  return new Mesh(plane, material);
}

/**
 * The level ground at the bottom of the gap, where there is no water. In front of the cut it goes on
 * past the camera, but only as wide as the gap. The player may build below it, so it has to be one
 * of the surfaces that let that show. In front there can be a `lane` of another surface along the
 * middle.
 */
export function floorOf(
  { floor, gap, room, surfaces }: Place,
  surface: SurfaceName,
  lane?: { surface: SurfaceName; width: number },
): Mesh[] {
  const front = FACE * room.front;
  const sheet = (name: SurfaceName, [left, right]: Ends, [far, near]: Ends) => {
    const plane = new PlaneGeometry(right - left, near - far).rotateX(-Math.PI / 2);
    byPlace(plane.translate((left + right) / 2, floor, (far + near) / 2));
    const mesh = new Mesh(plane, surfaces(name));
    // Before the grid and everything else that is see-through.
    mesh.renderOrder = -1;
    return [mesh, solidBelow(mesh, surfaces(name, true))];
  };
  const ahead: Ends = [front, front + FORWARD];
  const { left, right, middle } = gap;
  const half = (lane?.width ?? 0) / 2;
  return shaded([
    ...sheet(surface, [middle - 800, middle + 800], [front - 700, front]),
    // Side by side, as two on top of each other would hide more.
    ...sheet(surface, [left, middle - half], ahead),
    ...(lane ? sheet(lane.surface, [middle - half, middle + half], ahead) : []),
    ...sheet(surface, [middle + half, right], ahead),
  ]);
}

/**
 * What hides the cut through the ground and the sky, but not what is built. So only the bridge shows
 * through the bottom of the gap, which looks alike in front of the bridge and behind it.
 */
function solidBelow({ geometry }: Mesh, material: Material, above = 0): Mesh {
  const mesh = new Mesh(geometry.clone(), material);
  mesh.renderOrder = DRAWN.ahead + above;
  return mesh;
}

/** How long one piece of a painted line may be, in metres. */
const PIECE = 60;

/**
 * A line painted on the floor, from this `far` behind the bridge to past the camera. It is in pieces, as
 * graphics cards work out the depth of a long thin one so roughly that it shows through the ground.
 */
export function painting(marks: Batch, x: number, y: number, far: number, colour: number): void {
  const count = Math.ceil((far + FORWARD) / PIECE);
  const length = (far + FORWARD) / count;
  for (let i = 0; i < count; i++) {
    marks.box([0.16, 0.03, length], [x, y, (i + 0.5) * length - far], colour);
  }
}

/** Flat things on the floor. Those that were added later lie on top. */
export function painted(marks: Batch, { surfaces }: Place): Mesh[] {
  const meshes = marks.meshes(surfaces('paint'));
  // After the floor, and before the grid.
  for (const mesh of meshes) mesh.renderOrder = -0.5;
  const solid = surfaces('paint', true);
  return shaded([...meshes, ...meshes.map((mesh) => solidBelow(mesh, solid, 0.1))]);
}

/**
 * What the ground that the player builds on stands on, where it ends above the floor. In the gap it goes
 * on to the bed, which is this `deep` below. Beside it, the cut goes on from the floor.
 */
export function footings(
  { footings, floor, gap, room, surfaces }: Place,
  surface: SurfaceName,
  deep = 0,
): Mesh[] {
  return shaded(
    footings.flatMap(({ left, right, top }) => {
      const isInGap = left >= gap.left && right <= gap.right;
      if (!isInGap && top <= floor) return [];
      // Two faces in one plane would flicker, so they hardly overlap.
      const height = top - floor + (isInGap ? deep + 1 : LAP);
      if (height <= 0) return [];
      const block = new BoxGeometry(right - left, height, 2 * FACE * room.front);
      block.translate((left + right) / 2, top - height / 2, 0);
      byPlace(block);
      const mesh = new Mesh(block, surfaces(surface));
      mesh.renderOrder = DRAWN.footing;
      return mesh;
    }),
  );
}

/** Lets things take the real shadows, for whatever is close to the bridge. */
export function shaded<T extends Object3D>(objects: T[]): T[] {
  for (const object of objects) object.receiveShadow = true;
  return objects;
}

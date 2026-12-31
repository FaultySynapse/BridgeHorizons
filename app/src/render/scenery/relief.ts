import {
  BufferAttribute,
  Color,
  ExtrudeGeometry,
  Mesh,
  PlaneGeometry,
  Shape,
  Vector2,
  Vector3,
} from 'three';
import type { MaterialId } from '../../engine';
import { type Course, LAP, ramp, shaded } from './ground';
import { drift } from './motion';
import { DRAWN, FACE } from './section';
import { byPlace, loft } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

/** How far apart its points are across, near the bridge, in metres. */
const ACROSS = 1.5;
/** How far it goes to the sides, and how many points that takes. */
const WIDE = 320;
const BESIDE = 14;
const BACK = Array.from({ length: 40 }, (_, i) => 2.5 * i + 0.16 * i * i);

/** PLACEHOLDER (#17): how each kind of ground looks from above, by eye. */
const COLOURS: Partial<Record<MaterialId, number>> = {
  soil: 0x747d47,
  silt: 0x857d66,
  rock: 0x8d8b84,
};
/** Of what is too steep for grass. */
const BARE = new Color(0x86704f);

/** How far land and water go on under the first hills, in metres. */
const BEYOND = 40;

export interface Lie {
  /** The height and the kind of the ground at a place behind the bridge. */
  at(x: number, z: number): { readonly y: number; readonly material: MaterialId };
  readonly water: number;
}

interface Look {
  readonly course: Course;
  /** How much hills rise with distance, and how far it goes, in metres. */
  readonly rise: number;
  readonly far: number;
}

/**
 * Ground that goes on behind the bridge as it is under it, and rises to hills away from the water.
 * What people have built into it does not go on.
 */
export function lieOf(place: Place, { course, rise }: Pick<Look, 'course' | 'rise'>): Lie {
  const { banks, gap, relief, room, floor, stream } = place;
  const [left, right] = [banks[0], banks.at(-1)];
  const from = left?.outer ?? gap.left;
  const to = banks.length > 1 ? (right?.outer ?? gap.right) : gap.right;
  const profile: { x: number; y: number; material: MaterialId }[] = [];
  const count = Math.ceil((to - from) / ACROSS);
  for (let i = 0; i <= count; i++) {
    const x = from + ((to - from) * i) / count;
    const here = relief.at(x);
    const isEnd = i === 0 || i === count;
    if (here && here.material !== 'concrete') profile.push({ x, ...here });
    else if (isEnd) profile.push({ x, y: here?.y ?? left?.top ?? 0, material: 'soil' });
    // Where nothing is known, the land is as low as the floor.
    else if (!here) profile.push({ x, y: floor - 1, material: 'soil' });
  }
  const lowest = Math.min(...profile.map(({ y }) => y));
  const water = Math.max(floor, lowest + stream);
  const top = Math.max(...banks.map((bank) => bank.top));

  const natural = (x: number) => {
    const next = profile.findIndex((point) => point.x >= x);
    const [after, before] = [profile[next], profile[next - 1]];
    const end = after ?? profile.at(-1);
    // Grass grows on whatever is beyond.
    if (!after || !before) return { y: end?.y ?? 0, material: 'soil' as const };
    const t = (x - before.x) / (after.x - before.x);
    const { material } = t < 0.5 ? before : after;
    return { y: before.y + (after.y - before.y) * t, material };
  };
  const { bend, widen } = course;
  const at = (x: number, z: number) => {
    const behind = Math.max(0, -room.front - z);
    const from = x - (bend?.(behind) ?? 0) - gap.middle;
    // As if it were closer together, so that all of it gets wider.
    const wider = 1 + (widen?.(behind) ?? 0) / Math.max(1, (gap.right - gap.left) / 2);
    const { y, material } = natural(gap.middle + from / wider);
    const dry = ramp(water, Math.max(water + 1, top), y);
    const aside = ramp(0, 160, Math.max(0, Math.abs(x - gap.middle) - (to - from) / 2));
    const waves = 0.5 + 0.28 * Math.sin(x / 31 + z / 47) + 0.22 * Math.sin(x / 17 - z / 23 + 1.7);
    const hill =
      rise * dry * waves * Math.max(ramp(12, 170, behind), 0.4 * aside * ramp(4, 40, behind));
    const bumps = 0.35 * ramp(1, 14, behind) * Math.sin(x / 5.3 + 2 * Math.sin(z / 8.1));
    return { y: y + hill + bumps * dry, material };
  };
  return { at, water };
}

/** The land itself, in the colours of what it is made of. */
export function land({ floor, gap, room, surfaces }: Place, { at }: Lie, far: number): Mesh[] {
  const half = (gap.right - gap.left) / 2 + 24;
  const inner = Math.ceil((2 * half) / ACROSS);
  const outer = Array.from({ length: BESIDE }, (_, i) => WIDE * ((i + 1) / BESIDE) ** 1.7);
  const columns = [
    ...outer.map((x) => -half - x).reverse(),
    ...Array.from({ length: inner + 1 }, (_, i) => -half + (2 * half * i) / inner),
    ...outer.map((x) => half + x),
  ].map((x) => gap.middle + x);
  const rows = [...BACK.filter((behind) => behind < far), far, far + BEYOND].map(
    (behind) => -room.front - behind,
  );
  const ground = rows.flatMap((z) => columns.map((x) => ({ x, z, ...at(x, z) })));
  const width = columns.length;
  const points = rows.map((_, row) =>
    ground.slice(row * width, (row + 1) * width).map(({ x, y, z }) => new Vector3(x, y, z)),
  );
  const geometry = loft(points);
  const normal = geometry.getAttribute('normal');
  const colours = new Float32Array(3 * ground.length);
  ground.forEach(({ material }, i) => {
    const colour = new Color(COLOURS[material] ?? COLOURS.soil);
    if (material === 'soil') colour.lerp(BARE, 1 - ramp(0.72, 0.9, normal.getY(i)));
    colour.toArray(colours, 3 * i);
  });
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  // It cannot follow every bend of the ground under the bridge. Where it is higher, this closes the gap.
  const edge = points[0] ?? [];
  const skirt = loft([edge.map(({ x, y, z }) => new Vector3(x, Math.min(y, floor), z)), edge]);
  const twice = [...colours.subarray(0, 3 * width), ...colours.subarray(0, 3 * width)];
  skirt.setAttribute('color', new BufferAttribute(new Float32Array(twice), 3));
  return shaded([geometry, skirt].map((part) => new Mesh(part, surfaces('relief'))));
}

/**
 * Water on the ground, up to the front of the bridge, where it is cut like the ground. It drifts
 * towards the player at this `speed`, in metres a second.
 *
 * PLACEHOLDER (#248): where the ground does not go on from bank to bank, water comes forward from the cut.
 */
export function waterOn(
  place: Place,
  { water }: Lie,
  { far, speed }: { far: number; speed: number },
): Mesh[] {
  const { gap, motion, relief, room, surfaces } = place;
  drift(motion, surfaces('stream'), speed);
  const face = 0.997 * room.front;
  const depth = far + BEYOND + room.front + face;
  const width = gap.right - gap.left + 2 * WIDE;
  const top = new PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  byPlace(top.translate(gap.middle, water, face - depth / 2));
  const columns = Array.from(
    { length: 2 * Math.ceil(gap.right - gap.left) + 1 },
    (_, i) => gap.left + i / 2,
  );
  const beds = columns.map((x) => Math.min(water, relief.at(x)?.y ?? water));
  const front = loft([
    columns.map((x, i) => new Vector3(x, beds[i], face)),
    columns.map((x) => new Vector3(x, water, face)),
  ]);
  // Alike all the way down, so that nothing seems to fall there, and too wide to look like stripes.
  const uv = front.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 25, face);
  const meshes = [top, front].map((geometry) => new Mesh(geometry, surfaces('stream')));
  // Before the grid and everything else that is see-through.
  for (const mesh of meshes) mesh.renderOrder = -1;
  return shaded(meshes);
}

/** What the ground that the player builds on lies on, down to the floor. */
export function bedrock(place: Place, surface: SurfaceName): Mesh[] {
  const { relief, floor, room, surfaces } = place;
  const face = FACE * room.front;
  const stretches: Vector2[][] = [];
  relief.corners.forEach((right, i) => {
    const left = relief.corners[i - 1];
    if (left === undefined) return;
    // A little inside, where only what is between the two counts.
    const inset = 1e-6 * (right - left);
    const [from, to] = [relief.foot(left + inset), relief.foot(right - inset)];
    if (from === null || to === null) return;
    const top = [new Vector2(left, from), new Vector2(right, to)];
    const before = stretches.at(-1);
    if (before?.at(-1)?.x === left) before.push(...top);
    else stretches.push(top);
  });
  return shaded(
    stretches.map((top) => {
      const [left = 0, right = 0] = [top[0]?.x, top.at(-1)?.x];
      const bottom = [new Vector2(right, floor - LAP), new Vector2(left, floor - LAP)];
      const block = new ExtrudeGeometry(new Shape([...top, ...bottom]), {
        depth: face + room.front,
        bevelEnabled: false,
      });
      byPlace(block.translate(0, 0, -room.front));
      const mesh = new Mesh(block, surfaces(surface));
      mesh.renderOrder = DRAWN.footing;
      return mesh;
    }),
  );
}

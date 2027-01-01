import {
  BufferAttribute,
  Color,
  Mesh,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { MaterialId } from '../../engine';
import { type Course, FORWARD, LAP, level, ramp, shaded } from './ground';
import { drift } from './motion';
import { DRAWN, FACE } from './section';
import { byPlace, loft, type Spot } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';
import { lay, sink } from './water';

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
  const tops = banks.map((bank) => bank.top);
  // Where the ground is not as deep as the water would be, the road stays dry.
  const water = Math.max(floor, Math.min(lowest + stream, Math.min(...tops) - 2));
  const top = Math.max(...tops);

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

/** The height of the water, whether it follows the ground or only lies at the bottom of the gap. */
export const waterOf = (place: Place): number =>
  place.stream > 0 ? lieOf(place, { course: {}, rise: 0 }).water : place.floor;

/** The land itself, in the colours of what it is made of. */
export function land(
  { floor, gap, room, surfaces }: Place,
  { at, water }: Lie,
  far: number,
): Mesh[] {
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
  sink(geometry, water);
  const sunk = geometry.getAttribute('color').array;
  /** An upright strip from a row down to these heights, or up, in the colours of that row all the way. */
  const strip = (row: number, to: (y: number) => number, side: 'down' | 'up') => {
    const edge = points[row] ?? [];
    const other = edge.map(({ x, y, z }) => new Vector3(x, to(y), z));
    // It is seen from the front.
    const part = loft(side === 'down' ? [other, edge] : [edge, other]);
    const along = sunk.slice(3 * width * row, 3 * width * (row + 1));
    part.setAttribute('color', new BufferAttribute(new Float32Array([...along, ...along]), 3));
    return part;
  };
  // It cannot follow every bend of the ground under the bridge. Where it is higher, this closes the gap.
  const skirt = strip(0, (y) => Math.min(y, floor), 'down');
  // Where deep water ends one would look out below the hills.
  const end = strip(rows.length - 1, (y) => Math.max(y, water), 'up');
  return shaded([geometry, skirt, end].map((part) => new Mesh(part, surfaces('relief'))));
}

/**
 * The bed of the water at the cut, for each stretch from shore to shore. Like the land behind, it
 * leaves out what people have built into it.
 */
export function bedsAtCut({ floor, gap, relief }: Place, { water }: Pick<Lie, 'water'>): Spot[][] {
  const count = 2 * Math.ceil(gap.right - gap.left);
  const beds: Spot[][] = [];
  let before: Spot | undefined;
  for (let i = 0; i <= count; i++) {
    const x = gap.left + ((gap.right - gap.left) * i) / count;
    const here = relief.at(x);
    if (here?.material === 'concrete') continue;
    // Where nothing is known, the ground is as low as the floor.
    const spot: Spot = [x, here?.y ?? floor - 1];
    const wasWet = before !== undefined && before[1] < water;
    const isWet = spot[1] < water;
    if (isWet && !wasWet)
      beds.push(
        before
          ? []
          : [
              [gap.left, water],
              [gap.left, spot[1]],
            ],
      );
    if (before && isWet !== wasWet) {
      const share = (water - before[1]) / (spot[1] - before[1]);
      beds.at(-1)?.push([before[0] + share * (x - before[0]), water]);
    }
    if (isWet) beds.at(-1)?.push(spot);
    before = spot;
  }
  if (before && before[1] < water) {
    beds.at(-1)?.push([gap.right, before[1]], [gap.right, water]);
  }
  return beds;
}

/**
 * Water on the ground, which drifts towards the player at this `speed`, in metres a second. In front
 * of the cut it goes on past the camera with its bed, as wide as it is there. The bed only hides the
 * cut: the ground that the player builds on shows through the water.
 */
export function waterOn(
  place: Place,
  { water }: Lie,
  { far, speed, bed }: { far: number; speed: number; bed: SurfaceName },
): Mesh[] {
  const { floor, gap, motion, room, surfaces } = place;
  const surface = surfaces('stream');
  drift(motion, surface, speed);
  const face = FACE * room.front;
  const depth = far + BEYOND + room.front + face;
  const width = gap.right - gap.left + 2 * WIDE;
  const top = [level(place, surface, width, depth, face - depth / 2, water - floor)];
  const beds: Mesh[] = [];
  for (const spots of bedsAtCut(place, { water })) {
    const [left, right] = [spots[0]?.[0] ?? 0, spots.at(-1)?.[0] ?? 0];
    const sheet = new PlaneGeometry(right - left, FORWARD).rotateX(-Math.PI / 2);
    byPlace(sheet.translate((left + right) / 2, water, face + FORWARD / 2));
    top.push(new Mesh(sheet, surface));
    // Below the bridge it shows where there is no ground.
    const rows = [face + FORWARD, face, -room.front].map((z) =>
      spots.map(([x, y]) => new Vector3(x, y, z)),
    );
    const below = new Mesh(loft(rows), surfaces(bed, true));
    lay(below.geometry);
    sink(below.geometry, water);
    below.renderOrder = DRAWN.ahead;
    beds.push(below);
  }
  // Before the grid and everything else that is see-through.
  for (const mesh of top) mesh.renderOrder = -1;
  return shaded([...top, ...beds]);
}

/** The cut through what the ground that the player builds on lies on, down to the floor. */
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
    // Up behind the ground, whose edge is bevelled, or one could look in between the two.
    const top = [new Vector2(left, from + LAP), new Vector2(right, to + LAP)];
    const before = stretches.at(-1);
    if (before?.at(-1)?.x === left) before.push(...top);
    else stretches.push(top);
  });
  return shaded(
    stretches.map((top) => {
      const [left = 0, right = 0] = [top[0]?.x, top.at(-1)?.x];
      const bottom = [new Vector2(right, floor - LAP), new Vector2(left, floor - LAP)];
      const front = new ShapeGeometry(new Shape([...top, ...bottom]));
      byPlace(front.translate(0, 0, face));
      const mesh = new Mesh(front, surfaces(surface));
      mesh.renderOrder = DRAWN.footing;
      return mesh;
    }),
  );
}

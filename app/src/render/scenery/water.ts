import { BufferAttribute, Color, IcosahedronGeometry, Mesh, Vector3 } from 'three';
import { random } from '../textures';
import { type Course, FORWARD, level, rimOf, shaded } from './ground';
import { drift } from './motion';
import { DRAWN, FACE } from './section';
import { Batch, loft, type Spot } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

/** Water with a bed below it. PLACEHOLDER: only for looks, so nothing can be built on the bed. */
export interface River {
  readonly surface: 'river' | 'sea' | 'mud';
  /** How fast it flows towards the player, in metres a second. */
  readonly speed: number;
  /** In the middle, in metres. */
  readonly depth: number;
  readonly bed: SurfaceName;
  /** How many stones there are around the bridge, and their colour. */
  readonly stones: number;
  readonly stone: number;
}

/** How far down the sides of the gap go below the water, in metres. The bed begins above that. */
const SIDES = 0.95;
/** Points of the bed across. */
const ACROSS = 28;
/** Where the bed is further than this behind the bridge, only its level bottom is drawn. In metres. */
const FAR = 90;
/** How much light is lost per metre of water: more of the red than of the blue. */
const LOST = [0.34, 0.13, 0.12] as const;

/** How far below the water the bed is, from side to side, with bars and holes in it. */
export function depthAt(x: number, z: number, share: number, { depth }: River): number {
  const toSide = Math.min(share, 1 - share);
  const slope = Math.min(1, toSide / 0.3);
  const uneven =
    0.5 * Math.sin(0.37 * x + 0.21 * z) +
    0.3 * Math.sin(0.83 * x - 0.47 * z + 2) +
    0.2 * Math.sin(1.9 * z);
  return SIDES + (depth - SIDES) * slope * (2 - slope) * (0.86 + 0.14 * uneven);
}

/** In front of where the ground is cut it is never higher than there, or it would hide what is built. */
export function depthAhead(x: number, z: number, share: number, face: number, water: River) {
  const deep = depthAt(x, z, share, water);
  return z > face ? Math.max(deep, depthAt(x, face, share, water)) : deep;
}

/** The bed where the ground is cut, from left to right. */
export function bedAtCut({ floor, gap, room }: Place, water: River): Spot[] {
  const z = FACE * room.front;
  return Array.from({ length: ACROSS + 1 }, (_, i) => {
    const share = i / ACROSS;
    const x = gap.left + share * (gap.right - gap.left);
    return [x, floor - (i === 0 || i === ACROSS ? 0 : depthAt(x, z, share, water))];
  });
}

/** A see-through river or sea, and its bed. In front of the bridge it is only as wide as the gap. */
export function river(place: Place, course: Course, water: River): Mesh[] {
  const { banks, floor, gap, motion, room, surfaces } = place;
  const face = FACE * room.front;
  const surface = surfaces(water.surface);
  drift(motion, surface, water.speed);
  const width = gap.right - gap.left;
  const top = [
    level(place, surface, 1600, 700, face - 350),
    level(place, surface, width, FORWARD, face + FORWARD / 2),
  ];
  // Before the grid and everything else that is see-through.
  for (const mesh of top) mesh.renderOrder = -1;

  const rims = ([-1, 1] as const).map((side) => {
    const bank = banks.find((bank) => bank.side === side);
    return bank ? rimOf(bank, course, place) : () => gap.right;
  });
  const row = (z: number, isAhead: boolean) => {
    const [left, right] = isAhead ? [gap.left, gap.right] : rims.map((rim) => rim(z));
    return Array.from({ length: ACROSS + 1 }, (_, i) => {
      const share = i / ACROSS;
      const x = (left ?? 0) + share * ((right ?? 0) - (left ?? 0));
      // It closes with the water at both sides, as nothing else is drawn there soon enough.
      const isEdge = i === 0 || i === ACROSS;
      return new Vector3(x, floor - (isEdge ? 0 : depthAhead(x, z, share, face, water)), z);
    });
  };
  /** From 0 to a length, in steps that get longer. */
  const steps = (length: number) => {
    const all = [0];
    for (let at = 1.2, step = 1.2; at < length; at += step) {
      all.push(at);
      step *= 1.08;
    }
    return [...all, length];
  };
  const material = surfaces(water.bed);
  const ahead = new Mesh(
    loft(
      steps(FORWARD)
        .reverse()
        .map((step) => row(face + step, true)),
    ),
    material,
  );
  // Below the bridge, where it must not cut through members that go down into it.
  const back = -room.front;
  const under = new Mesh(loft([face, 0, back].map((z) => row(z, true))), surfaces(water.bed, true));
  const behind = new Mesh(loft(steps(FAR).map((step) => row(back - step, false))), material);
  // Not closer, where it would show beside the gap, in front of the cut.
  const bottom = level(place, material, 1600, 700, face - FAR - 345, -water.depth);
  const beds = [ahead, under, behind, bottom];
  for (const mesh of beds) {
    // They hide the cut through the ground, but not what is built into it.
    mesh.renderOrder = DRAWN.ahead;
    lay(mesh.geometry);
    sink(mesh.geometry, floor);
  }

  return shaded([...top, ...beds, ...stones(place, water)]);
}

/** Stones that lie on the bed, in front of the bridge and behind it. */
function stones(place: Place, water: River): Mesh[] {
  const { floor, gap, room, surfaces } = place;
  const next = random(151);
  const [ahead, behind] = [new Batch(), new Batch()];
  for (let i = 0; i < water.stones; i++) {
    const share = 0.06 + 0.88 * next();
    const x = gap.left + share * (gap.right - gap.left);
    const isAhead = next() < 0.6;
    const z = isAhead ? room.front + 1.5 + 30 * next() ** 1.5 : -room.front - 1.5 - 16 * next();
    const size = 0.2 + 0.75 * next() ** 2;
    const y = floor - depthAhead(x, z, share, FACE * room.front, water);
    const stone = new IcosahedronGeometry(size, 1).scale(1.2, Math.min(0.6, 0.7 / size), 1);
    const colour = new Color(water.stone).multiplyScalar(0.75 + 0.5 * next());
    (isAhead ? ahead : behind).add(
      stone.rotateY(6 * next()).translate(x, y + 0.1 * size, z),
      colour,
    );
  }
  const material = surfaces('plain');
  // Those in front hide nothing that is built behind them.
  const all = [...ahead.meshes(surfaces('plain', true)), ...behind.meshes(material)];
  for (const mesh of all) {
    // After the bed below them.
    mesh.renderOrder = DRAWN.ahead + 0.1;
    sink(mesh.geometry, floor);
  }
  return all;
}

/** Its picture as seen from above, also where it is steep. */
export function lay(geometry: Mesh['geometry']): void {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i), position.getZ(i));
}

/** Makes it darker the deeper it is, as the water takes some of the light. */
export function sink(geometry: Mesh['geometry'], floor: number): void {
  const position = geometry.getAttribute('position');
  const colour = geometry.getAttribute('color');
  const colours = new Float32Array(3 * position.count);
  for (let i = 0; i < position.count; i++) {
    const deep = Math.max(0, floor - position.getY(i));
    const own = colour ? [colour.getX(i), colour.getY(i), colour.getZ(i)] : [1, 1, 1];
    colours.set(
      LOST.map((lost, k) => (own[k] ?? 1) * Math.exp(-lost * deep)),
      3 * i,
    );
  }
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
}

import {
  type CopyLimits,
  convertThickness,
  type PatternKind,
  type PatternLimits,
  type Side,
} from './editor';
import type { CurveType, MaterialId, ShapeType } from './engine';
import type { GridRules } from './grid-steps';
import type { Room } from './render/layout';
import type { ShapeSizes } from './tools';

// Values that stand in for design decisions v has not made yet.

/**
 * PLACEHOLDER: out-of-plane width in metres that the simulation and the cost count with. It is about
 * what the two sides of the bridge are thick together, and not the width of the road. The wider it
 * is, the less a vehicle matters beside the weight of the bridge, and the harder it is to fail.
 */
export const STRUCTURE_WIDTH = 1;

/**
 * PLACEHOLDER: how far the front of the bridge and the sides of the roadway are drawn from the
 * middle, and how deep the layer of members is, in metres. Only for looks (#15). The truck is 2.7 m wide.
 */
export const DRAWN_ROOM: Room = { front: 2.9, inner: 1.9, thickness: 0.8 };

/**
 * PLACEHOLDER: the grid that points snap to, in metres (#25). Each step fits in the one before, so that
 * what is on a coarse grid stays on a finer one. The finest is that of the thickness of members, so that
 * edges can meet. Few screens are so wide that a whole bridge starts below 1 m. Fine lines lie over
 * members, because those fill most of the view by then.
 */
export const GRID: GridRules = {
  levels: [
    { from: 0, step: 1, major: 5, over: false },
    { from: 60, step: 0.5, major: 1, over: true },
    { from: 120, step: 0.25, major: 1, over: true },
    { from: 240, step: 0.05, major: 0.25, over: true },
  ],
  roomToSee: 8,
};

/**
 * PLACEHOLDER: shapes, and what is moved with a button, go in steps of at most this many metres, also
 * where the grid is coarser. Shapes have to fit in the middle of sloped members (#120, #185).
 */
export const FINE_STEP = 0.25;

/** Heights of members, in metres. */
export interface Heights {
  /** Of a new member. The player picks a profile afterwards. */
  readonly usual: number;
  /** How much one press changes it. */
  readonly step: number;
  readonly lowest: number;
}

/**
 * PLACEHOLDER: the heights that suit a material (#32). A beam of the usual height carries a van over
 * the first gap, if it is not of concrete, but no truck over a later one. The steps are fine enough to
 * find out how little is enough.
 */
const HEIGHTS: Record<MaterialId, Heights> = {
  concrete: { usual: 0.8, step: 0.1, lowest: 0.2 },
  timber: { usual: 0.5, step: 0.1, lowest: 0.2 },
  steel: { usual: 0.3, step: 0.05, lowest: 0.1 },
  cable: { usual: 0.2, step: 0.05, lowest: 0.05 },
  // Only the ground is made of it, so nobody picks these.
  soil: { usual: 1, step: 0.25, lowest: 0.25 },
  silt: { usual: 1, step: 0.25, lowest: 0.25 },
  rock: { usual: 1, step: 0.25, lowest: 0.25 },
};

export const heightsOf = (material: MaterialId): Heights => HEIGHTS[material];

/** PLACEHOLDER: how far a drag from a button goes for each step of thickness, in CSS pixels (#32). */
export const PIXELS_PER_STEP = 12;

/** PLACEHOLDER: how far the buttons that move a member or a point do so, as a share of the drag (#25). */
export const FINENESS = 0.25;

/**
 * PLACEHOLDER: in metres, the diameter of a circle and the length of another shape that one press
 * places, the steps of their width and the least (#120, #185). The dot that
 * changes the width is `handle` past the side.
 */
export const SHAPES: ShapeSizes = {
  circle: 0.5,
  length: 2,
  sizeStep: 0.1,
  least: 0.1,
  handle: 2,
};

/** PLACEHOLDER: the slender part of a tapered or arched profile, as a share of the deep part. */
export const SLENDER_SHARE = 0.5;

/** PLACEHOLDER: the curve selected at the start. The scenario chooses the material. */
export const FIRST_CURVE: CurveType = 'straight';

/** PLACEHOLDER: where the thickness of a new member lies at the start (#170). */
export const FIRST_SIDE: Side = 'middle';

/** PLACEHOLDER: the shape picked at the start. */
export const FIRST_SHAPE: ShapeType = 'circle';

/** PLACEHOLDER: the pattern picked at the start (#164). */
export const FIRST_PATTERN: PatternKind = 'zigzag';

/** PLACEHOLDER: the members of a pattern are about this share as thick as a single one (#164). */
const PATTERN_SHARE = 0.5;

/** On the steps of the material, so that changing it there and back keeps the thickness. */
export const patternHeightOf = (material: MaterialId): number => {
  const thickness = heightsOf(material);
  return convertThickness(thickness.usual * PATTERN_SHARE, thickness, thickness);
};

/**
 * PLACEHOLDER: a truss of 20 steps with crossed posts has 63 members. Its test takes about twice as
 * long to compute as it plays, on a fast computer (#164). So copies are at most about as many.
 */
export const PATTERN_LIMITS: PatternLimits & CopyLimits = {
  narrowest: 2,
  mostSteps: 20,
  mostTimes: 20,
  mostMembers: 60,
};

/** PLACEHOLDER: the largest movement is drawn about this large, as a share of the structure's size. */
export const SHOWN_MOVEMENT = 0.05;

/** PLACEHOLDER: test loads can make it look this much larger before the whole view is scaled down. */
export const LARGEST_SHOWN_MOVEMENT = 0.25;

/** PLACEHOLDER: how long the bridge takes to bend when the player switches movement on, in seconds. */
export const MOVEMENT_SECONDS = 0.5;

/** PLACEHOLDER: how far above and below the road the view reaches before anything is built, in metres. */
export const SPACE_AROUND_ROAD = 5;

/** PLACEHOLDER: the test loads to choose from, and the first, in kilograms (#75). */
export const LOAD_MASSES = [1, 2, 5, 10, 20, 50, 100, 200].map((tonnes) => 1000 * tonnes);
export const FIRST_LOAD = 10_000;

/** PLACEHOLDER: how fast a test can run, as a share of real time. The first is chosen at the start. */
export const TEST_SPEEDS = [1, 0.5, 0.25, 0.1] as const;

/** PLACEHOLDER: memory for the saved frames of a test, in bytes, until phones are measured (#8). */
export const TEST_MEMORY = 48 * 1024 * 1024;

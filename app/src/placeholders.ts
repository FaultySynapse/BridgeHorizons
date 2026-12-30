import type { CurveType } from './engine';
import type { Room } from './render/layout';
import type { CircleSizes } from './tools';

// Values that stand in for design decisions v has not made yet.

/** PLACEHOLDER: out-of-plane width in metres that the simulation and the cost count with. */
export const STRUCTURE_WIDTH = 4;

/**
 * PLACEHOLDER: how far the front of the bridge and the sides of the roadway are drawn from the
 * middle, and how thick a layer is, in metres. Only for looks (#15). The truck is 2.7 m wide.
 */
export const DRAWN_ROOM: Room = { front: 2.9, inner: 1.9, thickness: 0.42 };

/** PLACEHOLDER: points snap to a grid of this many metres (#25). */
export const GRID_STEP = 1;

/** PLACEHOLDER: height in metres given to every new point. The player picks a profile afterwards. */
export const DEFAULT_HEIGHT = 1;

/** PLACEHOLDER: how much one press changes a height, and the lowest height, in metres (#32). */
export const HEIGHT_STEP = 0.25;
export const LOWEST_HEIGHT = 0.25;

/**
 * PLACEHOLDER: the diameter of a new circle, its steps and the least (#120). Centres snap to a
 * finer grid than points, to fit in the middle of sloped members.
 */
export const CIRCLE: CircleSizes = { size: 0.5, sizeStep: 0.1, least: 0.1, gridStep: 0.25 };

/** PLACEHOLDER: how far past an end of a member the dot to extend it is, in metres (#93). The one
 * that changes the size of a circle is as far from its side. */
export const EXTENSION = 2;

/** PLACEHOLDER: the slender part of a tapered or arched profile, as a share of the deep part. */
export const SLENDER_SHARE = 0.5;

/** PLACEHOLDER: the curve selected at the start. The scenario chooses the material. */
export const FIRST_CURVE: CurveType = 'straight';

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

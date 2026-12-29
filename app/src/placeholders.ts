import type { MaterialId } from './engine';

// Values that stand in for design decisions v has not made yet.

/** PLACEHOLDER: out-of-plane width in metres, until v decides whether players control it (#15). */
export const STRUCTURE_WIDTH = 4;

/** PLACEHOLDER: points snap to a grid of this many metres (#25). */
export const GRID_STEP = 1;

/** PLACEHOLDER: height in metres given to every new point, until height profiles exist (#2). */
export const DEFAULT_HEIGHT = 1;

/** PLACEHOLDER: the material selected at the start. Scenarios may choose it later. */
export const FIRST_MATERIAL: MaterialId = 'concrete';

/** PLACEHOLDER: the largest movement is drawn about this large, as a share of the structure's size. */
export const SHOWN_MOVEMENT = 0.05;

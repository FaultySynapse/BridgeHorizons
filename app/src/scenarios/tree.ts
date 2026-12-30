import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { MIDDLE_PIER } from './middle-pier';
import type { Scenario } from './scenario';
import { STEP_UP } from './step-up';

/** A scenario's place in the tree, and what it takes to get there. */
export interface Stage {
  readonly scenario: Scenario;
  /** The id of the one to pass first, or null at the start of the tree. */
  readonly after: string | null;
  /** The achievement points that the player needs as well. */
  readonly points: number;
}

/**
 * Every scenario, each after the one that leads to it. The first is where the game starts.
 *
 * PLACEHOLDER: the main line goes over a checkpoint at the middle pier, and the step up is a side
 * branch. The order and the points are only for trying it out (#132).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: FIRST_CROSSING, after: null, points: 0 },
  { scenario: HEAVY_LOAD, after: FIRST_CROSSING.id, points: 0 },
  { scenario: MIDDLE_PIER, after: HEAVY_LOAD.id, points: 4 },
  { scenario: STEP_UP, after: FIRST_CROSSING.id, points: 2 },
];

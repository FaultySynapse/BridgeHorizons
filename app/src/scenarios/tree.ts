import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { LONG_GAP } from './long-gap';
import { MIDDLE_PIER } from './middle-pier';
import type { Scenario } from './scenario';
import { SOFT_BANKS } from './soft-banks';
import { STEP_UP } from './step-up';

/** A scenario's place in the tree, and what it takes to get there. */
export interface Stage {
  readonly scenario: Scenario;
  /** The id of the one to pass first, or null at the start of the tree. */
  readonly after: string | null;
  /** The achievement points that it costs to open. */
  readonly price: number;
}

/**
 * Every scenario, each after the one that leads to it. The first is where the game starts.
 *
 * PLACEHOLDER: the main line goes over a checkpoint at the middle pier to the long gap, and the step
 * up is a side branch, which goes on to the soft banks. The order and the prices are only for trying
 * it out (#132).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: FIRST_CROSSING, after: null, price: 0 },
  { scenario: HEAVY_LOAD, after: FIRST_CROSSING.id, price: 0 },
  { scenario: MIDDLE_PIER, after: HEAVY_LOAD.id, price: 4 },
  { scenario: LONG_GAP, after: MIDDLE_PIER.id, price: 0 },
  { scenario: STEP_UP, after: FIRST_CROSSING.id, price: 2 },
  { scenario: SOFT_BANKS, after: STEP_UP.id, price: 0 },
];

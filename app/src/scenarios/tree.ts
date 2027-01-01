import { DEEP_STRAIT } from './deep-strait';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { MIDDLE_PIER } from './middle-pier';
import { MUD_FLATS } from './mud-flats';
import { ROCKY_GORGE } from './rocky-gorge';
import { ROLLING_VALLEY } from './rolling-valley';
import type { Scenario } from './scenario';
import { SHIPPING_LANES } from './shipping-lanes';
import { SOFT_BANKS } from './soft-banks';
import { STEP_UP } from './step-up';
import { TUTORIAL } from './tutorial';

/** A scenario's place in the tree, and what it takes to get there. */
export interface Stage {
  readonly scenario: Scenario;
  /** The id of the one to pass first, or null where a branch starts. */
  readonly after: string | null;
  /** The achievement points that it costs to open. */
  readonly price: number;
}

/**
 * Every scenario, each after the one that leads to it. The lessons come first, and the game starts with the
 * first of them. They are open from the start, and nothing waits for them, so they can all be skipped.
 *
 * PLACEHOLDER: from the town one way goes along the waterways, and the other up into the highlands. The
 * order and the prices are only for trying it out (#132).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: TUTORIAL[0], after: null, price: 0 },
  ...TUTORIAL.slice(1).map((scenario) => ({ scenario, after: null, price: 0 })),
  // The town.
  { scenario: FIRST_CROSSING, after: null, price: 0 },
  { scenario: HEAVY_LOAD, after: FIRST_CROSSING.id, price: 0 },
  // The waterways.
  { scenario: MIDDLE_PIER, after: HEAVY_LOAD.id, price: 3 },
  { scenario: MUD_FLATS, after: MIDDLE_PIER.id, price: 0 },
  { scenario: SHIPPING_LANES, after: MUD_FLATS.id, price: 0 },
  { scenario: DEEP_STRAIT, after: MIDDLE_PIER.id, price: 0 },
  // The highlands.
  { scenario: STEP_UP, after: HEAVY_LOAD.id, price: 2 },
  { scenario: ROLLING_VALLEY, after: STEP_UP.id, price: 0 },
  { scenario: ROCKY_GORGE, after: ROLLING_VALLEY.id, price: 0 },
  // Back in the town, last because the way through the town goes straight on from here.
  { scenario: SOFT_BANKS, after: HEAVY_LOAD.id, price: 0 },
];

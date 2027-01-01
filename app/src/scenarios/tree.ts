import type { Skill } from '../skill';
import { DEEP_STRAIT } from './deep-strait';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { LONG_GAP } from './long-gap';
import { MIDDLE_PIER } from './middle-pier';
import { MUD_FLATS } from './mud-flats';
import { PLANK } from './plank';
import { PROP_IT_UP } from './prop-it-up';
import { ROCKY_GORGE } from './rocky-gorge';
import { ROLLING_VALLEY } from './rolling-valley';
import type { Scenario } from './scenario';
import { SHIPPING_LANES } from './shipping-lanes';
import { SOFT_BANKS } from './soft-banks';
import { STEP_UP } from './step-up';

/** A scenario's place in the tree, and what it takes to get there. */
export interface Stage {
  readonly scenario: Scenario;
  /** The id of the one to pass first, or null at the start of the tree. */
  readonly after: string | null;
  /** The achievement points that it costs to open. */
  readonly price: number;
  /** What a challenge brings: on offer in it, and everywhere once it is passed. */
  readonly brings?: readonly Skill[];
}

/**
 * Every scenario, each after the one that leads to it. The first is where the game starts.
 *
 * Each teaches one idea and brings little that is new: first two lessons, then challenges.
 *
 * PLACEHOLDER: after the heavy load one branch goes over a checkpoint at the middle pier to the long gap.
 * The other goes up the step to the soft banks, and from there to longer gaps over varied ground. The
 * order, the prices and what each level brings are only for trying it out (#132, #264).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: PLANK, after: null, price: 0 },
  { scenario: PROP_IT_UP, after: PLANK.id, price: 0 },
  { scenario: FIRST_CROSSING, after: PROP_IT_UP.id, price: 0, brings: ['layers', 'load'] },
  { scenario: HEAVY_LOAD, after: FIRST_CROSSING.id, price: 0, brings: ['concrete', 'road'] },
  {
    scenario: MIDDLE_PIER,
    after: HEAVY_LOAD.id,
    price: 3,
    brings: ['steel', 'profile', 'side'],
  },
  { scenario: LONG_GAP, after: MIDDLE_PIER.id, price: 0, brings: ['cable', 'trim'] },
  { scenario: STEP_UP, after: HEAVY_LOAD.id, price: 2, brings: ['joint', 'shape'] },
  { scenario: SOFT_BANKS, after: STEP_UP.id, price: 0 },
  { scenario: ROLLING_VALLEY, after: SOFT_BANKS.id, price: 0, brings: ['select'] },
  { scenario: MUD_FLATS, after: ROLLING_VALLEY.id, price: 0, brings: ['pattern'] },
  { scenario: ROCKY_GORGE, after: ROLLING_VALLEY.id, price: 0 },
  { scenario: SHIPPING_LANES, after: ROCKY_GORGE.id, price: 0 },
  { scenario: DEEP_STRAIT, after: SHIPPING_LANES.id, price: 0 },
];

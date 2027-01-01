import type { Skill } from '../skill';
import { DEEP_STRAIT } from './deep-strait';
import { FIRST_CROSSING } from './first-crossing';
import { HANG_IT } from './hang-it';
import { HEAVY_LOAD } from './heavy-load';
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
import { WHICH_ROAD } from './which-road';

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
 * Each teaches one idea and brings little that is new.
 *
 * PLACEHOLDER: after choosing the road one branch goes over a checkpoint at the middle pier to the deep strait.
 * The other goes up the step to the soft banks, and from there to longer gaps over varied ground. The
 * order, the prices and what each level brings are only for trying it out (#132, #264).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: PLANK, after: null, price: 0 },
  {
    scenario: FIRST_CROSSING,
    after: PLANK.id,
    price: 0,
    brings: ['layers', 'load', 'profile'],
  },
  { scenario: PROP_IT_UP, after: FIRST_CROSSING.id, price: 0 },
  { scenario: HEAVY_LOAD, after: PROP_IT_UP.id, price: 0, brings: ['concrete'] },
  { scenario: WHICH_ROAD, after: HEAVY_LOAD.id, price: 0 },
  {
    scenario: MIDDLE_PIER,
    after: WHICH_ROAD.id,
    price: 3,
    brings: ['steel', 'side'],
  },
  { scenario: HANG_IT, after: MIDDLE_PIER.id, price: 0 },
  { scenario: DEEP_STRAIT, after: HANG_IT.id, price: 0, brings: ['trim'] },
  { scenario: STEP_UP, after: WHICH_ROAD.id, price: 2, brings: ['joint', 'shape'] },
  { scenario: SOFT_BANKS, after: STEP_UP.id, price: 0 },
  { scenario: ROLLING_VALLEY, after: SOFT_BANKS.id, price: 0, brings: ['select'] },
  { scenario: MUD_FLATS, after: ROLLING_VALLEY.id, price: 0, brings: ['pattern'] },
  { scenario: SHIPPING_LANES, after: MUD_FLATS.id, price: 0 },
  { scenario: ROCKY_GORGE, after: ROLLING_VALLEY.id, price: 0 },
];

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
import { STIFFER_PLANK } from './stiffer-plank';

/** A scenario's place in the tree, and what it takes to get there. */
export interface Stage {
  readonly scenario: Scenario;
  /** The id of the one to pass first, or null at the start of the tree. */
  readonly after: string | null;
  /** The achievement points that it costs to open. */
  readonly price: number;
  /** What passing it brings, besides what a lesson offers. */
  readonly brings?: readonly Skill[];
}

/**
 * PLACEHOLDER: everything that has no lesson yet comes with the last of the lessons that are there (#132).
 */
const WITHOUT_LESSON: readonly Skill[] = [
  'joint',
  'shape',
  'pattern',
  'trim',
  'select',
  'load',
  'profile',
  'side',
  'road',
  'layers',
  'concrete',
  'steel',
  'cable',
];

/**
 * Every scenario, each after the one that leads to it. The first is where the game starts.
 *
 * It starts with two lessons, and has another after the first challenge.
 *
 * PLACEHOLDER: the main line goes over a checkpoint at the middle pier to the long gap, and the step
 * up is a side branch, which goes on to the soft banks, and from there to longer gaps over varied ground.
 * The order and the prices are only for trying it out (#132).
 */
export const TREE: readonly [Stage, ...Stage[]] = [
  { scenario: PLANK, after: null, price: 0 },
  { scenario: STIFFER_PLANK, after: PLANK.id, price: 0 },
  { scenario: FIRST_CROSSING, after: STIFFER_PLANK.id, price: 0 },
  { scenario: PROP_IT_UP, after: FIRST_CROSSING.id, price: 0, brings: WITHOUT_LESSON },
  { scenario: HEAVY_LOAD, after: PROP_IT_UP.id, price: 0 },
  { scenario: MIDDLE_PIER, after: HEAVY_LOAD.id, price: 4 },
  { scenario: LONG_GAP, after: MIDDLE_PIER.id, price: 0 },
  { scenario: STEP_UP, after: PROP_IT_UP.id, price: 2 },
  { scenario: SOFT_BANKS, after: STEP_UP.id, price: 0 },
  { scenario: ROLLING_VALLEY, after: SOFT_BANKS.id, price: 0 },
  { scenario: MUD_FLATS, after: ROLLING_VALLEY.id, price: 0 },
  { scenario: ROCKY_GORGE, after: ROLLING_VALLEY.id, price: 0 },
  { scenario: SHIPPING_LANES, after: ROCKY_GORGE.id, price: 0 },
  { scenario: DEEP_STRAIT, after: SHIPPING_LANES.id, price: 0 },
];

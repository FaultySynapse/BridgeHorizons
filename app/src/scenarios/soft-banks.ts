import { keepClear, type Scenario, soil } from './scenario';
import { VAN } from './vehicles';

/**
 * The first crossing again, but between banks of clay that slide under too much weight, and without
 * concrete. A thin beam that lies on them slides off, and one that holds is over the budget. One that bends
 * down into the ground at its ends holds for half of that.
 *
 * PLACEHOLDER: only its budget and cost targets are tuned (#264, #267).
 */
export const SOFT_BANKS: Scenario = {
  id: 'soft-banks',
  name: 'Soft banks',
  site: {
    anchors: [soil(-20, -10, 'start'), soil(10, 20, 'end')],
    supply: { materials: { steel: 0.5 } },
  },
  backdrop: 'airport',
  materials: ['timber', 'steel', 'cable'],
  task: {
    vehicle: VAN,
    route: { from: { x: -20, y: 0 }, to: { x: 20, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 1750 },
      keepClear('planes', { left: -30, right: 30, bottom: 6, top: 40 }),
    ],
  },
  vehicleLook: 'car',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 1300 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    steel: { type: 'madeOnlyOf', materials: ['steel'] },
    shoestring: { type: 'costsAtMost', cost: 1100 },
  },
};

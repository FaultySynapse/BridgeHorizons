import { keepClear, type Scenario, soil } from './scenario';
import { CAR } from './vehicles';

/**
 * PLACEHOLDER: the first crossing again, but between banks of clay that slide under too much weight,
 * and without concrete. Only for trying out soil. Only its budget and cost targets are tuned (#267).
 */
export const SOFT_BANKS: Scenario = {
  id: 'soft-banks',
  name: 'Soft banks',
  site: { anchors: [soil(-20, -10, 'start'), soil(10, 20, 'end')] },
  backdrop: 'airport',
  materials: ['timber', 'steel', 'cable'],
  task: {
    vehicle: CAR,
    route: { from: { x: -20, y: 0 }, to: { x: 20, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 3000 },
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

import { keepClear, type Scenario, soil } from './scenario';
import { CAR } from './vehicles';

/**
 * PLACEHOLDER: the first crossing again, but between banks of clay that slide under too much weight.
 * Only for trying out soil. None of its numbers are tuned (#132).
 */
export const SOFT_BANKS: Scenario = {
  id: 'soft-banks',
  name: 'Soft banks',
  site: { anchors: [soil(-20, -10, 'start'), soil(10, 20, 'end')] },
  backdrop: 'airport',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: CAR,
    route: { from: { x: -20, y: 0 }, to: { x: 20, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 5000 },
      keepClear('planes', { left: -30, right: 30, bottom: 6, top: 40 }),
    ],
  },
  vehicleLook: 'car',
  // Concrete arches push outwards, which soil hardly holds, so none of these ask for one.
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 3000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    steel: { type: 'madeOnlyOf', materials: ['steel'] },
  },
};

import { block, keepClear, type Scenario } from './scenario';
import { HEAVY_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 30 m, and a truck 40 times as heavy as the car. Only its budget and cost targets are
 * tuned (#267).
 */
export const HEAVY_LOAD: Scenario = {
  id: 'heavy-load',
  name: 'Heavy load',
  site: { anchors: [block(-19, -15), block(15, 19)] },
  backdrop: 'cityRoad',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: HEAVY_TRUCK,
    route: { from: { x: -19, y: 0 }, to: { x: 19, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 6000 },
      keepClear('traffic', { left: -12, right: 12, bottom: -6.5, top: -1.6 }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 5000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    concrete: { type: 'madeOnlyOf', materials: ['concrete'] },
    shoestring: { type: 'costsAtMost', cost: 4200 },
  },
};

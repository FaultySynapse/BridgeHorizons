import { block, keepClear, type Scenario } from './scenario';
import { HEAVY_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 50 m with nothing to stand on, which takes more than a beam. Cable is
 * cheap, and there is no glue. None of its numbers are tuned (#132).
 */
export const LONG_GAP: Scenario = {
  id: 'long-gap',
  name: 'Long gap',
  site: {
    anchors: [block(-29, -25), block(25, 29)],
    supply: { materials: { cable: 0.5 }, withoutJoints: ['glued'] },
  },
  backdrop: 'shippingChannel',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: HEAVY_TRUCK,
    route: { from: { x: -29, y: 0 }, to: { x: 29, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 15_000 },
      keepClear('ships', { left: -14, right: 14, bottom: -12, top: -1 }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 12_000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    concrete: { type: 'madeOnlyOf', materials: ['concrete'] },
    shoestring: { type: 'costsAtMost', cost: 9200 },
  },
};

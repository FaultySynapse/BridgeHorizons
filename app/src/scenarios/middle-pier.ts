import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 36 m with a block to stand on halfway, 3 m below the road. None of its
 * numbers are tuned (#132).
 */
export const MIDDLE_PIER: Scenario = {
  id: 'middle-pier',
  name: 'Middle pier',
  site: { anchors: [block(-22, -18), block(-1, 1, -3), block(18, 22)] },
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: TRUCK,
    route: { from: { x: -22, y: 0 }, to: { x: 22, y: 0 } },
    goal: [{ type: 'vehiclesCross', within: 60 }],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 14_000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 10_500 },
  },
};

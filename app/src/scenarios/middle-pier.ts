import { block, keepClear, type Scenario } from './scenario';
import { HEAVY_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 60 m with a block to stand on halfway, 3 m below the road, where steel is
 * cheap. One arch from bank to bank is over the budget. Only its budget and cost targets are tuned (#267).
 */
export const MIDDLE_PIER: Scenario = {
  id: 'middle-pier',
  name: 'Middle pier',
  site: {
    anchors: [block(-34, -30), block(-3, 3, -3), block(30, 34)],
    supply: { materials: { steel: 0.5 } },
  },
  backdrop: 'shippingChannel',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: HEAVY_TRUCK,
    route: { from: { x: -34, y: 0 }, to: { x: 34, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 9900 },
      keepClear('boats', { left: 9, right: 23, bottom: -8, top: -2 }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 8900 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 7800 },
  },
};

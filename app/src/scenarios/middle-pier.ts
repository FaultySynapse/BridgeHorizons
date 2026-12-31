import { block, keepClear, type Scenario } from './scenario';
import { HEAVY_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 50 m with a block to stand on halfway, 3 m below the road, where steel is
 * cheap. None of its numbers are tuned (#132).
 */
export const MIDDLE_PIER: Scenario = {
  id: 'middle-pier',
  name: 'Middle pier',
  site: {
    anchors: [block(-29, -25), block(-1, 1, -3), block(25, 29)],
    supply: { materials: { steel: 0.5 } },
  },
  backdrop: 'cityRiver',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: HEAVY_TRUCK,
    route: { from: { x: -29, y: 0 }, to: { x: 29, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 10_500 },
      keepClear('boats', { left: 7, right: 19, bottom: -8, top: -2 }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 9000 },
    // None for a margin: no design that we tried has one within the budget.
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 7000 },
  },
};

import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * PLACEHOLDER: a gap of 24 m with the far bank 2 m higher, no steel or cable, and dear
 * bolts. Only its budget and cost targets are tuned (#267).
 */
export const STEP_UP: Scenario = {
  id: 'step-up',
  name: 'Step up',
  site: {
    anchors: [block(-16, -12), block(12, 16, 2)],
    supply: { joints: { bolted: 3 } },
  },
  backdrop: 'canyon',
  materials: ['concrete', 'timber'],
  task: {
    vehicle: TRUCK,
    route: { from: { x: -16, y: 0 }, to: { x: 16, y: 2 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 3500 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 2700 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 2200 },
  },
};

import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * PLACEHOLDER: the far bank is 2 m higher, and there is no steel. None of its numbers are tuned
 * (#132).
 */
export const STEP_UP: Scenario = {
  id: 'step-up',
  name: 'Step up',
  site: { anchors: [block(-14, -10), block(10, 14, 2)] },
  materials: ['concrete', 'timber'],
  task: {
    vehicle: TRUCK,
    route: { from: { x: -14, y: 0 }, to: { x: 14, y: 2 } },
    goal: [{ type: 'vehiclesCross', within: 60 }],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 8000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 5600 },
  },
};

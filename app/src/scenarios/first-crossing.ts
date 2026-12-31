import { block, type Scenario } from './scenario';
import { CAR } from './vehicles';

/** PLACEHOLDER: a car over a 20 m gap between level banks. Only its cost targets are tuned (#267). */
export const FIRST_CROSSING: Scenario = {
  id: 'first-crossing',
  name: 'First crossing',
  site: { anchors: [block(-14, -10), block(10, 14)] },
  backdrop: 'forestRiver',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: CAR,
    // With 4 m of ground on each side.
    route: { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 9000 },
    ],
  },
  vehicleLook: 'car',
  // Each can be earned, but not all at once.
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 1000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 500 },
  },
};

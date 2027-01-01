import { block, type Scenario } from './scenario';
import { VAN } from './vehicles';

/**
 * A van over a 20 m gap between level banks. A plain beam that holds is over the budget. Stress is highest
 * where it leaves the banks, so one that is thick there and thin in the middle holds for less. The other
 * way around it breaks. It comes before bending, because a thin beam that rises in the middle does too.
 *
 * PLACEHOLDER: only its budget and cost targets are tuned (#264, #267).
 */
export const FIRST_CROSSING: Scenario = {
  id: 'first-crossing',
  name: 'First crossing',
  site: { anchors: [block(-14, -10), block(10, 14)] },
  backdrop: 'forestRiver',
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: VAN,
    // With 4 m of ground on each side.
    route: { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 1300 },
    ],
  },
  vehicleLook: 'car',
  // Each can be earned, but not all at once.
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 950 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 800 },
  },
};

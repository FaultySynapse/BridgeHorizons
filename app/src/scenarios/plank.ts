import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * The first lesson: a member goes from bank to bank, and a thicker one is stronger. As thick as it comes,
 * it breaks.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const PLANK: Scenario = {
  id: 'plank',
  name: 'Plank',
  site: { anchors: [block(-15, -11), block(11, 15)] },
  backdrop: 'forestRiver',
  materials: ['timber'],
  lesson: { offers: ['build', 'height', 'remove', 'timber'] },
  task: {
    vehicle: TRUCK,
    route: { from: { x: -15, y: 0 }, to: { x: 15, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 6000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {},
};

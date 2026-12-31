import { block, type Scenario } from './scenario';
import { CAR } from './vehicles';

/**
 * The first lesson: a member goes from bank to bank. Any that does is strong enough.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const PLANK: Scenario = {
  id: 'plank',
  name: 'Plank',
  site: { anchors: [block(-7, -3), block(3, 7)] },
  backdrop: 'forestRiver',
  materials: ['timber'],
  lesson: { offers: ['build', 'remove', 'timber'] },
  task: {
    vehicle: CAR,
    route: { from: { x: -7, y: 0 }, to: { x: 7, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 40 },
      { type: 'costsAtMost', cost: 3000 },
    ],
  },
  vehicleLook: 'car',
  achievements: {},
};

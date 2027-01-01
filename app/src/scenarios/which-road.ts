import { member } from './members';
import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * A lesson: the game takes the thin tie for the road, which breaks. The arch above it holds once the player
 * makes it the road. Nothing else is on offer, and the tie is in hand at the start.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const WHICH_ROAD: Scenario = {
  id: 'which-road',
  name: 'Which road',
  site: { anchors: [block(-16, -12), block(12, 16)] },
  backdrop: 'forestRiver',
  materials: ['timber'],
  lesson: {
    offers: ['road'],
    start: [
      member('timber', 'straight', [-13, 0, 0.2], [13, 0, 0.2]),
      member('timber', 'smooth', [-13, -1, 0.5], [0, 2, 0.5], [13, -1, 0.5]),
    ],
    selected: 0,
  },
  task: {
    vehicle: TRUCK,
    route: { from: { x: -16, y: 0 }, to: { x: 16, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 6000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {},
};

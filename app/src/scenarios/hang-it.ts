import { member } from './members';
import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * A lesson: the deck that is there breaks, and there is only cable, which cannot push from below. Hung from
 * the arch above it, the deck holds. One cable is not enough.
 * The arch is so thick that a cable on the grid does not end just short of it.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const HANG_IT: Scenario = {
  id: 'hang-it',
  name: 'Hang it',
  site: { anchors: [block(-16, -12), block(12, 16)] },
  backdrop: 'shippingChannel',
  materials: ['cable', 'timber', 'concrete'],
  lesson: {
    offers: ['build', 'remove', 'cable'],
    start: [
      { ...member('timber', 'straight', [-13, 0, 0.3], [13, 0, 0.3]), road: true },
      member('concrete', 'smooth', [-13, -1, 1.2], [0, 5, 1.2], [13, -1, 1.2]),
    ],
  },
  task: {
    vehicle: TRUCK,
    route: { from: { x: -16, y: 0 }, to: { x: 16, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 8000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {},
};

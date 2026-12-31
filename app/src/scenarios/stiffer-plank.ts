import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * A lesson: the plank that is there breaks, and only its height can change.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const STIFFER_PLANK: Scenario = {
  id: 'stiffer-plank',
  name: 'Stiffer plank',
  site: { anchors: [block(-12, -8), block(8, 12)] },
  backdrop: 'forestRiver',
  materials: ['timber'],
  lesson: {
    offers: ['height', 'timber'],
    start: [
      {
        material: 'timber',
        curve: 'straight',
        stations: [-9, 9].map((x) => ({ position: { x, y: 0 }, height: 0.3 })),
      },
    ],
    selected: 0,
  },
  task: {
    vehicle: TRUCK,
    route: { from: { x: -12, y: 0 }, to: { x: 12, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 4000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {},
};

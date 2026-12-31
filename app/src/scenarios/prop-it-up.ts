import { block, type Scenario } from './scenario';
import { TRUCK } from './vehicles';

/**
 * A lesson: the deck that is there breaks and cannot be made thicker. Another member below holds it up,
 * straight or bent. A beam laid right under it, with a finer touch than drawing has, does too.
 *
 * PLACEHOLDER: none of its numbers are tuned (#132).
 */
export const PROP_IT_UP: Scenario = {
  id: 'prop-it-up',
  name: 'Prop it up',
  site: { anchors: [block(-16, -12), block(12, 16)] },
  backdrop: 'canyon',
  materials: ['timber'],
  lesson: {
    offers: ['build', 'bend', 'remove', 'timber'],
    start: [
      {
        material: 'timber',
        curve: 'straight',
        stations: [-13, 13].map((x) => ({ position: { x, y: 0 }, height: 0.3 })),
      },
    ],
  },
  task: {
    vehicle: TRUCK,
    route: { from: { x: -16, y: 0 }, to: { x: 16, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 5500 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {},
};

import { block, type Scenario } from './scenario';
import { HEAVY_TRUCK } from './vehicles';

/** PLACEHOLDER: the first gap again, with a much heavier truck. None of its numbers are tuned (#132). */
export const HEAVY_LOAD: Scenario = {
  id: 'heavy-load',
  name: 'Heavy load',
  site: { anchors: [block(-14, -10), block(10, 14)] },
  materials: ['concrete', 'steel', 'timber', 'cable'],
  task: {
    vehicle: HEAVY_TRUCK,
    route: { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } },
    goal: [{ type: 'vehiclesCross', within: 60 }],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 10_000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    concrete: { type: 'madeOnlyOf', materials: ['concrete'] },
    shoestring: { type: 'costsAtMost', cost: 8000 },
  },
};

import { block, type Scenario } from './scenario';

/** PLACEHOLDER: a truck over a 20 m gap between level banks. None of its numbers are tuned (#132). */
export const FIRST_CROSSING: Scenario = {
  id: 'first-crossing',
  name: 'First crossing',
  site: { anchors: [block(-14, -10), block(10, 14)] },
  materials: ['concrete', 'steel', 'timber'],
  task: {
    // A loaded truck of 24 tonnes. It goes slowly enough to watch, and not to flip over where an arch
    // leaves the bank.
    vehicle: {
      axles: [
        { position: 0, mass: 6000 },
        { position: 3.8, mass: 9000 },
        { position: 5.1, mass: 9000 },
      ],
      centreHeight: 1.4,
      speed: 4,
    },
    // With 4 m of ground on each side.
    route: { from: { x: -14, y: 0 }, to: { x: 14, y: 0 } },
    goal: [{ type: 'vehiclesCross', within: 40 }],
  },
  // Each can be earned, but not all at once: a timber bridge costs at least $5,000.
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 7000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    boltless: { type: 'withoutJoints', joint: { type: 'bolted' } },
    shoestring: { type: 'costsAtMost', cost: 4500 },
  },
};

import type { Scenario } from './scenario';
import { terrain } from './terrain';
import { FAST_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: 90 m from rim to rim, 34 m deep, all of it rock that holds anything. Cable is
 * cheap, and there is no glue. None of its numbers are tuned (#132).
 */
export const ROCKY_GORGE: Scenario = {
  id: 'rocky-gorge',
  name: 'Rocky gorge',
  site: {
    supply: { materials: { cable: 0.5 }, withoutJoints: ['glued'] },
    anchors: terrain(
      [
        [-46, 0],
        [-45, -3],
        [-36, -8],
        [-30, -20],
        [-12, -34],
        [12, -34],
        [28, -22],
        [35, -10],
        [44, -3],
        [45, 0],
      ],
      {
        from: -50,
        foot: [
          [-46, -6],
          [-36, -13],
          [-30, -25],
          [-12, -39],
          [12, -39],
          [28, -27],
          [35, -15],
          [44, -7],
          [45, -6],
        ],
        beds: [
          { to: -46, material: 'rock' },
          { to: 45, material: 'rock' },
          { to: 49, material: 'rock' },
        ],
      },
    ),
  },
  backdrop: 'gorge',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: FAST_TRUCK,
    route: { from: { x: -50, y: 0 }, to: { x: 49, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 28000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 18000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    concrete: { type: 'madeOnlyOf', materials: ['concrete'] },
    shoestring: { type: 'costsAtMost', cost: 14000 },
  },
};

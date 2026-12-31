import type { Scenario } from './scenario';
import { terrain } from './terrain';
import { FAST_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: 60 m over a rolling valley, from bare rock to a bank of clay that needs care, with a
 * knoll of rock to stand on between them. None of its numbers are tuned (#132).
 */
export const ROLLING_VALLEY: Scenario = {
  id: 'rolling-valley',
  name: 'Rolling valley',
  site: {
    anchors: terrain(
      [
        [-40, 0],
        [-31, 0],
        [-24, -5],
        [-14, -8],
        [-6, -5],
        [2, -5],
        [9, -10],
        [14, -10],
        [27, -0.5],
        [30, 0],
      ],
      {
        from: -40,
        foot: [
          [-36, -6],
          [-14, -14],
          [14, -16],
          [30, -9],
        ],
        beds: [
          { to: -26, material: 'rock' },
          {
            to: -8,
            material: 'soil',
            rock: [
              [-26, -8.5],
              [-12, -11.5],
            ],
          },
          { to: 4, material: 'rock' },
          {
            to: 30,
            material: 'soil',
            rock: [
              [4, -12.5],
              [14, -13.5],
              [30, -7],
            ],
          },
          { to: 40, material: 'soil', rock: [[30, -7]] },
        ],
      },
    ),
  },
  backdrop: 'valley',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: FAST_TRUCK,
    route: { from: { x: -38, y: 0 }, to: { x: 40, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 12000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 9000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    shoestring: { type: 'costsAtMost', cost: 7400 },
  },
};

import { keepClear, type Scenario } from './scenario';
import { terrain } from './terrain';
import { FAST_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: 92 m over a strait that ships take up from shore to shore. Supports only stand on a ledge
 * at each side, so the 50 m between them hang from above. The banks are of clay, which gives way to the
 * push of an arch. None of its numbers are tuned (#279).
 */
export const DEEP_STRAIT: Scenario = {
  id: 'deep-strait',
  name: 'Deep strait',
  site: {
    anchors: terrain(
      [
        [-46, 0],
        [-42, -3],
        [-34, -11],
        [-30, -13],
        [-26, -15],
        [-18, -42],
        [18, -42],
        [26, -15],
        [30, -13],
        [34, -11],
        [42, -3],
        [46, 0],
      ],
      {
        from: -52,
        foot: [
          [-46, -9],
          [-34, -18],
          [-26, -21],
          [-18, -47],
          [18, -47],
          [26, -21],
          [34, -18],
          [46, -9],
        ],
        beds: [
          { to: -46, material: 'soil', rock: [[-46, -4]] },
          {
            to: -34,
            material: 'soil',
            rock: [
              [-46, -4],
              [-34, -14],
            ],
          },
          { to: 34, material: 'rock' },
          {
            to: 46,
            material: 'soil',
            rock: [
              [34, -14],
              [46, -4],
            ],
          },
          { to: 52, material: 'soil', rock: [[46, -4]] },
        ],
      },
    ),
  },
  backdrop: 'strait',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: FAST_TRUCK,
    route: { from: { x: -52, y: 0 }, to: { x: 52, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 25700 },
      // Down to the bed, because nothing may stand in the way of a ship below the water either.
      keepClear('ships', { left: -25, right: 25, bottom: -42, top: -2 }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 24000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    shoestring: { type: 'costsAtMost', cost: 21000 },
  },
};

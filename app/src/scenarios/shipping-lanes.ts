import { keepClear, type Scenario } from './scenario';
import { terrain } from './terrain';
import { FAST_TRUCK } from './vehicles';

/** Down to the bed, because nothing may stand in the way of a ship below the water either. */
const LANE = { bottom: -39, top: -2 };

/**
 * PLACEHOLDER: 88 m over water that is 29 m deep. Two shipping lanes leave a strip in the middle to
 * stand on, where supports are so tall that thin ones buckle. None of its numbers are tuned (#279).
 */
export const SHIPPING_LANES: Scenario = {
  id: 'shipping-lanes',
  name: 'Shipping lanes',
  site: {
    anchors: terrain(
      [
        [-44, 0],
        [-40, -3],
        [-34, -10],
        [-31, -12],
        [-18, -38],
        [18, -39],
        [31, -12],
        [34, -10],
        [40, -3],
        [44, 0],
      ],
      {
        from: -50,
        foot: [
          [-44, -8],
          [-31, -19],
          [-18, -43],
          [18, -44],
          [31, -19],
          [44, -8],
        ],
        beds: [
          { to: -44, material: 'soil', rock: [[-44, -4]] },
          {
            to: -35,
            material: 'soil',
            rock: [
              [-44, -4],
              [-35, -13],
            ],
          },
          { to: 35, material: 'rock' },
          {
            to: 44,
            material: 'soil',
            rock: [
              [35, -13],
              [44, -4],
            ],
          },
          { to: 50, material: 'soil', rock: [[44, -4]] },
        ],
      },
    ),
  },
  backdrop: 'sound',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: FAST_TRUCK,
    route: { from: { x: -50, y: 0 }, to: { x: 50, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 24000 },
      keepClear('ships', { left: -30, right: -5, ...LANE }),
      keepClear('ships', { left: 5, right: 30, ...LANE }),
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 19500 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    shoestring: { type: 'costsAtMost', cost: 16800 },
  },
};

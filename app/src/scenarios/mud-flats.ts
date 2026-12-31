import type { Scenario } from './scenario';
import { terrain } from './terrain';
import { FAST_TRUCK } from './vehicles';

/**
 * PLACEHOLDER: 70 m over shallow water and mud that slides from under narrow supports, with rock deep
 * below it. The far bank is clay. None of its numbers are tuned (#132).
 */
export const MUD_FLATS: Scenario = {
  id: 'mud-flats',
  name: 'Mud flats',
  site: {
    anchors: [
      ...terrain([[0, 0]], {
        from: -40,
        foot: [[0, -5]],
        beds: [{ to: -36, material: 'concrete' }],
      }),
      ...terrain(
        [
          [-36, -2],
          [-26, -5.5],
          [-20, -6],
          [18, -6],
          [26, -4],
          [35, 0],
        ],
        {
          from: -36,
          foot: [
            [-36, -11],
            [18, -14],
            [36, -10],
          ],
          beds: [
            {
              to: -26,
              material: 'soil',
              rock: [
                [-36, -8],
                [-26, -9],
              ],
            },
            {
              to: 22,
              material: 'silt',
              rock: [
                [-26, -9],
                [14, -13],
              ],
            },
            {
              to: 35,
              material: 'soil',
              rock: [
                [14, -13],
                [35, -7],
              ],
            },
            { to: 44, material: 'soil', rock: [[35, -7]] },
          ],
        },
      ),
    ],
  },
  backdrop: 'estuary',
  materials: ['timber', 'concrete', 'steel', 'cable'],
  task: {
    vehicle: FAST_TRUCK,
    route: { from: { x: -40, y: 0 }, to: { x: 44, y: 0 } },
    goal: [
      { type: 'vehiclesCross', within: 60 },
      { type: 'costsAtMost', cost: 16000 },
    ],
  },
  vehicleLook: 'truck',
  achievements: {
    thrifty: { type: 'costsAtMost', cost: 13000 },
    sturdy: { type: 'keepsClearOfFailure', margin: 0.1 },
    timber: { type: 'madeOnlyOf', materials: ['timber'] },
    shoestring: { type: 'costsAtMost', cost: 10300 },
  },
};

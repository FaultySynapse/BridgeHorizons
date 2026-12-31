import { random } from '../../textures';
import { City, row, skyline } from '../buildings';
import {
  type Course,
  cutBank,
  floorOf,
  footings,
  limitTo,
  plain,
  ramp,
  rimOf,
  sideOfGap,
} from '../ground';
import { containerShip, crane, stack } from '../harbour';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { lorry } from '../traffic';

const FAR = 420;
/** Opens into a harbour behind the bridge. */
const COURSE: Course = { widen: (d) => 34 * ramp(6, 120, d) + 0.05 * d };
const CRANES = [0xb8492f, 0x2f6a94, 0xb8492f];

/** A deep channel into a harbour with container ships. */
export const shippingChannel: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const next = random(137);
  const city = new City();
  const ships = new Batch();
  skyline(city, next, { x: place.gap.middle - 90, y: floor, z: -600, count: 28, tallest: 26 });
  return [
    ...banks.flatMap((bank) => {
      const { side, top: y } = bank;
      const rim = rimOf(bank, COURSE, place);
      const yard = new Batch();
      for (const [i, colour] of CRANES.entries()) {
        const z = -105 - 75 * i;
        const inward = side < 0 ? 1 : -1;
        crane(yard, { x: rim(z) + side * 14, y, z }, inward, colour);
      }
      // Blocks of containers, with lanes between them.
      for (const z of [-40, -57, -84, -101, -128, -145, -172]) {
        for (let block = 0; block < 5; block++) {
          const most = 1 + Math.floor(4 * next());
          for (let i = 0; i < 6; i++) {
            const x = rim(z) + side * (32 + 26 * block + 2.7 * i);
            stack(yard, [x, y, z], Math.max(1, most - Math.floor(2 * next())), next);
          }
        }
      }
      for (let i = 0; i < 4; i++) {
        const turn = (side * Math.PI) / 2;
        lorry(yard, { x: rim(-24) + side * (18 + 34 * i), y, z: -24, turn }, next);
      }
      // Bollards and a kerb along the quay.
      for (let z = -8; z > -90; z -= 7) yard.box([0.6, 0.7, 0.6], [rim(z) + side, y, z], 0x2d3234);
      row(city, next, {
        from: rim(-230) + side * 60,
        side,
        length: 230,
        y,
        z: -235,
        storeys: [3, 6],
        styles: ['ribbon'],
      });
      // Beside the quay where the channel is narrowest along the ship.
      const [bow, middle] = side < 0 ? [-105, -190] : [-215, -300];
      containerShip(ships, { x: rim(bow) - side * 17, y: floor, z: middle }, next);
      return [
        ...cutBank(bank, place, { land: 'slabs', cut: 'footing' }),
        ...plain(bank, COURSE, place, { land: 'slabs', far: FAR }),
        ...sideOfGap(bank, COURSE, place, { face: 'footing', far: FAR, steps: () => [[0.4, 1]] }),
        ...yard.meshes(surfaces('plain')),
        ...yard.shadows(y, surfaces('shadeOnStone'), limitTo(side, rim)),
      ];
    }),
    ...footings(place, 'footing'),
    ...floorOf(place, 'sea'),
    ...ships.meshes(surfaces('plain')),
    ...city.meshes(surfaces),
  ];
};

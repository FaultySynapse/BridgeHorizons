import { random } from '../../textures';
import { City, row, skyline } from '../buildings';
import { type Buried, bury } from '../buried/buried';
import { ANCHOR, CABLES, WATER_MAIN } from '../buried/finds';
import { CHEST, DUCK, SHIPWRECK } from '../buried/jokes';
import { type Course, cutBank, footings, limitTo, plain, ramp, rimOf, sideOfGap } from '../ground';
import { containerShip, crane, riverBoat, stack, trolley } from '../harbour';
import { afloat, birds, shuttle, sway } from '../motion';
import { section } from '../section';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { lorry } from '../traffic';
import { bedAtCut, type River, river } from '../water';

const WATER: River = {
  surface: 'sea',
  speed: 0.3,
  depth: 7,
  bed: 'silt',
  stones: 30,
  stone: 0x6d6a60,
};
const BURIED: Buried = {
  left: [[CABLES, ANCHOR], [SHIPWRECK]],
  right: [[WATER_MAIN], [DUCK, CHEST]],
};

const FAR = 420;
/** Opens into a harbour behind the bridge. */
const COURSE: Course = { widen: (d) => 34 * ramp(6, 120, d) + 0.05 * d };
const CRANES = [0xb8492f, 0x2f6a94, 0xb8492f];

/** A deep channel into a harbour with container ships. */
export const shippingChannel: Template = (place) => {
  const { banks, floor, gap, motion, surfaces } = place;
  const next = random(137);
  const city = new City();
  const ships = new Batch();
  skyline(city, next, { x: gap.middle - 90, y: floor, z: -600, count: 28, tallest: 26 });
  // Between the harbour and the sea. It turns around well before the bridge.
  const ferry = new Batch();
  riverBoat(ferry, { x: 0, y: 0, z: 0 });
  const flock = { x: gap.middle, y: floor + 30, z: -105, radius: 30, count: 6, span: 1.8 };
  return [
    ...banks.flatMap((bank) => {
      const { side, top: y } = bank;
      const rim = rimOf(bank, COURSE, place);
      const yard = new Batch();
      const trolleys = new Batch();
      for (const [i, colour] of CRANES.entries()) {
        const z = -105 - 75 * i;
        const inward = side < 0 ? 1 : -1;
        crane(yard, { x: rim(z) + side * 14, y, z }, inward, colour);
        trolley(trolleys, { x: rim(z) + side * 14, y, z }, inward);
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
        ...cutBank(bank, place, { land: 'slabs', cut: 'coast' }),
        ...plain(bank, COURSE, place, { land: 'slabs', far: FAR }),
        ...sideOfGap(bank, COURSE, place, { face: 'footing', far: FAR, steps: () => [[0.4, 1]] }),
        ...yard.meshes(surfaces('plain')),
        // From over the quay to over the ship and back.
        ...motion.add(trolleys.meshes(surfaces('plain')), (object, seconds) => {
          object.position.x = 11 * sway(seconds, 44, side / 8);
        }),
        ...yard.shadows(y, surfaces('shadeOnStone'), limitTo(side, rim)),
      ];
    }),
    ...footings(place, 'coast', WATER.depth),
    ...section(place, 'coast', bedAtCut(place, WATER)),
    ...bury(place, BURIED),
    ...river(place, COURSE, WATER),
    ...motion.add(ships.meshes(surfaces('plain')), afloat(0.12, 9)),
    ...motion.add(ferry.meshes(surfaces('plain')), (object, seconds) => {
      const { share, turn } = shuttle(seconds, 250, 4, 12);
      object.position.set(gap.middle + 13, floor, -115 - 250 * share);
      object.rotation.y = Math.PI + turn;
    }),
    ...birds(motion, surfaces, { ...flock, colour: 0xf2f2ee, round: 34, beat: 0.6 }),
    ...city.meshes(surfaces),
  ];
};

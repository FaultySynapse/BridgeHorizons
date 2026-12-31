import { Matrix4, type Mesh } from 'three';
import { random } from '../../textures';
import { City, row, skyline } from '../buildings';
import { type Buried, bury } from '../buried/buried';
import { BASEMENT, CABLES, WATER_MAIN } from '../buried/finds';
import { DUCK, METRO, MOLE, PHONE_BOX } from '../buried/jokes';
import {
  type Course,
  cutBank,
  FORWARD,
  floorOf,
  footings,
  painted,
  painting,
  plain,
  rimOf,
  shaded,
  sideOfGap,
} from '../ground';
import { loop } from '../motion';
import { type Planted, plant } from '../plants';
import { section } from '../section';
import { Batch } from '../shapes';
import { TRAFFIC_ENDS } from '../surfaces';
import type { Place, Template } from '../template';
import { car, lamp, lorry } from '../traffic';

const BURIED: Buried = {
  left: [
    [BASEMENT, MOLE],
    [CABLES, PHONE_BOX],
  ],
  right: [[WATER_MAIN], [CABLES, METRO], [DUCK]],
};

const FAR = 700;
const COURSE: Course = {};
/** In metres. */
const LANE = 3.6;
const MEDIAN = 1.6;
const PAINT = 0xe6e5df;

/** After this many metres of road, the same cars come again, and how often they do. */
const [ROUND, ROUNDS] = [330, 3];

/** What drives through under the bridge and past the camera. */
export const TRAFFIC = 'traffic';

/** Cars that drive along the road at the same speed, in metres a second. Towards the player it is more than 0. */
function stream({ floor, motion, surfaces }: Place, flow: Batch, speed: number): Mesh[] {
  const cars = new Batch();
  for (let round = 0; round < ROUNDS; round++) {
    cars.addAll(flow, new Matrix4().makeTranslation(0, 0, -round * ROUND));
  }
  const meshes = cars.meshes(surfaces('traffic'));
  const shadows = cars.shadows(floor, surfaces('trafficShade'));
  // After the floor and what is painted on it, and before the grid.
  for (const mesh of meshes) mesh.renderOrder = -0.3;
  for (const mesh of shadows) mesh.renderOrder = -0.4;
  const traffic = [...meshes, ...shadows];
  for (const mesh of traffic) mesh.name = TRAFFIC;
  return motion.add(traffic, (object, seconds) => {
    object.position.z = TRAFFIC_ENDS.near + ROUND * loop(speed * seconds, ROUND);
  });
}

/** A main road in a cutting, between the offices of a city. */
export const cityRoad: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const next = random(131);
  const far = new City();
  const cities = banks.map(() => new City());
  const street = new Batch();
  const marks = new Batch();
  const moving: Mesh[] = [];
  const trees: Planted[] = [];
  banks.forEach((bank, i) => {
    const city = cities[i] as City;
    const { side, inner, top: y } = bank;
    for (const [step, z] of [-32, -58, -88, -122, -160, -205].entries()) {
      row(city, next, {
        from: inner + side * 11,
        side,
        length: 150 - 0.5 * z,
        y,
        z,
        storeys: [3 + step, 6 + 2 * step],
        styles: ['ribbon', 'curtain', 'ribbon', 'sash'],
      });
    }
    street.box([0.35, 1, 300], [inner + side * 0.3, y, -154], 0xc4c1b8);
    for (let z = -14; z > -200; z -= 11) {
      trees.push({ x: inner + side * 4.5, y, z, height: 5 + 1.5 * next() });
    }
  });

  const { left, right, middle } = place.gap;
  const lanes = Math.max(1, Math.min(4, Math.floor(((right - left) / 2 - 2.5) / LANE)));
  const length = FORWARD + 500;
  const along = (FORWARD - 500) / 2;
  street.box([0.7, 0.9, length], [middle, floor, along], 0xb4b2aa);
  for (const side of [-1, 1] as const) {
    const edge = middle + side * (MEDIAN / 2 + lanes * LANE);
    for (const x of [middle + (side * MEDIAN) / 2, edge]) {
      painting(marks, x, floor, 500, PAINT);
    }
    for (let lane = 1; lane < lanes; lane++) {
      const x = middle + side * (MEDIAN / 2 + lane * LANE);
      for (let z = 240; z > -300; z -= 9) marks.box([0.14, 0.03, 3], [x, floor, z], PAINT);
    }
    // The slower ones, and all lorries, are on the outside.
    for (const isSlow of [true, false]) {
      const flow = new Batch();
      for (let lane = 0; lane < lanes; lane++) {
        if ((lane === lanes - 1) !== isSlow) continue;
        const x = middle + side * (MEDIAN / 2 + (lane + 0.5) * LANE);
        for (let z = -22 * next(); z > 8 - ROUND; z -= 20 + 34 * next()) {
          // Drives on the right.
          const at = { x, y: floor, z, turn: side > 0 ? 0 : Math.PI };
          if (isSlow && next() < 0.35) lorry(flow, at, next);
          else car(flow, at, next);
        }
      }
      moving.push(...stream(place, flow, -side * (isSlow ? 13 : 17)));
    }
    for (let z = -20; z > -260; z -= 30) lamp(street, middle, floor + 0.9, z, side);
  }
  // Another bridge, further along.
  const over = banks.length > 1 ? Math.min(...banks.map(({ top }) => top)) : floor + 6;
  street.box([right - left + 2, 1.3, 11], [middle, over - 1.3, -128], 0xa9a7a0);
  for (const z of [-133.3, -122.7]) {
    street.box([right - left + 2, 1, 0.3], [middle, over, z], 0xc4c1b8);
  }
  skyline(far, next, { x: middle - 20, y: floor, z: -560, count: 32, tallest: 32 });
  return [
    ...banks.flatMap((bank, i) => [
      ...cutBank(bank, place, { land: 'paving', cut: 'city' }),
      ...plain(bank, COURSE, place, { land: 'paving', far: FAR }),
      ...sideOfGap(bank, COURSE, place, { face: 'footing', far: FAR, steps: () => [[0.6, 1]] }),
      ...(cities[i]?.shadows(bank, rimOf(bank, COURSE, place), surfaces) ?? []),
    ]),
    ...footings(place, 'city'),
    ...section(place, 'city'),
    ...bury(place, BURIED),
    ...floorOf(place, 'tarmac'),
    ...[far, ...cities].flatMap((city) => city.meshes(surfaces)),
    ...painted(marks, place),
    ...shaded(street.meshes(surfaces('plain'))),
    ...moving,
    ...plant('oak', trees, surfaces, 'shadeOnStone'),
  ];
};

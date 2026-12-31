import { random } from '../../textures';
import { City, row, skyline } from '../buildings';
import {
  type Course,
  cutBank,
  floorOf,
  footings,
  plain,
  rimOf,
  shaded,
  sideOfGap,
} from '../ground';
import { type Planted, plant } from '../plants';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { car, lamp, lorry } from '../traffic';

const FAR = 700;
const COURSE: Course = {};
/** In metres. */
const LANE = 3.6;
const MEDIAN = 1.6;
const PAINT = 0xe6e5df;
/** How far the road is drawn in front of the bridge. Zoomed in, it goes past the view. */
const FRONT = 190;

/** A main road in a cutting, between the offices of a city. */
export const cityRoad: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const next = random(131);
  const far = new City();
  const cities = banks.map(() => new City());
  const street = new Batch();
  const traffic = new Batch();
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

  const [left, right] = [
    banks.find(({ side }) => side < 0)?.inner ?? -15,
    banks.find(({ side }) => side > 0)?.inner ?? 15,
  ];
  const middle = (left + right) / 2;
  const lanes = Math.max(1, Math.min(4, Math.floor(((right - left) / 2 - 2.5) / LANE)));
  const length = FRONT + 500;
  const along = (FRONT - 500) / 2;
  street.box([0.7, 0.9, length], [middle, floor, along], 0xb4b2aa);
  for (const side of [-1, 1] as const) {
    const edge = middle + side * (MEDIAN / 2 + lanes * LANE);
    for (const x of [middle + (side * MEDIAN) / 2, edge]) {
      street.box([0.16, 0.03, length], [x, floor, along], PAINT);
    }
    for (let lane = 1; lane < lanes; lane++) {
      const x = middle + side * (MEDIAN / 2 + lane * LANE);
      for (let z = 60; z > -300; z -= 9) street.box([0.14, 0.03, 3], [x, floor, z], PAINT);
    }
    for (let lane = 0; lane < lanes; lane++) {
      const x = middle + side * (MEDIAN / 2 + (lane + 0.5) * LANE);
      for (let z = -13 - 22 * next(); z > -290; z -= 13 + 34 * next()) {
        // Drives on the right.
        const at = { x, y: floor, z, turn: side > 0 ? 0 : Math.PI };
        if (lane === lanes - 1 && next() < 0.35) lorry(traffic, at, next);
        else car(traffic, at, next);
        z -= 7;
      }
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
      ...cutBank(bank, place, { land: 'paving', cut: 'footing' }),
      ...plain(bank, COURSE, place, { land: 'paving', far: FAR }),
      ...sideOfGap(bank, COURSE, place, { face: 'footing', far: FAR, steps: () => [[0.6, 1]] }),
      ...(cities[i]?.shadows(bank, rimOf(bank, COURSE, place), surfaces) ?? []),
    ]),
    ...footings(place, 'footing'),
    ...floorOf(place, 'tarmac'),
    ...[far, ...cities].flatMap((city) => city.meshes(surfaces)),
    ...shaded(street.meshes(surfaces('plain'))),
    ...traffic.meshes(surfaces('plain')),
    ...traffic.shadows(floor, surfaces('shadeOnStone')),
    ...plant('oak', trees, surfaces, 'shadeOnStone'),
  ];
};

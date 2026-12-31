import { random } from '../../textures';
import { type Buried, bury } from '../buried/buried';
import { ROOTS } from '../buried/finds';
import { BURROW, CHEST, DINOSAUR, GNOME } from '../buried/jokes';
import { type Course, cutBank, footings, plain, rimOf, sideOfGap } from '../ground';
import { hills } from '../horizon';
import { birds } from '../motion';
import { type Planted, plant } from '../plants';
import { section } from '../section';
import type { Template } from '../template';
import { bedAtCut, type River, river } from '../water';

const WATER: River = {
  surface: 'river',
  speed: 0.9,
  depth: 2.2,
  bed: 'gravel',
  stones: 70,
  stone: 0x8f8672,
};
const BURIED: Buried = { left: [[ROOTS, DINOSAUR], [BURROW]], right: [[GNOME, CHEST], [ROOTS]] };

const FAR = 155;
/** How far the slope of a bank reaches into the river, as a share of its height. */
const SLOPE = 1.1;
/** It winds away between the trees. */
const COURSE: Course = {
  bend: (d) => 16 * Math.sin(d / 34) * Math.min(1, d / 60) + 0.0016 * d * d,
  widen: (d) => 0.03 * d,
};

/** A river between grassy banks, with a forest behind it and hills beyond. */
export const forestRiver: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const firs: Planted[] = [];
  const oaks: Planted[] = [];
  const bushes: Planted[] = [];
  const next = random(71);
  for (const bank of banks) {
    const { side, top: y } = bank;
    const rim = rimOf(bank, COURSE, place);
    for (let i = 0; i < 230; i++) {
      // Denser further away, with a clearing beside the road.
      const z = -24 - 122 * next() ** 0.8;
      const from = 4 + 12 * next() * (1 + z / 150);
      const x = rim(z) + side * (from + (90 - 0.6 * z) * next());
      const near = z > -44;
      if (near && next() < 0.55) continue;
      if (next() < 0.7) firs.push({ x, y, z, height: 9 + 9 * next() });
      else oaks.push({ x, y, z, height: 7 + 5 * next() });
    }
    for (let i = 0; i < 40; i++) {
      const z = -7 - 90 * next() ** 1.4;
      bushes.push({ x: rim(z) + side * (0.6 + 9 * next()), y, z, height: 0.7 + 1.1 * next() });
    }
  }
  const { middle } = place.gap;
  const flock = { x: middle + 10, y: floor + 38, z: -150, radius: 60, count: 7, span: 2.2 };
  return [
    ...birds(place.motion, surfaces, { ...flock, colour: 0x3a3f42, round: 48, beat: 0.6 }),
    ...banks.flatMap((bank) => {
      const slope = SLOPE * (bank.top - floor + 1);
      return [
        ...cutBank(bank, place, { land: 'grass', cut: 'meadow' }),
        ...plain(bank, COURSE, place, { land: 'grass', far: FAR }),
        ...sideOfGap(bank, COURSE, place, {
          face: 'grass',
          far: FAR,
          steps: () => [
            [0.3 * slope, 0.18],
            [slope, 1],
          ],
        }),
      ];
    }),
    ...footings(place, 'meadow', WATER.depth),
    ...section(place, 'meadow', bedAtCut(place, WATER)),
    ...bury(place, BURIED),
    ...river(place, COURSE, WATER),
    ...plant('fir', firs, surfaces, 'shadeOnGrass'),
    ...plant('oak', oaks, surfaces, 'shadeOnGrass'),
    ...plant('bush', bushes, surfaces, 'shadeOnGrass'),
    ...hills(place, { surface: 'hills', from: 150, rise: 28 }),
  ];
};

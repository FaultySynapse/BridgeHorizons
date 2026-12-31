import { IcosahedronGeometry, Mesh } from 'three';
import { random } from '../../textures';
import { type Buried, bury } from '../buried/buried';
import { FOSSILS, MINE_CART } from '../buried/finds';
import { CHEST, COWBOY_DINOSAUR, SAUCER } from '../buried/jokes';
import { type Course, cutBank, footings, plain, rimOf, type Step, sideOfGap } from '../ground';
import { hills, mesa } from '../horizon';
import { birds } from '../motion';
import { type Planted, plant } from '../plants';
import { section } from '../section';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { bedAtCut, type River, river } from '../water';

const WATER: River = {
  surface: 'mud',
  speed: 1.1,
  depth: 2.5,
  bed: 'gravel',
  stones: 90,
  stone: 0x9c6a50,
};
const BURIED: Buried = {
  left: [[FOSSILS, COWBOY_DINOSAUR, CHEST]],
  right: [[MINE_CART, FOSSILS, SAUCER]],
};

const FAR = 640;
/** Where they are to the right and behind, and how wide and high, in metres. */
const MESAS = [
  [-250, 420, 130, 44],
  [-120, 560, 70, 58],
  [40, 600, 170, 50],
  [190, 380, 60, 38],
  [330, 500, 190, 62],
] as const;
const COURSE: Course = {
  bend: (d) => 26 * Math.sin(d / 47) * Math.min(1, d / 40) - 0.0009 * Math.min(d, 260) ** 2,
  widen: (d) => 5 * Math.min(1, d / 30) + 0.06 * d + 2.5 * Math.sin(d / 9) * Math.min(1, d / 20),
};

/** The most that a cliff reaches in, in metres. */
const DEEPEST = 22;
/** Cliffs with ledges, which come and go along the canyon. */
function cliff(behind: number): Step[] {
  const wave = (seed: number) => 0.5 + 0.5 * Math.sin(behind / (7 + seed) + 2.4 * seed);
  const steps: Step[] = [];
  let into = 0;
  [0.2, 0.42, 0.66, 0.84].forEach((down, ledge) => {
    into += 0.5 + 0.6 * wave(ledge);
    steps.push([into, down - 0.02]);
    into += 0.8 + 2.4 * wave(ledge + 4);
    steps.push([into, down]);
  });
  steps.push([into + 3 + 2 * wave(9), 1]);
  return steps;
}

/** A deep canyon in the desert, with a river at the bottom and flat-topped rocks beyond. */
export const canyon: Template = (place) => {
  const { banks, gap, surfaces } = place;
  // Leaves room for the river, also where the gap is narrow.
  const reach = Math.min(1, (0.35 * (gap.right - gap.left)) / DEEPEST);
  const steps = (behind: number) => cliff(behind).map(([into, down]): Step => [reach * into, down]);
  const next = random(113);
  const rocks = new Batch();
  const bushes: Planted[] = [];
  for (const bank of banks) {
    const { side, top: y } = bank;
    const rim = rimOf(bank, COURSE, place);
    for (let i = 0; i < 90; i++) {
      const z = -7 - 170 * next() ** 1.5;
      bushes.push({ x: rim(z) + side * (1.5 + 110 * next()), y, z, height: 0.6 + 1.3 * next() });
    }
    for (let i = 0; i < 34; i++) {
      const z = -9 - 150 * next() ** 1.4;
      const size = 0.4 + 2.4 * next() ** 3;
      const rock = new IcosahedronGeometry(size, 0).scale(1.3, 0.8, 1).rotateY(6 * next());
      rocks.add(rock.translate(rim(z) + side * (3 + 90 * next()), y + 0.2 * size, z), 0xb67d5c);
    }
  }
  // Waiting for a bridge to fail.
  const flock = {
    x: gap.middle + 6,
    y: Math.max(...banks.map(({ top }) => top)) + 26,
    z: -95,
    radius: 24,
    count: 3,
    span: 4,
  };
  return [
    ...birds(place.motion, surfaces, { ...flock, colour: 0x2f2824, round: 26, beat: 1.5 }),
    ...banks.flatMap((bank) => [
      ...cutBank(bank, place, { land: 'sand', cut: 'desert' }),
      ...plain(bank, COURSE, place, { land: 'sand', far: FAR }),
      ...sideOfGap(bank, COURSE, place, { face: 'desert', far: FAR, steps }),
    ]),
    ...footings(place, 'desert', WATER.depth),
    ...section(place, 'desert', bedAtCut(place, WATER)),
    ...bury(place, BURIED),
    ...river(place, COURSE, WATER),
    ...rocks.meshes(surfaces('plain')),
    ...plant('bush', bushes, surfaces, 'shadeOnGrass'),
    ...hills(place, { surface: 'sandHills', from: 640, rise: 34 }),
    ...MESAS.map(([x, behind, width, height]) => {
      const rock = mesa(next, {
        x: gap.middle + x,
        y: Math.min(...banks.map(({ top }) => top)),
        z: -behind,
        width,
        height,
      });
      return new Mesh(rock, surfaces('strata'));
    }),
  ];
};

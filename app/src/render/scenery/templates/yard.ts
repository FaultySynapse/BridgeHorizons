import { random } from '../../textures';
import {
  arm,
  barrier,
  beams,
  blocks,
  cone,
  frame,
  heap,
  huts,
  mast,
  pipes,
  timber,
} from '../building-site';
import { type Buried, bury } from '../buried/buried';
import { BICYCLE, CABLES, WATER_MAIN } from '../buried/finds';
import { BURROW, DINOSAUR, DUCK, MOLE } from '../buried/jokes';
import { ROUND, stream } from '../flow';
import {
  type Course,
  cutBank,
  floorOf,
  footings,
  limitTo,
  plain,
  rimOf,
  sideOfGap,
} from '../ground';
import { hills } from '../horizon';
import { sway } from '../motion';
import { type Planted, plant } from '../plants';
import { section } from '../section';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { lorry } from '../traffic';

const BURIED: Buried = {
  left: [[WATER_MAIN, MOLE], [DINOSAUR]],
  right: [[CABLES], [BURROW, BICYCLE], [DUCK]],
};
const FAR = 300;
/** A pit that widens behind the bridge. */
const COURSE: Course = { widen: (d) => 0.05 * d };
/** How far its sides lean in, as a share of their height. */
const SLOPE = 0.35;
/** Half of what lorries need on the way through, in metres. */
const LANE = 2;
const YELLOW = 0xe2a91f;

/** Where builders learn and keep what they build with: a pit in a yard full of material. */
export const yard: Template = (place) => {
  const { banks, floor, gap, motion, surfaces } = place;
  const next = random(53);
  const trees: Planted[] = [];
  const below = new Batch();
  // Lorries take earth away through the pit, a good way apart. Not where they would run into a pier.
  const flow = new Batch();
  const isBlocked = place.footings.some(
    ({ left, right }) => left < gap.middle + LANE && right > gap.middle - LANE,
  );
  for (let i = 0; i < 5 && !isBlocked; i++) {
    lorry(flow, { x: gap.middle, y: floor, z: -30 - (i * ROUND) / 5, turn: 0 }, next);
  }
  for (let z = -22; z > -140; z -= 12) {
    for (const side of [-1, 1]) cone(below, [gap.middle + 4 * side, floor, z]);
  }
  return [
    ...banks.flatMap((bank) => {
      const { side, top: y } = bank;
      const rim = rimOf(bank, COURSE, place);
      const things = new Batch();
      const at = (out: number, z: number) => [rim(z) + side * out, y, z] as const;
      for (let z = -8; z > -90; z -= 3.6) barrier(things, at(0.9, z));
      for (const out of [4, 7, 10]) cone(things, at(out, -7));
      timber(things, at(8, -14), 5);
      beams(things, at(20, -15), 4);
      blocks(things, at(30, -13));
      blocks(things, at(36, -14));
      pipes(things, at(8, -26));
      timber(things, at(18, -27), 8);
      heap(things, at(33, -30), 4.5, side < 0 ? 0xc9a368 : 0x8f8b82);
      heap(things, at(46, -34), 3.4, 0x8f8b82);
      huts(things, at(14, -46), side < 0 ? [0x2f6a94, 0xd8b23a] : [0xd8b23a, 0x3d7a5a]);
      huts(things, at(26, -47), [0xb8492f, 0x2f6a94]);
      beams(things, at(44, -48), 5);
      lorry(things, { x: rim(-60) + side * 22, y, z: -62, turn: (side * Math.PI) / 2 }, next);
      frame(things, at(side < 0 ? 40 : 62, -96), side < 0 ? 5 : 3);
      for (let i = 0; i < 35; i++) {
        const z = -135 - 90 * next();
        const from = rim(z) + side * 6;
        trees.push({ x: from + side * 190 * next(), y, z, height: 7 + 6 * next() });
      }

      const [x, , z] = at(side < 0 ? 15 : 30, side < 0 ? -112 : -128);
      mast(things, [x, y, z], YELLOW);
      const boom = new Batch();
      arm(boom, YELLOW);
      const slope = SLOPE * (y - floor);
      return [
        ...cutBank(bank, place, { land: 'sand', cut: 'meadow' }),
        ...plain(bank, COURSE, place, { land: 'sand', far: FAR }),
        ...sideOfGap(bank, COURSE, place, { face: 'earth', far: FAR, steps: () => [[slope, 1]] }),
        ...things.meshes(surfaces('plain')),
        ...things.shadows(y, surfaces('shadeOnSand'), limitTo(side, rim)),
        ...motion.add(boom.meshes(surfaces('plain')), (object, seconds) => {
          object.position.set(x, y, z);
          object.rotation.y = (side < 0 ? 0.3 : 2.6) + 0.7 * sway(seconds, 70, side / 5);
        }),
      ];
    }),
    ...footings(place, 'meadow'),
    ...section(place, 'meadow'),
    ...bury(place, BURIED),
    ...floorOf(place, 'dirt'),
    ...below.meshes(surfaces('plain')),
    ...stream(place, flow, -6),
    ...plant('oak', trees, surfaces, 'shadeOnSand'),
    ...hills(place, { surface: 'hills', from: 260, rise: 26 }),
  ];
};

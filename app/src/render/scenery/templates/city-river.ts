import { ExtrudeGeometry, Shape } from 'three';
import { random } from '../../textures';
import { City, row, skyline } from '../buildings';
import { type Course, cutBank, floorOf, footings, plain, rimOf, sideOfGap } from '../ground';
import { riverBoat } from '../harbour';
import { type Planted, plant } from '../plants';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { lamp } from '../traffic';

const FAR = 700;
const COURSE: Course = {
  bend: (d) => 0.0011 * d * d,
  widen: (d) => 0.02 * d,
};
/** Room for walking between the river and the buildings, in metres. */
const QUAY = 13;
const STONE = 0xb5aa96;

/** A river between stone quays, through the old part of a city. */
export const cityRiver: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const next = random(127);
  const far = new City();
  const cities = banks.map(() => new City());
  const trees: Planted[] = [];
  const street = new Batch();
  banks.forEach((bank, i) => {
    const city = cities[i] as City;
    const { side, top: y } = bank;
    const rim = rimOf(bank, COURSE, place);
    for (const [step, z] of [-34, -56, -80, -106, -134, -166].entries()) {
      row(city, next, {
        from: rim(z) + side * QUAY,
        side,
        length: 150 + 0.5 * -z,
        y,
        z,
        storeys: [3 + step / 3, 5 + 0.7 * step],
        styles: ['sash', 'sash', 'sash', 'ribbon'],
      });
    }
    for (let z = -12; z > -190; z -= 9) {
      const edge = rim(z);
      if (z < -14) trees.push({ x: edge + side * 6, y, z, height: 6 + 1.6 * next() });
      if (z % 2 === 0) lamp(street, edge + side * 2, y, z - 4, side);
      // A parapet along the water.
      const turn = Math.atan2(rim(z - 9) - edge, 9);
      street.box([0.5, 1, 9.2], [(edge + rim(z - 9)) / 2 + side * 0.3, y, z - 4.5], STONE, -turn);
    }
  });
  skyline(far, next, { x: place.gap.middle + 60, y: floor, z: -540, count: 28, tallest: 27 });

  const [left, right] = banks;
  if (left && right) {
    const z = -112;
    const ends = [rimOf(left, COURSE, place)(z), rimOf(right, COURSE, place)(z)] as const;
    street.add(archBridge(ends, floor, Math.min(left.top, right.top)).translate(0, 0, z), STONE);
    const x = ends[1] - 7;
    riverBoat(street, { x: x - 6, y: floor, z: -64 });
    riverBoat(street, { x: ends[0] + 4, y: floor, z: -84 });
  }
  return [
    ...banks.flatMap((bank, i) => [
      ...cutBank(bank, place, { land: 'paving', cut: 'masonry' }),
      ...plain(bank, COURSE, place, { land: 'paving', far: FAR }),
      ...sideOfGap(bank, COURSE, place, { face: 'masonry', far: FAR, steps: () => [[0.5, 1]] }),
      ...(cities[i]?.shadows(bank, rimOf(bank, COURSE, place), surfaces) ?? []),
    ]),
    ...footings(place, 'masonry'),
    ...floorOf(place, 'river'),
    ...[far, ...cities].flatMap((city) => city.meshes(surfaces)),
    ...street.meshes(surfaces('plain')),
    ...plant('oak', trees, surfaces, 'shadeOnStone'),
  ];
};

/** An old stone bridge from bank to bank, seen from the front. */
function archBridge([from, to]: readonly [number, number], foot: number, top: number) {
  const count = Math.max(1, Math.round((to - from) / 15));
  const span = (to - from) / count;
  const shape = new Shape();
  shape.moveTo(from, foot - 1);
  shape.lineTo(from, top + 1);
  shape.lineTo(to, top + 1);
  shape.lineTo(to, foot - 1);
  for (let i = count - 1; i >= 0; i--) {
    const middle = from + (i + 0.5) * span;
    const half = span / 2 - 1.1;
    shape.lineTo(middle + half, foot - 1);
    shape.lineTo(middle + half, foot);
    for (let step = 1; step < 12; step++) {
      const turn = (step / 12) * Math.PI;
      const rise = Math.max(1, top - foot - 0.8);
      shape.lineTo(middle + half * Math.cos(turn), foot + rise * Math.sin(turn));
    }
    shape.lineTo(middle - half, foot);
    shape.lineTo(middle - half, foot - 1);
  }
  return new ExtrudeGeometry(shape, { depth: 9, bevelEnabled: false });
}

import { BoxGeometry, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { random } from '../../textures';
import { airliner } from '../aircraft';
import { City, skyline } from '../buildings';
import { type Buried, bury } from '../buried/buried';
import { CABLES, WATER_MAIN } from '../buried/finds';
import { BIPLANE, GNOME, LUGGAGE, MOLE } from '../buried/jokes';
import { cutBank, embankment, floorOf, footings, painted, painting } from '../ground';
import { loop } from '../motion';
import { FACE, section } from '../section';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { car, lamp, lorry } from '../traffic';

const BURIED: Buried = { left: [[CABLES, BIPLANE, LUGGAGE]], right: [[GNOME, MOLE], [WATER_MAIN]] };

/** How wide the road under the bridge is, in metres. */
const LANE = 9.4;
const YELLOW = 0xd9b23c;
const LIVERIES = [0x2f5f86, 0xb8492f, 0x3d7a5a, 0x40366b];
/** How far behind the bridge the terminal is, in metres. */
const TERMINAL = -150;

const put = (x: number, y: number, z: number, turn: number, climb = 0) =>
  new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(climb, turn, 0, 'YXZ')),
    new Vector3(1, 1, 1),
  );

/** The apron of an airport, seen from a raised road, with the city behind the terminal. */
export const airport: Template = (place) => {
  const { banks, floor, surfaces } = place;
  const next = random(139);
  const field = new Batch();
  const marks = new Batch();
  const city = new City();
  const { middle } = place.gap;

  const front = FACE * place.room.front;
  marks.box([LANE, 0.02, 46 + front], [middle, floor, (front - 46) / 2], 0x55585b);
  marks.box([900, 0.02, 8], [middle, floor, -45], 0x55585b);
  // The road under the bridge, and the lines that aircraft follow.
  for (const x of [-3.6, 3.6]) painting(marks, middle + x, floor, 46, 0xe6e5df);
  for (let z = 243; z > -46; z -= 9) marks.box([0.14, 0.04, 3], [middle, floor, z], 0xe6e5df);
  for (const z of [-56, -57]) marks.box([900, 0.05, 0.3], [middle, floor, z], YELLOW);

  LIVERIES.forEach((livery, i) => {
    const x = middle - 96 + 58 * i;
    marks.box([0.3, 0.05, 66], [x, floor, -90], YELLOW);
    airliner(field, put(x, floor, -117, 0), livery);
    // Its bridge to the terminal, and what serves it.
    field.box([2.6, 2.7, 20], [x - 5, floor + 3.2, -124], 0xc9cdcf, 0.35);
    field.box([1.2, 3.2, 1.2], [x - 4, floor, -119], 0x5d666b);
    lorry(field, { x: x + 11, y: floor, z: -92 - 8 * next(), turn: 0.5 * next() }, next);
    car(field, { x: x - 13, y: floor, z: -88 - 14 * next(), turn: 3 * next() }, next);
  });
  // One on its way to the runway, seen from the side.
  airliner(field, put(middle + 28, floor, -56.5, Math.PI / 2), 0x2f5f86);
  // And one that has just left it.
  const sky = new Batch();
  const [turn, climb] = [-1.9, 0.2];
  airliner(sky, put(0, 0, 0, turn, climb), 0xb8492f, false);
  const { motion } = place;
  const leaving = motion.add(sky.meshes(surfaces('plain')), (object, seconds) => {
    // From behind the terminal to out of sight, and some time later the next.
    const gone = 60 * (45 * loop(seconds + 6, 45)) - 190;
    // By then it is far off to the side. Later it would come past the bridge.
    object.visible = gone < 800;
    if (!object.visible) return;
    const [level, up] = [gone * Math.cos(climb), gone * Math.sin(climb)];
    object.position.set(
      middle + 72 - level * Math.sin(turn),
      floor + 44 + up,
      -330 - level * Math.cos(turn),
    );
  });
  // On the road across the apron.
  const carts = new Batch();
  for (const [i, x] of [-190, -60, -46, 85, 210].entries()) {
    const at = { x, y: floor, z: -43 - 4 * (i % 2), turn: -Math.PI / 2 };
    // Low enough to pass under the wing of the airliner beside it.
    car(carts, at, next);
  }
  const again = 420;
  carts.addAll(carts, new Matrix4().makeTranslation(-again, 0, 0));
  const crossing = motion.add(
    [...carts.meshes(surfaces('plain')), ...carts.shadows(floor + 0.03, surfaces('shadeOnStone'))],
    (object, seconds) => {
      object.position.x = middle + again * loop(7 * seconds, again);
    },
  );

  // The terminal: glass under a wide roof.
  const [hall, tall] = [252, 3];
  for (let x = -hall / 2; x < hall / 2; x += 42) {
    const at = { x: middle + x + 21, y: floor, z: TERMINAL, bays: 14, deep: 8 };
    city.add({ ...at, storeys: tall, style: 'curtain', tint: 0xc4d3da });
  }
  city.plain.add(
    new BoxGeometry(hall + 14, 1.4, 38).translate(middle, floor + 3.2 * tall + 2.6, TERMINAL + 3),
    0xe4e5e2,
  );
  const tower = [middle + 70, floor, TERMINAL - 24] as const;
  const round = (low: number, high: number, height: number, up: number, colour: number) =>
    city.plain.add(
      new CylinderGeometry(high, low, height, 16).translate(tower[0], tower[1] + up, tower[2]),
      colour,
    );
  round(3.4, 2.6, 25, 12.5, 0xd5d4cd);
  round(2.8, 5.4, 3, 26.5, 0xd5d4cd);
  round(5.2, 6, 3.2, 29.6, 0x2c3d48);
  round(6.4, 6.4, 0.7, 31.5, 0xe4e5e2);
  round(0.2, 0.1, 5, 34, 0x8c2f27);
  skyline(city, next, { x: middle - 110, y: floor, z: -560, count: 30, tallest: 28 });

  for (const { side, inner } of banks) {
    for (let i = 0; i < 4; i++) {
      lamp(field, inner + side * (26 + 52 * i), floor, -34, side);
    }
  }
  return [
    ...banks.flatMap((bank) => [
      ...cutBank(bank, place, { land: 'grass', cut: 'meadow' }),
      ...embankment(bank, place, 5),
    ]),
    ...footings(place, 'meadow'),
    ...section(place, 'meadow'),
    ...bury(place, BURIED),
    ...floorOf(place, 'apron', { surface: 'lane', width: LANE }),
    ...painted(marks, place),
    ...field.meshes(surfaces('plain')),
    ...field.shadows(floor + 0.03, surfaces('shadeOnStone')),
    ...leaving,
    ...crossing,
    ...city.meshes(surfaces),
  ];
};

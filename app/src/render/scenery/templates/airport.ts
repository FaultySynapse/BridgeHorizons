import { BoxGeometry, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { random } from '../../textures';
import { airliner } from '../aircraft';
import { City, skyline } from '../buildings';
import { cutBank, embankment, floorOf, footings, shaded } from '../ground';
import { Batch } from '../shapes';
import type { Template } from '../template';
import { car, lamp, lorry } from '../traffic';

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
  const middle = banks.reduce((sum, { inner }) => sum + inner, 0) / Math.max(1, banks.length);

  marks.box([9.4, 0.02, 252], [middle, floor, 80], 0x55585b);
  marks.box([900, 0.02, 8], [0, floor, -45], 0x55585b);
  // The road under the bridge, and the lines that aircraft follow.
  for (const x of [-3.6, 3.6]) marks.box([0.16, 0.04, 252], [middle + x, floor, 80], 0xe6e5df);
  for (let z = 90; z > -46; z -= 9) marks.box([0.14, 0.04, 3], [middle, floor, z], 0xe6e5df);
  for (const z of [-56, -57]) marks.box([900, 0.05, 0.3], [0, floor, z], YELLOW);

  LIVERIES.forEach((livery, i) => {
    const x = -96 + 58 * i;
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
  airliner(sky, put(middle + 72, floor + 44, -330, -1.9, 0.2), 0xb8492f, false);

  // The terminal: glass under a wide roof.
  const [hall, tall] = [252, 3];
  for (let x = -hall / 2; x < hall / 2; x += 42) {
    const at = { x: x + 21, y: floor, z: TERMINAL, bays: 14, deep: 8 };
    city.add({ ...at, storeys: tall, style: 'curtain', tint: 0xc4d3da });
  }
  city.plain.add(
    new BoxGeometry(hall + 14, 1.4, 38).translate(0, floor + 3.2 * tall + 2.6, TERMINAL + 3),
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
  skyline(city, next, { x: -110, y: floor, z: -560, count: 30, tallest: 28 });

  for (const { side, inner } of banks) {
    for (let i = 0; i < 4; i++) {
      lamp(field, inner + side * (26 + 52 * i), floor, -34, side);
    }
  }
  return [
    ...banks.flatMap((bank) => [
      ...cutBank(bank, place, { land: 'grass', cut: 'earth' }),
      ...embankment(bank, place, 5),
    ]),
    ...footings(place, 'earth'),
    ...floorOf(place, 'slabs'),
    ...shaded(marks.meshes(surfaces('plain'))),
    ...field.meshes(surfaces('plain')),
    ...field.shadows(floor + 0.03, surfaces('shadeOnStone')),
    ...sky.meshes(surfaces('plain')),
    ...city.meshes(surfaces),
  ];
};

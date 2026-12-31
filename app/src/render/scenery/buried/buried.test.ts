import { Box3, Matrix4, type Mesh, MeshBasicMaterial, Triangle, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { SUN } from '../../daylight';
import type { Thing } from './buried';
import * as finds from './finds';
import * as jokes from './jokes';
import { Sculpt } from './sculpt';

const material = new MeshBasicMaterial();
const around = (meshes: Mesh[]) =>
  meshes.reduce((sum, mesh) => sum.expandByObject(mesh, true), new Box3());
const isThing = (value: unknown): value is Thing =>
  typeof value === 'object' && value !== null && 'draw' in value;
const THINGS = Object.entries({ ...finds, ...jokes }).filter((entry): entry is [string, Thing] =>
  isThing(entry[1]),
);

test.each(THINGS)('%s keeps to its room in the ground, and shows', (_, thing) => {
  const model = new Sculpt();
  thing.draw(model);
  const { min, max } = around([...model.models(material), ...model.water(material)]);
  // What is next to it or below it is only a little further away than this.
  expect(max.x - min.x).toBeLessThan(thing.width + 1.1);
  expect(max.y).toBeLessThan(thing.height / 2 + 0.8);
  expect(max.z).toBeGreaterThanOrEqual(0);
  expect(max.z).toBeLessThan(3);
});

test('a model throws its shadow flat on the cut, away from the sun', () => {
  const model = new Sculpt().box([0, 0, 1], [1, 1, 0.5], 0xffffff);
  const { min, max } = around(model.shadows(0, material));
  expect(max.z - min.z).toBeCloseTo(0);
  // As far as its front, which is 1.25 from the cut, throws it.
  expect(max.x).toBeCloseTo(0.5 - (1.25 * SUN.x) / SUN.z, 1);
  expect(min.y).toBeCloseTo(-0.5 - (1.25 * SUN.y) / SUN.z, 1);
});

test('all of a model moves along when it is put somewhere', () => {
  const cave = new Sculpt()
    .cave([[-1, -1], [1, -1], [1, 1], [-1, 1]], 2, 0xffffff, 0xffffff) // biome-ignore format: a square
    .box([0, 0, 0], [1, 1, 1], 0xffffff);
  const all = new Sculpt().addAll(cave, new Matrix4().makeTranslation(30, 0, 0));
  for (const meshes of [all.models(material), all.holes(material)]) {
    expect(around(meshes).getCenter(new Vector3()).x).toBeCloseTo(30);
  }
});

test('one sees the inside of all sides of a cave, whichever way round it is drawn', () => {
  const square = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const; // biome-ignore format: a square
  for (const outline of [square, [...square].reverse()]) {
    const [mesh] = new Sculpt().cave(outline, 2, 0xffffff).models(material);
    const position = (mesh as Mesh).geometry.getAttribute('position');
    expect(position.count).toBe(30);
    const middle = new Vector3(0, 0, -1);
    for (let i = 0; i < position.count; i += 3) {
      const face = new Triangle().setFromAttributeAndIndices(position, i, i + 1, i + 2);
      const inwards = middle.clone().sub(face.getMidpoint(new Vector3()));
      expect(face.getNormal(new Vector3()).dot(inwards)).toBeGreaterThan(0);
    }
  }
});

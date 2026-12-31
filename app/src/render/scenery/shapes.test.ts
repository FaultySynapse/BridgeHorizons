import { type BufferAttribute, type Mesh, MeshBasicMaterial, Triangle, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { SUN } from '../daylight';
import { limitTo } from './ground';
import { Batch, loft } from './shapes';

const material = new MeshBasicMaterial();
const boundsOf = (mesh: Mesh | undefined) => {
  mesh?.geometry.computeBoundingBox();
  const box = mesh?.geometry.boundingBox;
  if (!box) throw new Error('Nothing was made');
  return box;
};

test('a surface faces up, or down if it is flipped', () => {
  const rows = [0, -1].map((z) => [new Vector3(0, 0, z), new Vector3(1, 0, z)]);
  expect(loft(rows).getAttribute('normal').getY(0)).toBeCloseTo(1);
  expect(loft(rows, true).getAttribute('normal').getY(0)).toBeCloseTo(-1);
});

test('a box stands on its place, and its shadow points away from the sun', () => {
  const batch = new Batch().box([2, 10, 2], [5, 3, -20], 0xffffff);
  const box = boundsOf(batch.meshes(material)[0]);
  expect([box.min.y, box.max.y]).toEqual([3, 13]);
  const shadow = boundsOf(batch.shadows(3, material)[0]);
  expect(shadow.max.y - shadow.min.y).toBe(0);
  expect(shadow.max.x).toBeCloseTo(6 - (10 * SUN.x) / SUN.y);
  expect(shadow.min.z).toBeCloseTo(-21 - (10 * SUN.z) / SUN.y);
});

test('a shadow ends where the land does', () => {
  const batch = new Batch().box([2, 10, 2], [5, 3, -20], 0xffffff);
  const limit = limitTo(-1, () => 7);
  expect(boundsOf(batch.shadows(3, material, limit)[0]).max.x).toBe(7);
});

test('nothing makes no mesh', () => {
  expect(new Batch().meshes(material)).toEqual([]);
  expect(new Batch().shadows(0, material)).toEqual([]);
});

test('all of a shadow faces up, so that no two parts of it are lit in different ways', () => {
  const boxes = new Batch().box([2, 3, 4], [1, 0, -9], 0xffffff, 0.4).box([1, 1, 1], [1, 4, -9], 0);
  const [shadow] = boxes.shadows(0, new MeshBasicMaterial());
  const position = shadow?.geometry.getAttribute('position') as BufferAttribute;
  expect(position.count).toBe(2 * 36);
  for (let i = 0; i < position.count; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map((at) =>
      new Vector3().fromBufferAttribute(position, at),
    );
    const normal = new Triangle(a, b, c).getNormal(new Vector3());
    // Those that are seen from the side have no size.
    expect(normal.y).toBeGreaterThanOrEqual(0);
  }
});

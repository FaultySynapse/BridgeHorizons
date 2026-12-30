import { type InstancedMesh, Mesh } from 'three';
import { expect, test } from 'vitest';
import type { MemberArea } from '../engine';
import { Grid } from './grid';
import { Scenery } from './scenery';

const ROOM = { front: 2.9, inner: 1.9, thickness: 0.42 };
const block = (left: number, right: number): MemberArea => ({
  outline: new Float64Array([left, -4, right, -4, right, 0, left, 0]),
  holes: [],
});

function meshes(): Mesh[] {
  const scenery = new Scenery(ROOM);
  scenery.set([block(-14, -10), block(10, 14)]);
  const all: Mesh[] = [];
  scenery.object.traverse((object) => {
    if (object instanceof Mesh && !(object as InstancedMesh).isInstancedMesh) all.push(object);
  });
  return all;
}

test('nothing but water and sky reaches the front of the bridge', () => {
  for (const mesh of meshes()) {
    if (mesh.frustumCulled === false) continue;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material?.transparent) continue;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox?.max.z).toBeLessThan(ROOM.front - 1e-3);
  }
});

test('the grid is drawn over the water', () => {
  const water = meshes().filter(({ material }) => !Array.isArray(material) && material.transparent);
  expect(water).toHaveLength(1);
  for (const lines of new Grid(1).object.children) {
    expect(lines.renderOrder).toBeGreaterThan(water[0]?.renderOrder ?? Infinity);
  }
});

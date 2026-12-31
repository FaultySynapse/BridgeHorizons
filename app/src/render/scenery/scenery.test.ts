import { Box3, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { type Backdrop, SETTINGS } from '../../backdrop';
import type { MemberArea } from '../../engine';
import { Grid } from '../grid';
import { Scenery } from './scenery';

const ROOM = { front: 2.9, inner: 1.9, thickness: 0.42 };
const block = (left: number, right: number, top = 0): MemberArea => ({
  outline: new Float64Array([left, top - 4, right, top - 4, right, top, left, top]),
  holes: [],
});
const SITES = {
  level: [block(-14, -10), block(10, 14)],
  'uneven, wide, with a pier': [block(-29, -25), block(-1, 1, -3), block(25, 29, 2)],
  'one bank, off to the side': [block(36, 40)],
};
/** Where nothing may stand, from left to right. */
const GAPS = {
  level: [[-10, 10]],
  'uneven, wide, with a pier': [
    [-25, -1],
    [1, 25],
  ],
  'one bank, off to the side': [[40, 70]],
};
const LOWEST = { level: -4, 'uneven, wide, with a pier': -7, 'one bank, off to the side': -4 };
const BACKDROPS = Object.keys(SETTINGS) as Backdrop[];
const CASES = BACKDROPS.flatMap((backdrop) =>
  (Object.keys(SITES) as (keyof typeof SITES)[]).map((site) => [backdrop, site] as const),
);

/** Everything but the sky. */
function meshes(backdrop: Backdrop, site: keyof typeof SITES): Mesh[] {
  const scenery = new Scenery(ROOM, backdrop);
  scenery.set(SITES[site]);
  const all: Mesh[] = [];
  scenery.object.traverse((object) => {
    if (object instanceof Mesh && object.frustumCulled) all.push(object);
  });
  return all;
}

/** The space around every triangle, wherever each copy of it is. */
function triangles(mesh: Mesh): Box3[] {
  const position = mesh.geometry.getAttribute('position');
  const { index } = mesh.geometry;
  const copies = mesh instanceof InstancedMesh ? mesh.count : 1;
  const all: Box3[] = [];
  for (let copy = 0; copy < copies; copy++) {
    const place = new Matrix4();
    if (mesh instanceof InstancedMesh) mesh.getMatrixAt(copy, place);
    for (let i = 0; i < (index ?? position).count; i += 3) {
      const corners = [i, i + 1, i + 2].map((at) =>
        new Vector3().fromBufferAttribute(position, index?.getX(at) ?? at).applyMatrix4(place),
      );
      all.push(new Box3().setFromPoints(corners));
    }
  }
  return all;
}

test.each(CASES)('%s fits around ground that is %s', (backdrop, site) => {
  const floor = LOWEST[site] - SETTINGS[backdrop].below;
  const all = meshes(backdrop, site).flatMap(triangles);
  const isSound = ({ min, max }: Box3) => Number.isFinite(min.lengthSq() + max.lengthSq());
  expect(all.every(isSound)).toBe(true);
  // Something to look down on, in front of the bridge too.
  const isFloor = ({ min, max }: Box3) => Math.abs(min.y - floor) < 1e-6 && max.y === min.y;
  expect(all.some((box) => isFloor(box) && box.max.z > 50)).toBe(true);

  const standing = all.filter(({ max }) => max.y > floor + 1);
  expect(standing.filter(({ max }) => max.z > ROOM.front - 1e-3)).toEqual([]);
  // Where the bridge goes.
  const beside = standing.filter(({ max }) => max.z > 1e-3 - ROOM.front);
  for (const [left = 0, right = 0] of GAPS[site]) {
    const inside = ({ min, max }: Box3) => max.x > left + 1e-3 && min.x < right - 1e-3;
    expect(beside.filter(inside)).toEqual([]);
  }
});

test('what is built again takes the place of what was there, and frees it', () => {
  const scenery = new Scenery(ROOM, 'cityRiver');
  scenery.set(SITES.level);
  const before = [...(scenery.object.children[1]?.children ?? [])] as Mesh[];
  let freed = 0;
  for (const mesh of before) {
    mesh.geometry.addEventListener('dispose', () => freed++);
    if (mesh instanceof InstancedMesh) mesh.addEventListener('dispose', () => freed++);
  }
  const copies = before.filter((mesh) => mesh instanceof InstancedMesh);
  expect(copies.length).toBeGreaterThan(0);
  scenery.set(SITES.level);
  expect(freed).toBe(before.length + copies.length);
  expect(scenery.object.children[1]?.children).toHaveLength(before.length);
  scenery.set([]);
  expect(scenery.object.children[1]?.children).toHaveLength(0);
});

test('the bottom of the gap hides neither the grid nor what is built below it', () => {
  for (const backdrop of BACKDROPS) {
    const floors = meshes(backdrop, 'level').filter(({ renderOrder }) => renderOrder < 0);
    expect(floors.length).toBeGreaterThan(0);
    for (const { material, renderOrder } of floors) {
      expect(material).toMatchObject({ transparent: true, depthWrite: false });
      for (const lines of new Grid(1).object.children) {
        expect(lines.renderOrder).toBeGreaterThan(renderOrder);
      }
    }
  }
});

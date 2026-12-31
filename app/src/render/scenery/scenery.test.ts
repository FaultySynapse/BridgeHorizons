import { InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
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
  'one bank': [block(-4, 0)],
};
const LOWEST = { level: -4, 'uneven, wide, with a pier': -7, 'one bank': -4 };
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

/** Every corner, wherever each copy of it is. */
function corners(mesh: Mesh): Vector3[] {
  const position = mesh.geometry.getAttribute('position');
  const copies = mesh instanceof InstancedMesh ? mesh.count : 1;
  return Array.from({ length: copies }, (_, copy) => {
    const place = new Matrix4();
    if (mesh instanceof InstancedMesh) mesh.getMatrixAt(copy, place);
    return Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(place),
    );
  }).flat();
}

test.each(CASES)('%s fits around ground that is %s', (backdrop, site) => {
  const floor = LOWEST[site] - SETTINGS[backdrop].below;
  const all = meshes(backdrop, site).flatMap(corners);
  expect(all.every(({ x, y, z }) => Number.isFinite(x + y + z))).toBe(true);
  // Something to look down on, in front of the bridge too.
  expect(all.some(({ y, z }) => Math.abs(y - floor) < 1e-6 && z > 50)).toBe(true);

  const standing = all.filter(({ y }) => y > floor + 1);
  expect(Math.max(...standing.map(({ z }) => Math.round(1000 * z)))).toBeLessThan(
    1000 * ROOM.front - 1,
  );
  // Where the bridge goes, only what holds up the ground of the player.
  if (site !== 'level') return;
  const inTheWay = standing.filter(({ x, z }) => Math.abs(x) < 9.9 && z > -ROOM.front - 2);
  expect(inTheWay).toEqual([]);
});

test('what is built again takes the place of what was there', () => {
  const scenery = new Scenery(ROOM, 'cityRiver');
  scenery.set(SITES.level);
  const count = scenery.object.children[1]?.children.length;
  scenery.set(SITES.level);
  expect(scenery.object.children[1]?.children).toHaveLength(count ?? 0);
  scenery.set([]);
  expect(scenery.object.children[1]?.children).toHaveLength(0);
});

test('the grid is drawn over the water', () => {
  for (const backdrop of BACKDROPS) {
    const water = meshes(backdrop, 'level').filter(
      ({ material }) => !Array.isArray(material) && material.transparent,
    );
    expect(water).toHaveLength(SETTINGS[backdrop].floor === 'water' ? 1 : 0);
    for (const lines of new Grid(1).object.children) {
      for (const { renderOrder } of water) expect(lines.renderOrder).toBeGreaterThan(renderOrder);
    }
  }
});

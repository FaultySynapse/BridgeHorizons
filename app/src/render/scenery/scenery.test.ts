import { Box3, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { type Backdrop, SETTINGS } from '../../backdrop';
import type { MaterialId } from '../../engine';
import { Grid } from '../grid';
import { type Ground, landAround } from './land';
import { lieOf } from './relief';
import { Scenery } from './scenery';
import { makeSurfaces } from './surfaces';

const ROOM = { front: 2.9, inner: 1.9, thickness: 0.42 };
const part = (material: MaterialId, ...outline: number[]): Ground => ({
  areas: [{ outline: new Float64Array(outline), holes: [] }],
  material,
});
const block = (left: number, right: number, top = 0): Ground =>
  part('concrete', left, top - 4, right, top - 4, right, top, left, top);
const SITES = {
  level: [block(-14, -10), block(10, 14)],
  'uneven, wide, with a pier': [block(-29, -25), block(-1, 1, -3), block(25, 29, 2)],
  'one bank, off to the side': [block(36, 40)],
  'rolling from bank to bank': [
    block(-24, -20),
    part('soil', -20, -9, 0, -12, 0, -6, -20, -2),
    part('silt', 0, -12, 20, -9, 20, -2, 0, -6),
    block(20, 24),
  ],
};
/** Where nothing may stand, from left to right. */
const GAPS = {
  level: [[-10, 10]],
  'uneven, wide, with a pier': [
    [-25, -1],
    [1, 25],
  ],
  'one bank, off to the side': [[40, 70]],
  'rolling from bank to bank': [],
};
const LOWEST = {
  level: -4,
  'uneven, wide, with a pier': -7,
  'one bank, off to the side': -4,
  'rolling from bank to bank': -12,
};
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

test('land that rolls goes on behind the bridge at the height it has there, with water in its lowest place', () => {
  const ground = SITES['rolling from bank to bank'];
  const land = landAround(ground, 2);
  if (!land) throw new Error('No land');
  const place = { ...land, room: ROOM, surfaces: makeSurfaces(ROOM), stream: 1.5 };
  const { at, water } = lieOf(place, { course: {}, rise: 10 });
  expect(water).toBeCloseTo(-4.5, 1);
  for (const x of [-15, -10, 4, 13]) {
    const here = at(x, -ROOM.front);
    expect(here.y).toBeCloseTo(land.relief.at(x)?.y ?? 0, 1);
    expect(here.material).toBe(x < 0 ? 'soil' : 'silt');
  }
  // Hills stand beside the water, not in it.
  expect(at(0, -120).y).toBeLessThan(water);
  expect(at(-19, -120).y).toBeGreaterThan(at(-19, -ROOM.front).y + 1);
});

test('the front of the water ends where it meets the ground', () => {
  const water = meshes('valley', 'rolling from bank to bank')
    .filter(({ renderOrder, geometry }) => {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox ?? new Box3();
      return renderOrder < 0 && max.y > min.y;
    })
    .flatMap(triangles)
    .filter(({ min, max }) => max.y - min.y > 1e-3);
  expect(water.length).toBeGreaterThan(0);
  for (const { min, max } of water) {
    // The ground falls by 0.2 m for each metre, and 1 m of it is under water.
    expect(Math.max(-min.x, max.x)).toBeLessThan(5.6);
    expect(min.y).toBeGreaterThan(-6 - 1e-6);
  }
});

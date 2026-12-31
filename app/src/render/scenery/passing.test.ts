import { Box3, MeshBasicMaterial } from 'three';
import { expect, test } from 'vitest';
import { type Ground, landAround } from './land';
import { thatPass } from './passing';
import type { Place } from './template';

const ROOM = { front: 2.9, inner: 1.9, thickness: 0.42 };
const GROUND: Ground[] = [-20, 20].map((x) => ({
  areas: [{ outline: new Float64Array([x - 4, -4, x + 4, -4, x + 4, 0, x - 4, 0]), holes: [] }],
  material: 'concrete',
}));
const material = new MeshBasicMaterial();
const land = landAround(GROUND, 8);
const place = { ...land, room: ROOM, surfaces: () => material, stream: 0 } as Place;

test.each([
  ['ships', { left: -12, right: 12, bottom: -12, top: -1 }],
  ['ships', { left: 2, right: 8, bottom: -12, top: -4 }],
  ['boats', { left: -6, right: -2, bottom: -12, top: -9 }],
  ['planes', { left: -30, right: 30, bottom: 6, top: 40 }],
  ['planes', { left: 5, right: 25, bottom: 3, top: 8 }],
] as const)('%s fit into %o, behind the bridge', (of, area) => {
  const box = new Box3();
  for (const mesh of thatPass(place, [{ type: 'keepsClear', of, area }])) {
    box.expandByObject(mesh, true);
  }
  expect(box.min.x).toBeGreaterThanOrEqual(area.left);
  expect(box.max.x).toBeLessThanOrEqual(area.right);
  expect(box.max.y).toBeLessThanOrEqual(area.top);
  expect(box.max.z).toBeLessThan(-ROOM.front);
  // On the water, or in the air.
  if (of === 'planes') expect(box.min.y).toBeGreaterThan(area.bottom);
  else expect(box.min.y).toBeLessThan(place.floor);
  // Large enough to explain the area.
  const width = (box.max.x - box.min.x) / (area.right - area.left);
  const height = (box.max.y - Math.max(box.min.y, area.bottom)) / (area.top - area.bottom);
  expect(Math.max(width, height)).toBeGreaterThan(0.4);
});

test('nothing is drawn where there is no room above the water, or for traffic', () => {
  const low = { left: -5, right: 5, bottom: -20, top: -13 };
  expect(thatPass(place, [{ type: 'keepsClear', of: 'ships', area: low }])).toEqual([]);
  const road = { ...low, top: -2 };
  expect(thatPass(place, [{ type: 'keepsClear', of: 'traffic', area: road }])).toEqual([]);
});

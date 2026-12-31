import type { Mesh } from 'three';
import { expect, test } from 'vitest';
import { ClearanceView } from './clearance-view';

const area = { left: -14, right: 10, bottom: -12, top: -1 };

test('covers the area, and says whether anything changed', () => {
  const view = new ClearanceView();
  expect(view.set([{ area, blocked: false }])).toBe(true);
  expect(view.set([{ area, blocked: false }])).toBe(false);
  const mesh = view.object.children[0] as Mesh;
  mesh.updateMatrixWorld();
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox?.applyMatrix4(mesh.matrixWorld) ?? {};
  expect([min?.x, max?.x, min?.y, max?.y]).toEqual([-14, 10, -12, -1]);
  expect(view.set([{ area, blocked: true }])).toBe(true);
  expect(view.object.children).toHaveLength(1);
  expect(view.set([])).toBe(true);
  expect(view.object.children).toHaveLength(0);
});

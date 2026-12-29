import { expect, test } from 'vitest';
import { memberGeometry } from './member-geometry';

test('extrudes the outline symmetrically about the design plane', () => {
  const outline = new Float64Array([0, 1, 10, 1, 10, -1, 0, -1]);
  const geometry = memberGeometry(outline, 4);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox?.min.toArray()).toEqual([0, -1, -2]);
  expect(geometry.boundingBox?.max.toArray()).toEqual([10, 1, 2]);
});

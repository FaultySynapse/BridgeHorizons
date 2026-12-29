import { expect, test } from 'vitest';
import { memberGeometry } from './member-geometry';

test('extrudes the outline symmetrically about the design plane', () => {
  const outline = [
    { x: 0, y: 1 },
    { x: 10, y: 1 },
    { x: 10, y: -1 },
    { x: 0, y: -1 },
  ];
  const geometry = memberGeometry(outline, 4);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox?.min.toArray()).toEqual([0, -1, -2]);
  expect(geometry.boundingBox?.max.toArray()).toEqual([10, 1, 2]);
});

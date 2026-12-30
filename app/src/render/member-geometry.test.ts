import { expect, test } from 'vitest';
import { memberGeometry } from './member-geometry';

test('extrudes the outline symmetrically about the design plane', () => {
  const outline = new Float64Array([0, 1, 10, 1, 10, -1, 0, -1]);
  const geometry = memberGeometry([{ outline, holes: [] }], 4);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox?.min.toArray()).toEqual([0, -1, -2]);
  expect(geometry.boundingBox?.max.toArray()).toEqual([10, 1, 2]);
});

test('leaves holes open', () => {
  const outline = new Float64Array([0, 0, 4, 0, 4, 4, 0, 4]);
  const hole = new Float64Array([1, 1, 1, 3, 3, 3, 3, 1]);
  const position = memberGeometry([{ outline, holes: [hole] }], 2).getAttribute('position');
  // Adds up the triangles of the front face.
  let area = 0;
  for (let i = 0; i < position.count; i += 3) {
    if ([0, 1, 2].some((k) => position.getZ(i + k) !== 1)) continue;
    const [ax, ay] = [position.getX(i), position.getY(i)];
    const [bx, by] = [position.getX(i + 1) - ax, position.getY(i + 1) - ay];
    const [cx, cy] = [position.getX(i + 2) - ax, position.getY(i + 2) - ay];
    area += Math.abs(bx * cy - by * cx) / 2;
  }
  expect(area).toBeCloseTo(4 * 4 - 2 * 2);
});

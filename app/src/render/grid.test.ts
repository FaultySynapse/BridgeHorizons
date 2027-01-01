import type { LineSegments } from 'three';
import { expect, test } from 'vitest';
import { Grid, gridReach } from './grid';

test.each([5, 40, 51.2, 99, 400])(
  'the grid fills the view at %d m without passing the camera',
  (distance) => {
    const reach = gridReach(distance);
    expect(reach).toBeGreaterThanOrEqual(distance * 1.25);
    expect(reach).toBeLessThan(distance * 2.5 + 1e-9);
  },
);

test('markers, which are drawn in order 1, stay on top of the grid', () => {
  for (const lines of new Grid({ step: 1, major: 5, over: false }).object.children)
    expect(lines.renderOrder).toBeLessThan(1);
});

test('the lines change with how fine the grid is, and start on a strong one', () => {
  const grid = new Grid({ step: 1, major: 5, over: false });
  grid.follow({ target: { x: 7.3, y: -2.2 }, distance: 10 });
  const [minor] = grid.object.children as LineSegments[];
  const columns = () => {
    const at = minor?.geometry.getAttribute('position');
    return [at?.getX(4), at?.getX(0)].map((x) => x ?? 0) as [number, number];
  };
  const gap = ([next, first]: [number, number]) => next - first;
  expect(gap(columns())).toBeCloseTo(1, 6);
  expect(grid.object.position.x).toBe(5);
  expect(minor?.position.z).toBeLessThan(0);
  grid.setLines({ step: 0.25, major: 1, over: true });
  expect(minor?.position.z).toBeGreaterThan(0);
  expect(gap(columns())).toBeCloseTo(0.25, 6);
  expect(grid.object.position.x).toBe(7);
  expect(grid.object.position.y).toBe(-2);
});

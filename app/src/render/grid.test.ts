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
  for (const lines of new Grid(1).object.children) expect(lines.renderOrder).toBeLessThan(1);
});

import { expect, test } from 'vitest';
import { boxOf, painted, sizeOf } from './areas';

const at = (x: number, y: number) => ({ x, y });

test('a brush covers a band with round ends, and a disc where it only touched', () => {
  const band = painted([{ points: [at(0, 0), at(10, 0)], reach: 0.5 }]);
  expect(band).toHaveLength(1);
  const [area] = band;
  if (!area) throw new Error('No area');
  expect(boxOf(area)).toEqual([-0.5, -0.5, 10.5, 0.5].map((side) => expect.closeTo(side, 2)));
  // Its corners lie on the circle, so it is a little smaller, by at most 5% of the round ends.
  const round = Math.PI * 0.25;
  expect(sizeOf(band)).toBeLessThan(10 + round);
  expect(sizeOf(band)).toBeGreaterThan(10 + 0.95 * round);
  const disc = sizeOf(painted([{ points: [at(3, 3)], reach: 0.5 }]));
  expect(disc / round).toBeGreaterThan(0.95);
  expect(disc / round).toBeLessThanOrEqual(1);
});

test('where a brush crosses its own way counts once, and a loop leaves its middle free', () => {
  const cross = painted([
    { points: [at(-5, 0), at(5, 0)], reach: 0.5 },
    { points: [at(0, -5), at(0, 5)], reach: 0.5 },
  ]);
  expect(cross).toHaveLength(1);
  expect(sizeOf(cross)).toBeLessThan(2 * (10 + Math.PI / 4) - 0.95);
  const loop = painted([
    { points: [at(0, 0), at(5, 0), at(5, 5), at(0, 5), at(0, 0)], reach: 0.5 },
  ]);
  expect(loop[0]?.holes).toHaveLength(1);
  expect(painted([])).toEqual([]);
});

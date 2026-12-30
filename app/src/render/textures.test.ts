import { expect, test } from 'vitest';
import { noise, SIZE } from './textures';

const values = noise(7, [4, 8], 4);
const at = (x: number, y: number) => values[(y % SIZE) * SIZE + (x % SIZE)] ?? 0;

test('noise is the same every time, and stays between 0 and 1', () => {
  expect(noise(7, [4, 8], 4)).toEqual(values);
  expect(noise(8, [4, 8], 4)).not.toEqual(values);
  expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...values)).toBeLessThanOrEqual(1);
});

test('noise has no seam where it repeats', () => {
  const step = (from: number) =>
    Math.max(...Array.from({ length: SIZE }, (_, i) => Math.abs(at(from, i) - at(from + 1, i))));
  const usual = Math.max(...[10, 50, 100, 200].map(step));
  expect(step(SIZE - 1)).toBeLessThan(1.5 * usual);
});

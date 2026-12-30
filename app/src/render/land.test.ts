import { expect, test } from 'vitest';
import { landAround } from './land';

const block = (left: number, right: number, top = 0) => ({
  outline: new Float64Array([left, top - 4, right, top - 4, right, top, left, top]),
  holes: [],
});

test('the outermost ground belongs to the banks, and a pier does not', () => {
  const land = landAround([block(-1, 1, -3), block(10, 14, 2), block(-14, -10)]);
  expect(land?.banks).toEqual([
    { side: -1, inner: -10, outer: -14, top: 0 },
    { side: 1, inner: 10, outer: 14, top: 2 },
  ]);
  // Just above the foot of the pier, which reaches down to -7.
  expect(land?.water).toBeGreaterThan(-7);
  expect(land?.water).toBeLessThan(-6);
  // The banks end above that, and would float.
  expect(land?.footings).toEqual([
    { left: 10, right: 14, top: -2 },
    { left: -14, right: -10, top: -4 },
  ]);
});

test('one part of ground has one bank, and none has no land', () => {
  expect(landAround([block(-4, 0)])?.banks).toHaveLength(1);
  expect(landAround([])).toBeNull();
});

import { expect, test } from 'vitest';
import { landAround } from './land';

const block = (left: number, right: number, top = 0) => ({
  areas: [
    {
      outline: new Float64Array([left, top - 4, right, top - 4, right, top, left, top]),
      holes: [],
    },
  ],
  material: 'concrete' as const,
});

test('the outermost ground belongs to the banks, and a pier does not', () => {
  const land = landAround([block(-1, 1, -3), block(10, 14, 2), block(-14, -10)], -0.4);
  expect(land?.banks).toEqual([
    { side: -1, inner: -10, outer: -14, top: 0 },
    { side: 1, inner: 10, outer: 14, top: 2 },
  ]);
  expect(land?.gap).toEqual({ left: -10, right: 10, middle: 0 });
  // Just above the foot of the pier, which reaches down to -7.
  expect(land?.floor).toBeGreaterThan(-7);
  expect(land?.floor).toBeLessThan(-6);
  // All ground goes on down from where it ends.
  expect(land?.footings).toEqual([
    { left: -1, right: 1, top: -7 },
    { left: 10, right: 14, top: -2 },
    { left: -14, right: -10, top: -4 },
  ]);
});

test('one part of ground has one bank beside an open gap, and none has no land', () => {
  expect(landAround([block(36, 40)], 0)?.gap).toEqual({ left: 40, right: 70, middle: 55 });
  expect(landAround([block(-4, 0)], 0)?.banks).toHaveLength(1);
  expect(landAround([], 0)).toBeNull();
});

test('ground that ends above a deep floor stands on footings, also a pier', () => {
  const land = landAround([block(-14, -10), block(-1, 1, -3), block(10, 14)], 8);
  expect(land?.floor).toBe(-15);
  expect(land?.footings.map(({ top }) => top)).toEqual([-4, -7, -4]);
});

test('the relief follows the highest ground, and what that is made of', () => {
  const clay = {
    areas: [{ outline: new Float64Array([0, -9, 10, -9, 10, -2, 0, -6]), holes: [] }],
    material: 'soil' as const,
  };
  const rock = { ...block(0, 10, -9), material: 'rock' as const };
  const { relief } = landAround([block(-4, 0), rock, clay], 0) ?? {};
  expect(relief?.at(5)).toEqual({ y: -4, material: 'soil' });
  expect(relief?.at(-2)).toEqual({ y: 0, material: 'concrete' });
  expect(relief?.foot(5)).toBe(-13);
  expect(relief?.at(12)).toBeNull();
  expect(relief?.foot(12)).toBeNull();
  expect(relief?.corners).toEqual([-4, 0, 10]);
});

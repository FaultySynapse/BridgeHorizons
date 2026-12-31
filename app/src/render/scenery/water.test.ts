import { expect, test } from 'vitest';
import { bedAtCut, depthAhead, depthAt, type River } from './water';

const WATER: River = {
  surface: 'river',
  speed: 1,
  depth: 4,
  bed: 'gravel',
  stones: 0,
  stone: 0,
};

test('a river is deepest away from its sides, and never dry', () => {
  for (let z = -80; z < 80; z += 7) {
    const across = Array.from({ length: 41 }, (_, i) => depthAt(i - 20, z, i / 40, WATER));
    expect(Math.min(...across)).toBeGreaterThan(0.9);
    // No deeper than it says, or the level bottom further away would stand out of the bed.
    expect(Math.max(...across)).toBeLessThanOrEqual(WATER.depth);
    expect(across[20]).toBeGreaterThan(across[2] ?? 0);
    expect(across[20]).toBeGreaterThan(across[38] ?? 0);
  }
});

test('the bed goes from bank to bank where the ground is cut, and meets the water there', () => {
  const place = { floor: -6, gap: { left: -10, right: 14, middle: 2 }, room: { front: 2.9 } };
  const bed = bedAtCut(place as never, WATER);
  expect(bed[0]).toEqual([-10, -6]);
  expect(bed.at(-1)).toEqual([14, -6]);
  for (const [, y] of bed.slice(1, -1)) expect(y).toBeLessThan(-6.9);
});

test('in front of the cut the bed is never higher than there', () => {
  let lowered = 0;
  for (let z = 3; z < 60; z += 1.7) {
    for (let x = -18; x <= 18; x += 3) {
      const share = (x + 20) / 40;
      const deep = depthAhead(x, z, share, 2.9, WATER);
      expect(deep).toBeGreaterThanOrEqual(depthAt(x, 2.9, share, WATER));
      if (deep > depthAt(x, z, share, WATER)) lowered++;
    }
  }
  expect(lowered).toBeGreaterThan(0);
  expect(depthAhead(4, -20, 0.6, 2.9, WATER)).toBe(depthAt(4, -20, 0.6, WATER));
});

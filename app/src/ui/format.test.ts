import { expect, test } from 'vitest';
import { formatCost, formatHeights } from './format';

test('rounds costs to whole currency units', () => {
  expect(formatCost(999.6).replace(/\D/g, '')).toBe('1000');
});

test('shows one height, or a range when they differ', () => {
  expect(formatHeights([2, 2])).toBe('2 m');
  expect(formatHeights([1, 3])).toBe('1 to 3 m');
});

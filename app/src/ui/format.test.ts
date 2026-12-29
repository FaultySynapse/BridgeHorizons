import { expect, test } from 'vitest';
import { formatCost, formatHeights, formatSpeed, formatTime } from './format';

test('rounds costs to whole currency units', () => {
  expect(formatCost(999.6).replace(/\D/g, '')).toBe('1000');
});

test('shows one height, or a range when they differ', () => {
  expect(formatHeights([2, 2])).toBe('2 m');
  expect(formatHeights([1, 3])).toBe('1 to 3 m');
});

test('shows times to a hundredth, so that slow motion visibly moves on', () => {
  expect(formatTime(1.234)).toBe('1.23 s');
});

test('shows slow speeds as fractions', () => {
  expect([1, 0.75, 0.5, 0.1].map(formatSpeed)).toEqual(['1×', '0.75×', '1/2×', '1/10×']);
});

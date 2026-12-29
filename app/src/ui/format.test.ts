import { expect, test } from 'vitest';
import { formatCost } from './format';

test('rounds costs to whole currency units', () => {
  expect(formatCost(999.6).replace(/\D/g, '')).toBe('1000');
});

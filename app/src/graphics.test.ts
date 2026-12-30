import { expect, test } from 'vitest';
import { showsSurroundings } from './graphics';

test('surroundings are shown unless they were turned off', () => {
  expect(showsSurroundings(() => ({ getItem: () => null }))).toBe(true);
  expect(showsSurroundings(() => ({ getItem: () => 'plain' }))).toBe(false);
  const blocked = () => {
    throw new Error('Blocked');
  };
  expect(showsSurroundings(blocked)).toBe(true);
});

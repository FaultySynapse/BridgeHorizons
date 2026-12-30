import { expect, test } from 'vitest';
import type { Progress } from './progress';
import { accessTo, pointsOf } from './unlock';

const passed = (...achievements: string[]) => ({ achievements });
const BRANCH = { after: 'gap', points: 2 };

test('every achievement is a point, in any scenario', () => {
  expect(pointsOf({})).toBe(0);
  expect(
    pointsOf({ gap: passed('sturdy', 'timber'), river: passed('sturdy'), hill: passed() }),
  ).toBe(3);
});

test('the start of the tree is open', () => {
  expect(accessTo('gap', { after: null, points: 0 }, {})).toEqual({ state: 'open' });
});

test('a branch opens once the one before is passed and there are enough points', () => {
  const at = (progress: Progress) => accessTo('hill', BRANCH, progress);
  expect(at({})).toEqual({ state: 'locked', after: 'gap', needsPoints: true });
  expect(at({ gap: passed('sturdy') })).toEqual({
    state: 'locked',
    after: null,
    needsPoints: true,
  });
  // Points from anywhere count, but do not stand in for the main goal.
  const elsewhere = { river: passed('sturdy', 'timber') };
  expect(at(elsewhere)).toEqual({ state: 'locked', after: 'gap', needsPoints: false });
  expect(at({ ...elsewhere, gap: passed() })).toEqual({ state: 'open' });
});

test('what was passed stays open when the tree changes', () => {
  expect(accessTo('hill', BRANCH, { hill: passed() })).toEqual({ state: 'passed' });
});

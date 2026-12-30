import { expect, test } from 'vitest';
import { type Progress, pointsLeft } from './progress';
import { accessTo } from './unlock';

const passed = (...achievements: string[]) => ({ achievements });
const BRANCH = { after: 'gap', price: 2 };

test('every achievement is a point, in any scenario, until it is spent', () => {
  const results = { gap: passed('sturdy', 'timber'), river: passed('sturdy'), hill: passed() };
  expect(pointsLeft({ passed: {}, bought: {} })).toBe(0);
  expect(pointsLeft({ passed: results, bought: {} })).toBe(3);
  expect(pointsLeft({ passed: results, bought: { hill: 2 } })).toBe(1);
  expect(pointsLeft({ passed: results, bought: { hill: 2, sea: 4 } })).toBe(0);
});

test('a free scenario opens once the one before is passed', () => {
  const none = { passed: {}, bought: {} };
  expect(accessTo('gap', { after: null, price: 0 }, none)).toEqual({ state: 'open' });
  const river = { after: 'gap', price: 0 };
  expect(accessTo('river', river, none)).toEqual({ state: 'locked' });
  expect(accessTo('river', river, { passed: { gap: passed() }, bought: {} })).toEqual({
    state: 'open',
  });
});

test('a branch has to be paid for, after passing the one before', () => {
  const at = (results: Progress['passed'], bought = {}) =>
    accessTo('hill', BRANCH, { passed: results, bought });
  expect(at({})).toEqual({ state: 'locked' });
  // Points from anywhere count, but do not stand in for the main goal.
  const elsewhere = { river: passed('sturdy', 'timber') };
  expect(at(elsewhere)).toEqual({ state: 'locked' });
  expect(at({ gap: passed('sturdy') })).toEqual({ state: 'forSale', affordable: false });
  const enough = { ...elsewhere, gap: passed() };
  expect(at(enough)).toEqual({ state: 'forSale', affordable: true });
  expect(at(enough, { sea: 1 })).toEqual({ state: 'forSale', affordable: false });
  expect(at(enough, { hill: 2 })).toEqual({ state: 'open' });
});

test('what was passed stays open when the tree changes', () => {
  const progress = { passed: { hill: passed() }, bought: {} };
  expect(accessTo('hill', BRANCH, progress)).toEqual({ state: 'passed' });
});

import { expect, test } from 'vitest';
import { hinders, keptClear } from './clearances';
import type { GoalPart, Outcome } from './engine';

const [low, high] = [-9, 5].map((bottom) => ({ left: 0, right: 4, bottom, top: bottom + 3 })) as [
  { left: number; right: number; bottom: number; top: number },
  { left: number; right: number; bottom: number; top: number },
];
const goal: GoalPart[] = [
  { type: 'costsAtMost', cost: 10 },
  { type: 'keepsClear', of: 'ships', area: low },
  { type: 'keepsClear', of: 'planes', area: high },
];
const outcomes: Outcome[] = [
  { type: 'notMet', time: 0, reason: { type: 'overBudget', by: 5 } },
  { type: 'met', time: 0 },
  { type: 'notMet', time: 0, reason: { type: 'inTheWay', of: 'planes' } },
];

test('marks every area while building, and in a test only those with something in them', () => {
  const planes = { area: high, blocked: true };
  expect(keptClear(goal, outcomes, true)).toEqual([{ area: low, blocked: false }, planes]);
  expect(keptClear(goal, outcomes, false)).toEqual([planes]);
});

test('says only what the design is in the way of', () => {
  expect(hinders(outcomes)).toEqual(['planes']);
});

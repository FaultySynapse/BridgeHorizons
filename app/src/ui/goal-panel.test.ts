import { expect, test } from 'vitest';
import { describeVerdict } from './goal-panel';
import { describeAchievement } from './goal-text';

test('says nothing until there is a verdict', () => {
  const state = { goal: [{ type: 'undecided' } as const], achievements: ['missed' as const] };
  expect(describeVerdict({ verdict: 'undecided', ...state })).toBe('');
});

test('counts what a passed test earned', () => {
  const goal = [{ type: 'met', time: 8 } as const];
  const passed = { verdict: 'passed', goal } as const;
  expect(describeVerdict({ ...passed, achievements: ['earned', 'missed', 'earned'] })).toBe(
    'Passed, with 2 of 3 achievements',
  );
  expect(describeVerdict({ ...passed, achievements: [] })).toBe('Passed');
});

test('says why a test was not passed', () => {
  const reason = { type: 'vehicleFell', vehicle: 0 } as const;
  const goal = [{ type: 'met', time: 1 } as const, { type: 'notMet', time: 3, reason } as const];
  expect(describeVerdict({ verdict: 'failed', goal, achievements: ['missed'] })).toBe(
    'Not passed: The vehicle fell',
  );
});

test('says how far over budget a design is that holds', () => {
  const reason = { type: 'overBudget', by: 300 } as const;
  const goal = [{ type: 'met', time: 8 } as const, { type: 'notMet', time: 0, reason } as const];
  expect(describeVerdict({ verdict: 'failed', goal, achievements: [] })).toBe(
    'Not passed: $300 over budget',
  );
});

test('says what a bridge that holds is in the way of', () => {
  const reason = { type: 'inTheWay', of: 'ships' } as const;
  const goal = [{ type: 'met', time: 8 } as const, { type: 'notMet', time: 0, reason } as const];
  expect(describeVerdict({ verdict: 'failed', goal, achievements: [] })).toBe(
    'Not passed: The bridge is in the way of ships',
  );
});

test('describes achievements by their own numbers', () => {
  expect(describeAchievement({ type: 'costsAtMost', cost: 6000 })).toMatch(/at most \$6.?000/);
  expect(describeAchievement({ type: 'keepsClearOfFailure', margin: 0.1 })).toMatch(/90\s?%/);
  const materials = ['timber', 'concrete'] as const;
  expect(describeAchievement({ type: 'madeOnlyOf', materials: [...materials] })).toBe(
    'Use only timber and concrete',
  );
  expect(describeAchievement({ type: 'withoutJoints', joint: { type: 'bolted' } })).toBe(
    'Use no bolted joints',
  );
});

import { expect, test } from 'vitest';
import { nameAchievement } from './goal-text';

test('names an achievement in a word or two', () => {
  expect(nameAchievement({ type: 'costsAtMost', cost: 700 })).toBe('Max $700');
  expect(nameAchievement({ type: 'keepsClearOfFailure', margin: 0.1 })).toBe('Max 90% stress');
  expect(nameAchievement({ type: 'madeOnlyOf', materials: ['timber'] })).toBe('Only timber');
  expect(nameAchievement({ type: 'withoutJoints', joint: { type: 'bolted' } })).toBe('No bolts');
});

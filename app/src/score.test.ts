import { expect, test } from 'vitest';
import type { AchievementStanding, Outcome, TestReport } from './engine';
import { scoreAt, scoreOfDesign } from './score';

const report: TestReport = {
  verdict: 'passed',
  decidedAt: 8,
  goal: [{ type: 'met', time: 8 }],
  achievements: [
    { standing: 'missed', since: 0 },
    { standing: 'missed', since: 3 },
    { standing: 'earned', since: 8 },
  ],
};

test('tells only what is known by then, also after going back', () => {
  const undecided = { verdict: 'undecided', goal: [{ type: 'undecided' }] };
  const early = { ...undecided, achievements: ['missed', 'possible', 'possible'] };
  expect(scoreAt(report, 2.9)).toEqual(early);
  expect(scoreAt(report, 3)).toEqual({
    ...undecided,
    achievements: ['missed', 'missed', 'possible'],
  });
  expect(scoreAt(report, 8)).toEqual({
    verdict: 'passed',
    goal: [{ type: 'met', time: 8 }],
    achievements: ['missed', 'missed', 'earned'],
  });
  expect(scoreAt(report, 0)).toEqual(early);
});

test('a test without a verdict stays undecided', () => {
  const { decidedAt: _, ...open } = report;
  const score = scoreAt({ ...open, verdict: 'undecided', goal: [{ type: 'undecided' }] }, 99);
  expect(score.verdict).toBe('undecided');
});

test('before a test there is no verdict, also when over budget', () => {
  const over = { type: 'notMet', time: 0, reason: { type: 'overBudget', by: 5 } } as const;
  const goal: Outcome[] = [{ type: 'undecided' }, over];
  const achievements: AchievementStanding[] = ['missed'];
  expect(scoreOfDesign(goal, achievements)).toEqual({ verdict: 'undecided', goal, achievements });
});

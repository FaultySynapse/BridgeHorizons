import type { AchievementStanding, Outcome, TestReport } from './engine';

/** How the design is doing on what the scenario asks for, at one moment. */
export interface Score {
  verdict: TestReport['verdict'];
  goal: Outcome[];
  achievements: AchievementStanding[];
}

/** Before a test, only the design can tell. */
export function scoreOfDesign(goalParts: number, achievements: AchievementStanding[]): Score {
  return {
    verdict: 'undecided',
    goal: Array.from({ length: goalParts }, () => ({ type: 'undecided' })),
    achievements,
  };
}

/**
 * What was known at this moment of a test, so that playback does not give away what is still to
 * come.
 */
export function scoreAt(report: TestReport, time: number): Score {
  const { verdict, decidedAt, goal, achievements } = report;
  return {
    verdict: decidedAt !== undefined && decidedAt <= time ? verdict : 'undecided',
    goal: goal.map((outcome) =>
      outcome.type !== 'undecided' && outcome.time > time ? { type: 'undecided' } : outcome,
    ),
    achievements: achievements.map(({ standing, since }) => (since > time ? 'possible' : standing)),
  };
}

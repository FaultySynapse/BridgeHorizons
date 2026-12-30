import type { Progress } from './progress';

/** What it takes to open a scenario. */
export interface Gate {
  /** The id of the scenario to pass first, or null if there is none. */
  readonly after: string | null;
  /** The achievement points that the player needs as well. */
  readonly points: number;
}

export type Access =
  | { state: 'passed' }
  | { state: 'open' }
  /** What is still missing: a scenario to pass, and whether there are too few points. */
  | { state: 'locked'; after: string | null; needsPoints: boolean };

/** PLACEHOLDER: every achievement is worth one point, and points are not used up (#131). */
export function pointsOf(progress: Progress): number {
  return Object.values(progress).reduce((sum, { achievements }) => sum + achievements.length, 0);
}

/** Whether the player can play a scenario. One that they have passed never closes again. */
export function accessTo(scenario: string, gate: Gate, progress: Progress): Access {
  if (progress[scenario]) return { state: 'passed' };
  const after = gate.after !== null && !progress[gate.after] ? gate.after : null;
  const needsPoints = pointsOf(progress) < gate.points;
  return after !== null || needsPoints
    ? { state: 'locked', after, needsPoints }
    : { state: 'open' };
}

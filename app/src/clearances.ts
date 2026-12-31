import type { GoalPart, Outcome, Passing, Rectangle } from './engine';

/** An area where nothing may be built, and whether something is. */
export interface Kept {
  readonly area: Rectangle;
  readonly blocked: boolean;
}

/** What to mark in the view: every area while building, and otherwise only those with something in them. */
export function keptClear(
  goal: readonly GoalPart[],
  outcomes: readonly Outcome[],
  editing: boolean,
): Kept[] {
  return goal.flatMap((part, i) => {
    if (part.type !== 'keepsClear') return [];
    const blocked = outcomes[i]?.type === 'notMet';
    return editing || blocked ? [{ area: part.area, blocked }] : [];
  });
}

/** What a design is in the way of. */
export function hinders(outcomes: readonly Outcome[]): Passing[] {
  return outcomes.flatMap((outcome) =>
    outcome.type === 'notMet' && outcome.reason.type === 'inTheWay' ? [outcome.reason.of] : [],
  );
}

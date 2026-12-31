/** What the player has done in one scenario, with any of their designs. */
export interface Result {
  /** The keys of the achievements earned so far. */
  readonly achievements: readonly string[];
}

export interface Progress {
  /** The scenarios whose main goal has been met, by id. */
  readonly passed: Readonly<Record<string, Result>>;
  /** The scenarios that the player paid to open, by id, with what each cost at the time. */
  readonly bought: Readonly<Record<string, number>>;
  /** How often the player has started again from nothing. Missing if never. */
  readonly cleared?: number;
}

export const NO_PROGRESS: Progress = { passed: {}, bought: {} };

/** Adds a passed test. Nothing earned before is lost. Returns the same value if nothing is new. */
export function withPass(
  progress: Progress,
  scenario: string,
  earned: readonly string[],
): Progress {
  const { passed } = progress;
  const before = passed[scenario]?.achievements ?? [];
  const added = earned.filter((key) => !before.includes(key));
  if (passed[scenario] && added.length === 0) return progress;
  return {
    ...progress,
    passed: { ...passed, [scenario]: { achievements: [...before, ...added] } },
  };
}

/** Starts again from nothing. Whatever was there before does not come back with `combine`. */
export function withoutAny({ cleared = 0 }: Progress): Progress {
  return { ...NO_PROGRESS, cleared: cleared + 1 };
}

/** Everything that either has, except from before the other was cleared. */
export function combine(a: Progress, b: Progress): Progress {
  const [clearedA, clearedB] = [a.cleared ?? 0, b.cleared ?? 0];
  if (clearedA !== clearedB) return clearedA > clearedB ? a : b;
  const both = Object.entries(b.passed).reduce(
    (all, [scenario, { achievements }]) => withPass(all, scenario, achievements),
    a,
  );
  return { ...both, bought: { ...b.bought, ...a.bought } };
}

/**
 * The achievement points left to spend.
 *
 * PLACEHOLDER: every achievement is worth one point, in any scenario (#132).
 */
export function pointsLeft({ passed, bought }: Progress): number {
  const earned = Object.values(passed).reduce(
    (sum, { achievements }) => sum + achievements.length,
    0,
  );
  const spent = Object.values(bought).reduce((sum, price) => sum + price, 0);
  // Two tabs can spend the same points.
  return Math.max(0, earned - spent);
}

/** Reads saved progress, and skips whatever makes no sense. */
export function parseProgress(text: string | null): Progress {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return NO_PROGRESS;
  }
  if (!isRecord(saved)) return NO_PROGRESS;
  const passed = entries(saved.passed).flatMap(([scenario, result]) => {
    if (!isRecord(result) || !Array.isArray(result.achievements)) return [];
    const achievements = result.achievements.filter((key) => typeof key === 'string');
    return [[scenario, { achievements }] as const];
  });
  const bought = entries(saved.bought).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] >= 0,
  );
  const { cleared } = saved;
  return {
    passed: Object.fromEntries(passed),
    bought: Object.fromEntries(bought),
    ...(typeof cleared === 'number' && cleared > 0 && { cleared }),
  };
}

function entries(value: unknown): [string, unknown][] {
  return isRecord(value) ? Object.entries(value) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

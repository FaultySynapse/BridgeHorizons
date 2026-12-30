/** What the player has done in one scenario, with any of their designs. */
export interface Result {
  /** The keys of the achievements earned so far. */
  readonly achievements: readonly string[];
}

/** The scenarios whose main goal has been met, by id. */
export type Progress = Readonly<Record<string, Result>>;

/** Adds a passed test. Nothing earned before is lost. Returns the same value if nothing is new. */
export function withPass(
  progress: Progress,
  scenario: string,
  earned: readonly string[],
): Progress {
  const before = progress[scenario]?.achievements ?? [];
  const added = earned.filter((key) => !before.includes(key));
  if (progress[scenario] && added.length === 0) return progress;
  return { ...progress, [scenario]: { achievements: [...before, ...added] } };
}

/** Everything that either has. */
export function combine(a: Progress, b: Progress): Progress {
  return Object.entries(b).reduce(
    (all, [scenario, { achievements }]) => withPass(all, scenario, achievements),
    a,
  );
}

/** Reads saved progress, and skips whatever makes no sense. */
export function parseProgress(text: string | null): Progress {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return {};
  }
  if (!isRecord(saved)) return {};
  const results = Object.entries(saved).flatMap(([scenario, result]) => {
    if (!isRecord(result) || !Array.isArray(result.achievements)) return [];
    const achievements = result.achievements.filter((key) => typeof key === 'string');
    return [[scenario, { achievements }] as const];
  });
  return Object.fromEntries(results);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

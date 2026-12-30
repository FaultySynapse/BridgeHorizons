import { combine, type Progress, parseProgress, type Result, withPass } from './progress';

/** The 1 is the version of what is saved. */
const KEY = 'bridge-horizons.progress.1';

/**
 * The player's progress, saved on their device.
 *
 * Where nothing can be saved, as in some private windows, it lasts until the page closes.
 */
export class ProgressStore {
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  private progress: Progress;

  /** `storage` may throw, as `localStorage` does where it is blocked. */
  constructor(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = storage;
    this.progress = this.load();
  }

  get all(): Progress {
    return this.progress;
  }

  /** What the player has done in a scenario, or null if they have not passed it. */
  of(scenario: string): Result | null {
    return this.progress[scenario] ?? null;
  }

  /** Keeps a passed test. Returns whether it brought anything new. Cheap to repeat. */
  addPass(scenario: string, earned: readonly string[]): boolean {
    const next = withPass(this.progress, scenario, earned);
    if (next === this.progress) return false;
    // Another tab may have saved something since.
    this.progress = combine(next, this.load());
    try {
      this.storage().setItem(KEY, JSON.stringify(this.progress));
    } catch {
      // Full or blocked. It still counts until the page closes.
    }
    return true;
  }

  private load(): Progress {
    try {
      return parseProgress(this.storage().getItem(KEY));
    } catch {
      return {};
    }
  }
}

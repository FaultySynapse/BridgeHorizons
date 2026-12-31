import {
  combine,
  NO_PROGRESS,
  type Progress,
  parseProgress,
  type Result,
  withoutAny,
  withPass,
} from './progress';
import { accessTo, type Gate } from './unlock';

/** The 1 is the version of what is saved. */
const KEY = 'bridge-horizons.progress.1';

/**
 * The player's progress, saved on their device.
 *
 * Where nothing can be saved, as in some private windows, it only lasts until the page closes or
 * moves to another scenario.
 */
export class ProgressStore {
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  private readonly complete: (progress: Progress) => Progress;
  private progress: Progress;
  private lasting = true;

  /**
   * `storage` may throw, as `localStorage` does where it is blocked. `complete` adds what follows from
   * the rest.
   */
  constructor(
    storage: () => Pick<Storage, 'getItem' | 'setItem'>,
    complete: (progress: Progress) => Progress = (progress) => progress,
  ) {
    this.storage = storage;
    this.complete = complete;
    this.progress = this.load();
  }

  /** Whether progress outlasts the page, as far as known. */
  get lasts(): boolean {
    return this.lasting;
  }

  /** Takes in what other tabs have saved since. */
  refresh(): void {
    this.progress = this.complete(combine(this.progress, this.load()));
  }

  get all(): Progress {
    return this.progress;
  }

  /** What the player has done in a scenario, or null if they have not passed it. */
  of(scenario: string): Result | null {
    return this.progress.passed[scenario] ?? null;
  }

  /** Keeps a passed test. Returns whether it brought anything new. Cheap to repeat. */
  addPass(scenario: string, earned: readonly string[]): boolean {
    if (withPass(this.progress, scenario, earned) === this.progress) return false;
    // First, because another tab may have cleared what this one started from.
    this.refresh();
    this.progress = this.complete(withPass(this.progress, scenario, earned));
    this.save();
    return true;
  }

  /** Pays for a scenario. Returns whether that was possible. */
  buy(scenario: string, gate: Gate): boolean {
    this.refresh();
    const access = accessTo(scenario, gate, this.progress);
    if (access.state !== 'forSale' || !access.affordable) return false;
    const bought = { ...this.progress.bought, [scenario]: gate.price };
    this.progress = this.complete({ ...this.progress, bought });
    this.save();
    return true;
  }

  /** Starts again from nothing, also in other tabs. This cannot be undone. */
  clear(): void {
    this.refresh();
    this.progress = withoutAny(this.progress);
    this.save();
  }

  private save(): void {
    // Another tab may have saved something since.
    this.refresh();
    try {
      this.storage().setItem(KEY, JSON.stringify(this.progress));
      this.lasting = true;
    } catch {
      // Full or blocked. It still counts until the page closes.
      this.lasting = false;
    }
  }

  private load(): Progress {
    try {
      return this.complete(parseProgress(this.storage().getItem(KEY)));
    } catch {
      this.lasting = false;
      return NO_PROGRESS;
    }
  }
}

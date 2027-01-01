const KEY = 'bridge-horizons.grid.1';

/** One fineness of the grid, in metres. */
export interface GridLevel {
  /** While the grid follows the zoom, it is this fine once a metre is this large, in CSS pixels. */
  readonly from: number;
  /** What points snap to, and how far apart the lines are. */
  readonly step: number;
  /** How far apart the stronger lines are. */
  readonly major: number;
  /** Whether the lines lie over members, to line up what is in front of others. */
  readonly over: boolean;
}

export interface GridRules {
  /** From coarse to fine. Each step fits a whole number of times in the one before. */
  readonly levels: readonly [GridLevel, ...GridLevel[]];
  /** Lines closer together than this are left out, in CSS pixels. */
  readonly roomToSee: number;
}

/** A step that the player has fixed, in metres, or one that gets finer as the player zooms in. */
export type GridChoice = number | 'auto';

/** What the grid is like at the current zoom. */
export interface GridState {
  readonly choice: GridChoice;
  /** What points snap to, in metres. */
  readonly step: number;
  /** What to draw. Coarser than the step where its lines would blur together. */
  readonly drawn: GridLevel;
}

/** Knows how fine the grid is. What the player chose is saved on the device. */
export class GridSteps {
  private readonly rules: GridRules;
  /** Only the strong lines, for when all others would blur together. */
  private readonly farthest: GridLevel;
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  private choice: GridChoice;
  private pixelsPerMetre = 0;
  private current: GridState;
  private listener: (state: GridState) => void = () => {};

  /** `storage` may throw, as `localStorage` does where it is blocked. */
  constructor(rules: GridRules, storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    this.rules = rules;
    const [coarsest] = rules.levels;
    this.farthest = { ...coarsest, step: coarsest.major };
    this.storage = storage;
    this.choice = this.saved();
    this.current = this.work();
  }

  get state(): GridState {
    return this.current;
  }

  /** What points snap to, in metres. */
  get step(): number {
    return this.current.step;
  }

  /** Tells the listener how the grid is now, and whenever that changes. */
  listen(listener: (state: GridState) => void): void {
    this.listener = listener;
    listener(this.current);
  }

  /** The view shows a metre this large, in CSS pixels. */
  zoomTo(pixelsPerMetre: number): void {
    this.pixelsPerMetre = pixelsPerMetre;
    this.refresh();
  }

  choose(choice: GridChoice): void {
    this.choice = choice;
    try {
      this.storage().setItem(KEY, String(choice));
    } catch {
      // Full or blocked. It lasts until the page closes or moves to another scenario.
    }
    this.refresh();
  }

  private refresh(): void {
    const { current: before } = this;
    const now = this.work();
    const isSame =
      now.choice === before.choice && now.step === before.step && now.drawn === before.drawn;
    if (isSame) return;
    this.current = now;
    this.listener(now);
  }

  private work(): GridState {
    const { choice, pixelsPerMetre } = this;
    const { levels, roomToSee } = this.rules;
    const own =
      choice === 'auto'
        ? levels.findLast(({ from }) => pixelsPerMetre >= from)
        : levels.find(({ step }) => step === choice);
    const { step } = own ?? levels[0];
    const isSeen = (level: GridLevel) =>
      level.step >= step && level.step * pixelsPerMetre >= roomToSee;
    return { choice, step, drawn: levels.findLast(isSeen) ?? this.farthest };
  }

  private saved(): GridChoice {
    try {
      const saved = Number(this.storage().getItem(KEY));
      return this.rules.levels.some(({ step }) => step === saved) ? saved : 'auto';
    } catch {
      return 'auto';
    }
  }
}

export type Mode = 'build' | 'test';

export interface ModeRules {
  /** Whether the player can change the design, and the loads that stand on it. */
  readonly edit: boolean;
  /**
   * Where stress and other results come from, or null if none are shown. Test loads show with those
   * for own weight.
   */
  readonly results: 'own-weight' | 'test' | null;
}

const BUILDING: ModeRules = { edit: true, results: null };
const CHECKING: ModeRules = { edit: true, results: 'own-weight' };
const TESTING: ModeRules = { edit: false, results: 'test' };

/** The one place that knows which mode the player is in, and what it allows. */
export class Modes {
  private mode: Mode = 'build';
  private isChecking = false;
  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  get current(): Mode {
    return this.mode;
  }

  get rules(): ModeRules {
    if (this.mode === 'test') return TESTING;
    return this.isChecking ? CHECKING : BUILDING;
  }

  switchTo(mode: Mode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.onChange();
  }

  /**
   * Whether to show how the design stands under its own weight and test loads while building. The
   * mode stays the same, so this does not call `onChange`.
   */
  check(checking: boolean): void {
    this.isChecking = checking;
  }
}

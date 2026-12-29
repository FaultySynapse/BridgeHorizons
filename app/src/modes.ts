export type Mode = 'build' | 'check' | 'test';

export interface ModeRules {
  /** Whether the player can change the design. */
  readonly edit: boolean;
  /** Where stress and other results come from, or null if the mode shows none. */
  readonly results: 'own-weight' | 'test' | null;
}

const RULES: Record<Mode, ModeRules> = {
  build: { edit: true, results: null },
  // PLACEHOLDER: editing stays on in Check until v decides whether it should (#49).
  check: { edit: true, results: 'own-weight' },
  test: { edit: false, results: 'test' },
};

/** The one place that knows which mode the player is in, and what it allows. */
export class Modes {
  private mode: Mode = 'build';
  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  get current(): Mode {
    return this.mode;
  }

  get rules(): ModeRules {
    return RULES[this.mode];
  }

  switchTo(mode: Mode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.onChange();
  }
}

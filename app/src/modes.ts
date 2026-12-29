export type Mode = 'build' | 'check' | 'test';

export interface ModeRules {
  /** Whether the player can change the design. */
  readonly edit: boolean;
  /** Whether stress and other results can be shown. */
  readonly results: boolean;
}

const RULES: Record<Mode, ModeRules> = {
  build: { edit: true, results: false },
  // PLACEHOLDER: editing stays on in Check until v decides whether it should (#49).
  check: { edit: true, results: true },
  test: { edit: false, results: true },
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

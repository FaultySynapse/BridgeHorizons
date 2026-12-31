const KEY = 'bridge-horizons.dev.1';

/** Whether dev mode is on, and with `unlocked`, whether it also opens every scenario. */
export type DevState = 'off' | 'on' | 'unlocked';

/**
 * PLACEHOLDER: dev mode, for trying out the game without playing through it. Anyone can switch it
 * on for now (#212). It is saved on the device, apart from progress, which it never changes.
 */
export class DevMode {
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  private current: DevState;

  /** `storage` may throw, as `localStorage` does where it is blocked. */
  constructor(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = storage;
    this.current = this.load();
  }

  get state(): DevState {
    return this.current;
  }

  /** Whether every scenario is open, whatever the player has passed. */
  get unlocksAll(): boolean {
    return this.current === 'unlocked';
  }

  set(state: DevState): void {
    this.current = state;
    try {
      this.storage().setItem(KEY, state);
    } catch {
      // Full or blocked. It lasts until the page closes or moves to another scenario.
    }
  }

  private load(): DevState {
    try {
      const saved = this.storage().getItem(KEY);
      return saved === 'on' || saved === 'unlocked' ? saved : 'off';
    } catch {
      return 'off';
    }
  }
}

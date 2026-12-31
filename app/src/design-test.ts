import type { Engine, Structure, TestMessage, TestReport, TestSetting } from './engine';
import { TestProgress } from './test-progress';

type Part = Extract<TestMessage, { type: 'part' }>;

/** How the test of the present structure stands. */
export type TestStatus =
  | { state: 'none' }
  | { state: 'starting' }
  /** `gaveUp` once the simulation could not go on to the end. */
  | { state: 'playing'; gaveUp: boolean; report: TestReport }
  | { state: 'refused'; reason: string; member: number | null };

/**
 * PLACEHOLDER (#216): seconds after which a test that has not begun to play counts as slow. A shorter
 * wait would only flash.
 */
const PATIENCE = 1;

/** Runs a test of one structure at a time, and ends it as soon as it is no longer wanted. */
export class DesignTest {
  private readonly engine: Pick<Engine, 'test'>;
  private readonly setting: TestSetting;
  private readonly onPart: (part: Part, first: boolean) => void;
  private readonly onStatus: () => void;
  private running: { structure: Structure; stop: () => void } | null = null;
  private now: TestStatus = { state: 'none' };
  private progress: TestProgress | null = null;
  private isSlow = false;
  private patience: ReturnType<typeof setTimeout> | undefined;

  /** `onStatus` is called when the status changes by itself, and not after `show` or `stop`. */
  constructor(
    engine: Pick<Engine, 'test'>,
    setting: TestSetting,
    onPart: (part: Part, first: boolean) => void,
    onStatus: () => void,
  ) {
    this.engine = engine;
    this.setting = setting;
    this.onPart = onPart;
    this.onStatus = onStatus;
  }

  get status(): TestStatus {
    return this.now;
  }

  /**
   * About how much of the test is worked out, from 0 to 1, once the player has had to wait for it. Null
   * before that, and when there is nothing left to work out.
   */
  get slowProgress(): number | null {
    return this.isSlow ? (this.progress?.share ?? null) : null;
  }

  /** Playback has to wait for what is still being worked out. */
  holdUp(): void {
    if (this.isSlow || !this.progress) return;
    this.isSlow = true;
    this.onStatus();
  }

  /** Tests this structure, unless that is what it already does. */
  show(structure: Structure): void {
    if (this.running?.structure === structure) return;
    this.stop();
    if (structure.members.length === 0) return;
    this.now = { state: 'starting' };
    this.progress = new TestProgress(this.setting.challenge);
    this.patience = setTimeout(() => this.holdUp(), 1000 * PATIENCE);
    const stop = this.engine.test(structure, this.setting, (message) => this.receive(message));
    this.running = { structure, stop };
  }

  stop(): void {
    this.running?.stop();
    this.running = null;
    this.now = { state: 'none' };
    this.endProgress();
  }

  private endProgress(): void {
    clearTimeout(this.patience);
    this.progress = null;
    this.isSlow = false;
  }

  private receive(message: TestMessage): void {
    const before = this.now;
    if (message.type === 'refused') {
      const { reason, member } = message;
      if (before.state === 'playing') {
        // What there is of it can still be looked at, but playback must not wait for more.
        const nothing = { meshes: [], frames: [] };
        const { report } = before;
        this.receive({ type: 'part', part: nothing, report, complete: true, gaveUp: true });
        return;
      }
      this.now = { state: 'refused', reason, member };
      this.endProgress();
    } else if (message.type === 'begun') {
      this.progress?.add(message);
      if (!this.isSlow) return;
    } else {
      clearTimeout(this.patience);
      this.progress?.add(message);
      if (message.complete) this.endProgress();
      this.now = { state: 'playing', gaveUp: message.gaveUp, report: message.report };
      this.onPart(message, before.state !== 'playing');
    }
    this.onStatus();
  }
}

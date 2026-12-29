import type { Engine, Structure, TestMessage, TestReport, TestSetting } from './engine';

type Part = Extract<TestMessage, { type: 'part' }>;

/** How the test of the present structure stands. */
export type TestStatus =
  | { state: 'none' }
  | { state: 'starting' }
  /** `gaveUp` once the simulation could not go on to the end. */
  | { state: 'playing'; gaveUp: boolean; report: TestReport }
  | { state: 'refused'; reason: string; member: number | null };

/** Runs a test of one structure at a time, and ends it as soon as it is no longer wanted. */
export class DesignTest {
  private readonly engine: Pick<Engine, 'test'>;
  private readonly setting: TestSetting;
  private readonly onPart: (part: Part, first: boolean) => void;
  private readonly onStatus: () => void;
  private running: { structure: Structure; stop: () => void } | null = null;
  private now: TestStatus = { state: 'none' };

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

  /** Tests this structure, unless that is what it already does. */
  show(structure: Structure): void {
    if (this.running?.structure === structure) return;
    this.stop();
    if (structure.members.length === 0) return;
    this.now = { state: 'starting' };
    const stop = this.engine.test(structure, this.setting, (message) => this.receive(message));
    this.running = { structure, stop };
  }

  stop(): void {
    this.running?.stop();
    this.running = null;
    this.now = { state: 'none' };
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
    } else {
      this.now = { state: 'playing', gaveUp: message.gaveUp, report: message.report };
      this.onPart(message, before.state !== 'playing');
    }
    this.onStatus();
  }
}

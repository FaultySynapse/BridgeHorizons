export type Direction = 'forward' | 'backward';

/**
 * PLACEHOLDER (#216): with less than this many seconds of a test worked out ahead, playback slows down.
 * With half of it, it runs at half speed.
 */
const ENOUGH_AHEAD = 1;
/** Seconds over which the speed follows, so that it does not flicker as each part arrives. */
const EASE = 0.25;
/** Below this share of its speed, playback is clearly held up. */
const HELD_UP = 0.6;

/**
 * Where the player is in a test, and which way it is running. Times are in seconds.
 * It keeps no clock of its own: call `advance` with the time that has passed.
 */
export class Playback {
  private at = 0;
  private running: Direction | null = null;
  private last = 0;
  private complete = true;
  /** The share of its speed that it runs at. Below 1 while there is little of the test ahead. */
  private pace = 1;
  /** Test seconds per real second. */
  speed = 1;

  get time(): number {
    return this.at;
  }

  /** Null while paused. */
  get direction(): Direction | null {
    return this.running;
  }

  /** Whether it runs much slower than it should, because the test is still being worked out. */
  get isHeldUp(): boolean {
    return this.running === 'forward' && !this.complete && this.pace < HELD_UP;
  }

  /** `complete` is false while more of the test is on its way. */
  setEnd(end: number, complete: boolean): void {
    this.last = end;
    this.complete = complete;
    this.at = Math.min(this.at, end);
  }

  /** Runs that way. From the end it would run into, it starts again at the other. */
  play(direction: Direction): void {
    this.pace = this.paceWanted(direction);
    this.running = direction;
    if (direction === 'forward' && this.at >= this.last && this.complete) this.at = 0;
    if (direction === 'backward' && this.at <= 0) this.at = this.last;
  }

  pause(): void {
    this.running = null;
  }

  /** Pauses if already running that way. */
  toggle(direction: Direction): void {
    if (this.running === direction) this.pause();
    else this.play(direction);
  }

  /** Goes to a time and stays there. */
  seek(time: number): void {
    this.pause();
    this.at = Math.min(Math.max(time, 0), this.last);
  }

  /**
   * Moves on by a number of real seconds. Pauses at either end. While more of the test is on its way,
   * it slows down rather than run into the end and wait there.
   */
  advance(seconds: number): void {
    if (!this.running) return;
    const wanted = this.paceWanted(this.running);
    this.pace += (wanted - this.pace) * (1 - Math.exp(-seconds / EASE));
    const step = seconds * this.speed * this.pace;
    const next = this.at + (this.running === 'forward' ? step : -step);
    this.at = Math.min(Math.max(next, 0), this.last);
    if (next <= 0 && this.running === 'backward') this.pause();
    if (next >= this.last && this.running === 'forward' && this.complete) this.pause();
  }

  /** In slow motion, what is ahead lasts longer. */
  private paceWanted(direction: Direction): number {
    if (direction === 'backward' || this.complete) return 1;
    return Math.min(1, (this.last - this.at) / (ENOUGH_AHEAD * this.speed));
  }
}

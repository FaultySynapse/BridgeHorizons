export type Direction = 'forward' | 'backward';

/**
 * Where the player is in a test, and which way it is running. Times are in seconds.
 * It keeps no clock of its own: call `advance` with the time that has passed.
 */
export class Playback {
  private at = 0;
  private running: Direction | null = null;
  private last = 0;
  private complete = true;
  /** Test seconds per real second. */
  speed = 1;

  get time(): number {
    return this.at;
  }

  get end(): number {
    return this.last;
  }

  /** Null while paused. */
  get direction(): Direction | null {
    return this.running;
  }

  /** `complete` is false while more of the test is on its way. */
  setEnd(end: number, complete: boolean): void {
    this.last = end;
    this.complete = complete;
    this.at = Math.min(this.at, end);
  }

  /** Runs that way. From the end it would run into, it starts again at the other. */
  play(direction: Direction): void {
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

  /** Moves on by a number of real seconds. Pauses at either end, or waits for more of the test. */
  advance(seconds: number): void {
    if (!this.running) return;
    const step = seconds * this.speed;
    const next = this.at + (this.running === 'forward' ? step : -step);
    this.at = Math.min(Math.max(next, 0), this.last);
    if (next <= 0 && this.running === 'backward') this.pause();
    if (next >= this.last && this.running === 'forward' && this.complete) this.pause();
  }
}

/** How quickly the length follows. It lags behind steady growth by 2 / `QUICKNESS` seconds. */
const QUICKNESS = 5;
/** Close enough to stop, in seconds of the test. */
const SETTLED = 0.002;

/**
 * How much time a timeline spans, in seconds. The test it shows arrives in parts, and it grows with
 * them at a speed that never jumps. It keeps no clock of its own: call `advance`.
 */
export class Timeline {
  private span = 0;
  private end = 0;
  private speed = 0;
  /** While true it keeps its length, so that it does not slip away under a finger. */
  held = false;

  get length(): number {
    return this.span;
  }

  /** Whether it is still on its way to the length it should have. */
  get isGrowing(): boolean {
    return !this.held && this.span !== this.end;
  }

  /** Spans this much at once, for a new test. */
  reset(end: number): void {
    this.end = end;
    this.span = end;
    this.speed = 0;
    this.held = false;
  }

  growTo(end: number): void {
    this.end = end;
  }

  /** Moves on by a number of real seconds. It always reaches at least to `time`. */
  advance(seconds: number, time: number): void {
    if (this.held) {
      this.speed = 0;
    } else {
      // A critically damped spring, which is the fastest that does not swing past its end.
      const behind = this.span - this.end;
      const pull = (this.speed + QUICKNESS * behind) * seconds;
      const fade = Math.exp(-QUICKNESS * seconds);
      this.speed = (this.speed - QUICKNESS * pull) * fade;
      this.span = Math.min(this.end + (behind + pull) * fade, this.end);
      if (this.end - this.span < SETTLED) this.span = this.end;
    }
    this.span = Math.max(this.span, time);
  }
}

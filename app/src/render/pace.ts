/** Milliseconds between two pictures of what moves by itself. More often is not worth the battery. */
const APART = 1000 / 30;
/** Further apart than this on average, in milliseconds, the device is too slow for it. */
const SLOW = 60;
/** How many pictures it takes to tell. */
const ENOUGH = 40;
/** Longer than this counts as this, in milliseconds. */
const LONGEST = 100;
/** Anything longer than this was not the device: the page was out of sight. */
const AWAY = 2000;

/**
 * Decides when to draw the next picture of what moves around the bridge. That is only for looks, so
 * it gives up where it would get in the way of building.
 *
 * PLACEHOLDER (#17): measured by the time between frames, not on real phones.
 */
export class Pace {
  private last: number | null = null;
  private average = APART;
  private count = 0;

  /** Whether it gave up. */
  get tooSlow(): boolean {
    return this.count >= ENOUGH && this.average > SLOW;
  }

  /** Forgets when the last picture was, such as while nothing moves. */
  rest(): void {
    this.last = null;
  }

  /** How many seconds to move on at this time in milliseconds, or 0 to wait for the next frame. */
  next(now: number): number {
    if (this.last === null) {
      this.last = now;
      return 0;
    }
    const since = now - this.last;
    // Frames do not come at exact times.
    if (since < APART - 4) return 0;
    this.last = now;
    if (since > AWAY) return 0;
    this.count++;
    // One long stall, such as while something loads, does not make a device slow.
    this.average += (Math.min(since, LONGEST) - this.average) / 15;
    // Never a visible jump.
    return Math.min(since, LONGEST) / 1000;
  }
}

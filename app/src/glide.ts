/** A number that can move to a new value over a moment. Asks for frames only while it moves. */
export class Glide {
  private readonly seconds: number;
  private readonly onChange: () => void;
  private now = 0;
  private target = 0;
  private from = 0;
  private begun: number | null = null;
  private moving = false;

  /** `onChange` is called at each step of a move, and not by `set`. */
  constructor(seconds: number, onChange: () => void) {
    this.seconds = seconds;
    this.onChange = onChange;
  }

  get value(): number {
    return this.now;
  }

  /** Goes there at once, or changes where a move that has begun will end. */
  set(target: number): void {
    this.target = target;
    if (!this.moving) this.now = target;
  }

  /** Moves there from wherever it is. */
  moveTo(target: number): void {
    this.target = target;
    this.from = this.now;
    this.begun = null;
    if (this.moving) return;
    this.moving = true;
    requestAnimationFrame(this.step);
  }

  private readonly step = (time: number): void => {
    this.begun ??= time;
    const share = Math.min((time - this.begun) / 1000 / this.seconds, 1);
    // Starts and ends gently.
    const eased = share * share * (3 - 2 * share);
    this.now = share < 1 ? this.from + (this.target - this.from) * eased : this.target;
    if (share < 1) requestAnimationFrame(this.step);
    else this.moving = false;
    this.onChange();
  };
}

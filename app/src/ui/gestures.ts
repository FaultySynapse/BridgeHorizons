/** A position on screen in CSS pixels, from the top left of the view. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Whether a finger is there, which cannot be as precise as a mouse. */
  touch?: boolean;
}

export interface GestureHandlers {
  /** The pointer moved without pressing, or left. Never called for touch. */
  hover(at: ScreenPoint | null): void;
  /** A press began. Return true to take it over, so that it does not move the view. */
  grab(at: ScreenPoint): boolean;
  /**
   * A grabbed press moved, ended, or was interrupted. `moved` is false until the pointer leaves
   * the place where it went down by more than a finger wobbles.
   */
  move(at: ScreenPoint, moved: boolean): void;
  drop(at: ScreenPoint, moved: boolean): void;
  cancel(): void;
  /** A press that was not grabbed ended without moving. */
  tap(at: ScreenPoint): void;
  pan(from: ScreenPoint, to: ScreenPoint): void;
  /** Two fingers moved. `scale` is above 1 when they spread apart. */
  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void;
}

type Phase = 'idle' | 'grab' | 'tap' | 'pan' | 'pinch' | 'spent';

/** How far a press may wobble and still count as a tap, in CSS pixels. */
const WOBBLE = 8;

/**
 * Turns presses into gestures, the same way for mouse, pen and touch.
 *
 * PLACEHOLDER: one finger draws with the build tool, and otherwise selects, shapes the selected member or pans. Two
 * fingers always move the view (#27).
 */
export class Gestures {
  private readonly handlers: GestureHandlers;
  private readonly pointers = new Map<number, ScreenPoint>();
  private phase: Phase = 'idle';
  private start: ScreenPoint = { x: 0, y: 0 };
  private moved = false;

  constructor(handlers: GestureHandlers) {
    this.handlers = handlers;
  }

  /** `primary` is false for the right and middle mouse buttons, which always pan. */
  down(id: number, at: ScreenPoint, primary: boolean): void {
    this.pointers.set(id, at);
    if (this.pointers.size === 1) {
      this.start = at;
      this.moved = false;
      if (primary) this.phase = this.handlers.grab(at) ? 'grab' : 'tap';
      else this.phase = 'pan';
      return;
    }
    if (this.phase === 'grab') this.handlers.cancel();
    this.phase = this.pointers.size === 2 && this.phase !== 'spent' ? 'pinch' : 'spent';
  }

  move(id: number, at: ScreenPoint): void {
    const from = this.pointers.get(id);
    if (!from) return;
    if (this.phase === 'pinch') {
      const before = this.span();
      this.pointers.set(id, at);
      const after = this.span();
      const scale = before.length > 0 && after.length > 0 ? after.length / before.length : 1;
      this.handlers.pinch(before.centre, after.centre, scale);
      return;
    }
    this.pointers.set(id, at);
    this.moved ||= Math.hypot(at.x - this.start.x, at.y - this.start.y) > WOBBLE;
    if (this.phase === 'grab') this.handlers.move(at, this.moved);
    if (this.phase === 'pan') this.handlers.pan(from, at);
    if (this.phase === 'tap' && this.moved) {
      // Catch up with the movement that could still have been a tap.
      this.phase = 'pan';
      this.handlers.pan(this.start, at);
    }
  }

  up(id: number, at: ScreenPoint): void {
    const phase = this.release(id);
    if (phase === 'grab') this.handlers.drop(at, this.moved);
    if (phase === 'tap') this.handlers.tap(at);
  }

  interrupt(id: number): void {
    if (this.release(id) === 'grab') this.handlers.cancel();
  }

  hover(at: ScreenPoint | null): void {
    if (this.pointers.size === 0) this.handlers.hover(at);
  }

  /** Forgets a pointer and returns the phase it was part of. */
  private release(id: number): Phase | null {
    if (!this.pointers.delete(id)) return null;
    const phase = this.phase;
    // A finger left over from a pinch must not start drawing or panning.
    this.phase = this.pointers.size === 0 ? 'idle' : 'spent';
    return phase;
  }

  private span(): { centre: ScreenPoint; length: number } {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) throw new Error('A pinch needs two pointers');
    return {
      centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      length: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }
}

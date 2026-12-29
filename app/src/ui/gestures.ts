/** A position on screen in CSS pixels, from the top left of the view. */
export interface ScreenPoint {
  x: number;
  y: number;
}

export interface GestureHandlers {
  /** The pointer moved without pressing, or left. Never called for touch. */
  hover(at: ScreenPoint | null): void;
  /** A press began. Return true to take it over, so that it does not move the view. */
  grab(at: ScreenPoint): boolean;
  /** A grabbed press moved, ended, or was interrupted. */
  move(at: ScreenPoint): void;
  drop(at: ScreenPoint): void;
  cancel(): void;
  pan(from: ScreenPoint, to: ScreenPoint): void;
  /** Two fingers moved. `scale` is above 1 when they spread apart. */
  pinch(from: ScreenPoint, to: ScreenPoint, scale: number): void;
}

type Phase = 'idle' | 'grab' | 'pan' | 'pinch' | 'spent';

/**
 * Turns presses into gestures, the same way for mouse, pen and touch.
 *
 * PLACEHOLDER: one finger draws while drawing and otherwise pans. Two fingers always move the
 * view (#27).
 */
export class Gestures {
  private readonly handlers: GestureHandlers;
  private readonly pointers = new Map<number, ScreenPoint>();
  private phase: Phase = 'idle';

  constructor(handlers: GestureHandlers) {
    this.handlers = handlers;
  }

  /** `primary` is false for the right and middle mouse buttons, which always pan. */
  down(id: number, at: ScreenPoint, primary: boolean): void {
    this.pointers.set(id, at);
    if (this.pointers.size === 1) {
      this.phase = primary && this.handlers.grab(at) ? 'grab' : 'pan';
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
    if (this.phase === 'grab') this.handlers.move(at);
    if (this.phase === 'pan') this.handlers.pan(from, at);
  }

  up(id: number, at: ScreenPoint): void {
    if (this.release(id) === 'grab') this.handlers.drop(at);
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

import type { Mode } from '../modes';
import { prefersStillness } from '../stillness';

/**
 * PLACEHOLDER: v has not chosen names for the modes. The player sees them only from here. The first is
 * not called Build, because a tool is.
 */
const MODE_NAMES: Record<Mode, string> = { build: 'Design', test: 'Test' };

/** Milliseconds in which the white plate slides to the current mode. The colour of the names takes as long. */
const SLIDE = 200;

/** Buttons to move between the modes, on one sign. */
export class ModeSwitch {
  private readonly buttons = new Map<Mode, HTMLButtonElement>();
  private current: Mode | null = null;
  private sliding: Animation | null = null;

  constructor(root: HTMLElement, onSwitch: (mode: Mode) => void) {
    const group = document.createElement('div');
    group.className = 'modes sign';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Mode');
    for (const [mode, name] of Object.entries(MODE_NAMES) as [Mode, string][]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.addEventListener('click', () => onSwitch(mode));
      // A mouse press does not take focus, so that Enter still finishes a member afterwards.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      this.buttons.set(mode, button);
      group.append(button);
    }
    root.append(group);
  }

  /** Puts the keyboard on the current mode, when what it was on has gone. */
  focus(): void {
    if (this.current) this.buttons.get(this.current)?.focus();
  }

  show(current: Mode): void {
    if (current === this.current) return;
    const from = this.current && this.plateOn(this.current);
    this.current = current;
    for (const [mode, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(mode === current));
    }
    if (from && !prefersStillness()) this.slide(current, from);
  }

  /** Where the plate is now, which can be on its way. */
  private plateOn(mode: Mode): Edges | null {
    const button = this.buttons.get(mode);
    if (!button) return null;
    const { left, right } = edgesOf(button);
    const plate = getComputedStyle(button, '::before');
    return {
      left: left + Number.parseFloat(plate.left),
      right: right - Number.parseFloat(plate.right),
    };
  }

  private slide(to: Mode, from: Edges): void {
    const button = this.buttons.get(to);
    if (!button) return;
    const { left, right } = edgesOf(button);
    // Safari keeps one going on a button that no longer has the plate.
    this.sliding?.cancel();
    this.sliding = button.animate(
      [
        { left: `${from.left - left}px`, right: `${right - from.right}px` },
        { left: '0px', right: '0px' },
      ],
      { duration: SLIDE, easing: 'ease-out', pseudoElement: '::before' },
    );
  }
}

interface Edges {
  left: number;
  right: number;
}

const edgesOf = ({ offsetLeft, offsetWidth }: HTMLElement): Edges => ({
  left: offsetLeft,
  right: offsetLeft + offsetWidth,
});

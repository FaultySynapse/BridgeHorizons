import type { Mode } from '../modes';

/**
 * PLACEHOLDER: v has not chosen names for the modes. The player sees them only from here. The first is
 * not called Build, because a tool is.
 */
const MODE_NAMES: Record<Mode, string> = { build: 'Design', check: 'Check', test: 'Test' };

/** PLACEHOLDER: plain buttons to move between the modes, until the interface is designed. */
export class ModeSwitch {
  private readonly buttons = new Map<Mode, HTMLButtonElement>();

  constructor(root: HTMLElement, onSwitch: (mode: Mode) => void) {
    const group = document.createElement('div');
    group.className = 'modes';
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

  show(current: Mode): void {
    for (const [mode, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(mode === current));
    }
  }
}

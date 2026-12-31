import { button } from './elements';
import type { ScreenPoint } from './gestures';

export interface PullHandlers {
  /** Returns whether it took hold. If not, the rest of the press means nothing. */
  hold(): boolean;
  /** Where the press began, and where it is now. */
  pull(from: ScreenPoint, to: ScreenPoint): void;
  release(): void;
  cancel(): void;
  /** An arrow key was pressed: 1 is to the right or up, and -1 to the left or down. */
  step(across: number, up: number): void;
}

const ARROWS: Record<string, [across: number, up: number]> = {
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
};

/**
 * A button to press and drag from, which can go on anywhere on the screen. The arrow keys do the same
 * in steps, for players who cannot drag. `ways` tells which directions mean something.
 */
export function pullButton(
  name: string,
  help: string,
  ways: 'all' | 'up-down',
  handlers: PullHandlers,
): HTMLButtonElement {
  const element = button(name, () => {});
  element.title = `${help}, or use the arrow keys`;
  element.classList.add('pull', ways);
  let held: { pointer: number; from: ScreenPoint } | null = null;
  const placeOf = ({ clientX: x, clientY: y }: PointerEvent): ScreenPoint => ({ x, y });
  element.addEventListener('pointerdown', (event) => {
    if (held || event.button !== 0) return;
    if (!handlers.hold()) return;
    element.setPointerCapture(event.pointerId);
    held = { pointer: event.pointerId, from: placeOf(event) };
  });
  element.addEventListener('pointermove', (event) => {
    if (held?.pointer === event.pointerId) handlers.pull(held.from, placeOf(event));
  });
  const end = (then: () => void) => (event: PointerEvent) => {
    if (held?.pointer !== event.pointerId) return;
    held = null;
    then();
  };
  element.addEventListener('pointerup', end(handlers.release));
  element.addEventListener('pointercancel', end(handlers.cancel));
  // Also when the button is hidden meanwhile. After the two above, this does nothing.
  element.addEventListener('lostpointercapture', end(handlers.cancel));
  element.addEventListener('keydown', (event) => {
    const [across, up] = ARROWS[event.key] ?? [0, 0];
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (up === 0 && (across === 0 || ways === 'up-down')) return;
    event.preventDefault();
    handlers.step(across, up);
  });
  return element;
}

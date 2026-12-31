import type { Pull } from '../tools';
import { button } from './elements';
import type { ScreenPoint } from './gestures';

interface PullHandlers {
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
function pullButton(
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

/** What a drag from each of the buttons does. */
export const PULL_HINTS: Record<Pull, string> = {
  thickness: 'Drag up for thicker, down for thinner',
  arch: 'Drag up for thicker ends, down for thinner',
  move: 'Drag to move the whole member, slowly',
  'point-thickness': 'Drag up for thicker here, down for thinner',
  nudge: 'Drag to move the point, slowly',
  pattern: 'Drag to move all of it, slowly',
};

const WAYS: Record<Pull, 'all' | 'up-down'> = {
  thickness: 'up-down',
  arch: 'up-down',
  move: 'all',
  'point-thickness': 'up-down',
  nudge: 'all',
  pattern: 'all',
};

/** What buttons that are dragged from do. Each call tells which of them it is about. */
export interface PullActions {
  /** Returns whether it took hold. */
  hold(pull: Pull): boolean;
  pull(pull: Pull, from: ScreenPoint, to: ScreenPoint): void;
  release(pull: Pull): void;
  /** The press was interrupted, so nothing changes. */
  letGo(pull: Pull): void;
  /** An arrow key was pressed on it: 1 is to the right or up, and -1 to the left or down. */
  step(pull: Pull, across: number, up: number): void;
}

/** The button for one of the ways to change a member by dragging. */
export function pullButtonFor(kind: Pull, name: string, actions: PullActions): HTMLButtonElement {
  const ways = WAYS[kind];
  return pullButton(name, PULL_HINTS[kind], ways, {
    hold: () => actions.hold(kind),
    pull: (from, to) => actions.pull(kind, from, to),
    release: () => actions.release(kind),
    cancel: () => actions.letGo(kind),
    step: (across, up) => actions.step(kind, across, up),
  });
}

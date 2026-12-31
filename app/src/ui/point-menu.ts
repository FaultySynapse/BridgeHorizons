import { button } from './elements';
import { formatLength } from './format';
import type { ScreenPoint } from './gestures';
import { icon } from './icons';
import { type PullActions, pullButtonFor } from './pull-button';

export interface PointMenuState {
  /** Where the point is on screen, in CSS pixels. */
  at: ScreenPoint;
  /** Its height in metres. */
  height: number;
  canRemove: boolean;
}

export interface PointMenuActions extends PullActions {
  /** `direction` is 1 for thicker and -1 for thinner. */
  changePointHeight(direction: 1 | -1): void;
  removePoint(): void;
}

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** From the middle of the point to the menu, so that a fingertip still fits on the point. */
const GAP = 36;
/** From the sides of the free part of the screen, and from what is above and below that. */
const SIDE = 8;
const EDGE = 4;

/**
 * The top left of a menu of this size: above the point, or below it where that has no room. With room
 * for neither it gets nearer to the point, but stays off the other controls.
 */
export function placeMenu(at: ScreenPoint, size: { width: number; height: number }, free: Box) {
  const farthest = Math.max(free.left + SIDE, free.right - SIDE - size.width);
  const x = Math.min(Math.max(at.x - size.width / 2, free.left + SIDE), farthest);
  const [highest, lowest] = [free.top + EDGE, free.bottom - EDGE - size.height];
  const [above, below] = [at.y - GAP - size.height, at.y + GAP];
  if (above >= highest) return { x, y: above };
  if (below <= lowest) return { x, y: below };
  const isRoomier = lowest - at.y > at.y - size.height - highest;
  return { x, y: isRoomier ? Math.max(highest, lowest) : highest };
}

/** Changes only the selected point. It floats next to that. */
export class PointMenu {
  private readonly menu = document.createElement('div');
  private readonly height: HTMLButtonElement;
  private readonly output = document.createElement('output');
  private readonly words = document.createElement('span');
  private readonly value = document.createTextNode('');
  private readonly remove: HTMLButtonElement;
  private readonly free: () => Box;

  /** `free` tells which part of the screen has no other controls. */
  constructor(root: HTMLElement, actions: PointMenuActions, free: () => Box) {
    this.free = free;
    this.menu.className = 'toolbar panel point-menu';
    this.menu.setAttribute('role', 'group');
    this.menu.setAttribute('aria-label', 'Point');
    this.menu.hidden = true;
    this.words.className = 'spoken';
    this.words.textContent = 'Point height ';
    this.output.className = 'heights';
    this.output.append(this.words, this.value);
    this.height = pullButtonFor('point-thickness', '', actions);
    this.height.append(this.output, icon('up-down'));
    const move = pullButtonFor('nudge', '', actions);
    move.setAttribute('aria-label', 'Move point');
    move.append(icon('move'));
    this.remove = button('', actions.removePoint, 'Delete point');
    this.remove.title = 'Delete point';
    this.remove.append(icon('bin'));
    this.menu.append(
      button('−', () => actions.changePointHeight(-1), 'Thinner here'),
      this.height,
      button('+', () => actions.changePointHeight(1), 'Thicker here'),
      move,
      this.remove,
    );
    root.prepend(this.menu);
  }

  update(state: PointMenuState | null): void {
    this.menu.hidden = !state;
    if (!state) return;
    this.value.data = formatLength(state.height);
    // Not every browser takes the name from an output.
    this.height.setAttribute('aria-label', `Point height ${this.value.data}`);
    this.remove.disabled = !state.canRemove;
    const { offsetWidth: width, offsetHeight: height } = this.menu;
    const { x, y } = placeMenu(state.at, { width, height }, this.free());
    this.menu.style.setProperty('--x', `${x}px`);
    this.menu.style.setProperty('--y', `${y}px`);
  }
}

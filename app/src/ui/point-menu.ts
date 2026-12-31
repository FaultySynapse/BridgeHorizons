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
  /** Whether one of the buttons is held. It then stays under the pointer. */
  held: boolean;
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

/** The part of the screen where the menu can be. */
export interface Room extends Pick<Box, 'left' | 'right' | 'bottom'> {
  /** Panels along the top. They need not reach from side to side. */
  readonly panels: readonly Box[];
}

/** From the middle of the point to the menu, so that a fingertip still fits on the point. */
const GAP = 36;
/** From the sides of the screen, and from what is above and below. */
const SIDE = 8;
const EDGE = 4;
/** Within how many milliseconds a second press belongs to the first. */
const DOUBLE_PRESS = 400;

/**
 * The top left of a menu of this size: above the point, or below it where that has no room. With room
 * for neither it gets nearer to the point, but stays off the other controls.
 */
export function placeMenu(at: ScreenPoint, size: { width: number; height: number }, room: Room) {
  const farthest = Math.max(room.left + SIDE, room.right - SIDE - size.width);
  const x = Math.min(Math.max(at.x - size.width / 2, room.left + SIDE), farthest);
  const inTheWay = room.panels.filter(({ left, right }) => left < x + size.width && right > x);
  const highest = Math.max(0, ...inTheWay.map(({ bottom }) => bottom)) + EDGE;
  const lowest = Math.max(highest, room.bottom - EDGE - size.height);
  const [above, below] = [at.y - GAP - size.height, at.y + GAP];
  if (above >= highest) return { x, y: Math.min(above, lowest) };
  if (below <= lowest) return { x, y: Math.max(below, highest) };
  const isRoomier = lowest - at.y > at.y - size.height - highest;
  return { x, y: isRoomier ? lowest : highest };
}

/** Changes only the selected point. It floats next to that. */
export class PointMenu {
  private readonly menu = document.createElement('div');
  private readonly height: HTMLButtonElement;
  private readonly output = document.createElement('output');
  private readonly words = document.createElement('span');
  private readonly value = document.createTextNode('');
  private readonly remove: HTMLButtonElement;
  private readonly root: HTMLElement;
  private readonly room: () => Room;
  private readonly passFocus: () => void;
  /** Where the point was when the menu was put next to it. */
  private placed: ScreenPoint | null = null;

  /**
   * `room` tells what is free of other controls. `passFocus` is called when the menu goes while one of
   * its buttons has the focus, which would be lost.
   */
  constructor(
    root: HTMLElement,
    actions: PointMenuActions,
    room: () => Room,
    passFocus: () => void,
  ) {
    this.root = root;
    this.room = room;
    this.passFocus = passFocus;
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
    this.remove = button(
      '',
      () => {
        this.catchSecondPress();
        actions.removePoint();
      },
      'Delete point',
    );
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

  get hasFocus(): boolean {
    return this.menu.contains(document.activeElement);
  }

  update(state: PointMenuState | null): void {
    const losesFocus = !state && this.hasFocus;
    this.menu.hidden = !state;
    if (losesFocus) this.passFocus();
    if (!state) {
      this.placed = null;
      return;
    }
    const { at } = state;
    this.value.data = formatLength(state.height);
    // Not every browser takes the name from an output.
    this.height.setAttribute('aria-label', `Point height ${this.value.data}`);
    this.remove.disabled = !state.canRemove;
    if (state.held && this.placed?.x === at.x && this.placed.y === at.y) return;
    this.placed = at;
    const { offsetWidth: width, offsetHeight: height } = this.menu;
    const { x, y } = placeMenu(at, { width, height }, this.room());
    this.menu.style.setProperty('--x', `${x}px`);
    this.menu.style.setProperty('--y', `${y}px`);
  }

  /** The menu goes at the first press, so the second of a double press would mean the view under it. */
  private catchSecondPress(): void {
    const { left, top, width, height } = this.menu.getBoundingClientRect();
    const shield = document.createElement('div');
    shield.className = 'press-shield';
    Object.assign(shield.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    this.root.append(shield);
    setTimeout(() => shield.remove(), DOUBLE_PRESS);
  }
}

import { button } from './elements';
import { formatLength } from './format';
import type { ScreenPoint } from './gestures';
import { icon } from './icons';
import { shieldFrom } from './press-shield';
import { type PullActions, pullButtonFor } from './pull-button';

export interface PointMenuState {
  /** Where the point is on screen, in CSS pixels. */
  at: ScreenPoint;
  /** Where the member runs on screen, which the menu keeps off. */
  line: readonly ScreenPoint[];
  /** Its height in metres. */
  height: number;
  canRemove: boolean;
  /** Whether its height can change too. */
  canThicken: boolean;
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

/**
 * The top left of a menu of this size next to the point: above, below or beside it, wherever it covers
 * least of the member, which runs along `line`. With room for none of these it gets nearer to the point,
 * but stays off the other controls. A `current` place that is still good is kept, so that the menu stays
 * under the finger.
 */
export function placeMenu(
  at: ScreenPoint,
  { width, height }: { width: number; height: number },
  room: Room,
  line: readonly ScreenPoint[] = [],
  current: ScreenPoint | null = null,
): ScreenPoint {
  const [first, last] = [room.left + SIDE, room.right - SIDE - width];
  const x = Math.max(first, Math.min(at.x - width / 2, last));
  const highestAt = (x: number) => {
    const inTheWay = room.panels.filter(({ left, right }) => left < x + width && right > x);
    return Math.max(0, ...inTheWay.map(({ bottom }) => bottom)) + EDGE;
  };
  const highest = highestAt(x);
  const lowest = Math.max(highest, room.bottom - EDGE - height);
  const beside = (x: number) => ({
    x,
    y: Math.max(highestAt(x), Math.min(at.y - height / 2, room.bottom - EDGE - height)),
  });
  const covered = ({ x, y }: ScreenPoint) =>
    lengthWithin(line, { left: x, right: x + width, top: y, bottom: y + height });
  const isFree = (place: ScreenPoint) => {
    const isInside = place.x >= first && place.x <= last;
    return isInside && place.y >= highestAt(place.x) && place.y <= lowest;
  };
  if (current && isFree(current)) return current;
  const places = [
    { x, y: Math.min(at.y - GAP - height, lowest) },
    { x, y: Math.max(at.y + GAP, highest) },
    beside(at.x + GAP),
    beside(at.x - GAP - width),
  ].filter(isFree);
  if (places.length > 0) {
    // The first of those that are equally good.
    return places.reduce((best, place) => (covered(place) < covered(best) - 1 ? place : best));
  }
  const isRoomier = lowest - at.y > at.y - height - highest;
  return { x, y: isRoomier ? lowest : highest };
}

/** How much of a line of straight pieces lies in a box. */
function lengthWithin(line: readonly ScreenPoint[], box: Box): number {
  let total = 0;
  for (const [i, a] of line.entries()) {
    const b = line[i + 1];
    if (!b) break;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    let [from, to] = [0, 1];
    for (const [start, step, low, high] of [
      [a.x, dx, box.left, box.right],
      [a.y, dy, box.top, box.bottom],
    ] as const) {
      if (step === 0) {
        if (start < low || start > high) to = -1;
        continue;
      }
      const [p, q] = [(low - start) / step, (high - start) / step];
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    }
    total += Math.max(0, to - from) * Math.hypot(dx, dy);
  }
  return total;
}

/** Changes only the selected point. It floats next to that. */
export class PointMenu {
  private readonly menu = document.createElement('div');
  private readonly height: HTMLButtonElement;
  private readonly output = document.createElement('output');
  private readonly words = document.createElement('span');
  private readonly value = document.createTextNode('');
  private readonly remove: HTMLButtonElement;
  private readonly move: HTMLButtonElement;
  /** All that changes its height. */
  private readonly heights: HTMLButtonElement[];
  private readonly room: () => Room;
  private readonly passFocus: () => void;
  /** Where the point was when the menu was put next to it, and where the menu went. */
  private placed: { at: ScreenPoint; menu: ScreenPoint } | null = null;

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
    this.move = pullButtonFor('nudge', '', actions);
    this.move.setAttribute('aria-label', 'Move point');
    this.move.append(icon('move'));
    this.remove = button(
      '',
      () => {
        // The menu goes at the first press.
        shieldFrom(root, this.menu);
        actions.removePoint();
      },
      'Delete point',
    );
    this.remove.title = 'Delete point';
    this.remove.append(icon('bin'));
    this.heights = [
      button('−', () => actions.changePointHeight(-1), 'Thinner here'),
      this.height,
      button('+', () => actions.changePointHeight(1), 'Thicker here'),
    ];
    this.menu.append(...this.heights, this.move, this.remove);
    root.prepend(this.menu);
  }

  get hasFocus(): boolean {
    return this.menu.contains(document.activeElement);
  }

  /** Moves the keys to it. Returns whether it is there. */
  focus(): boolean {
    if (!this.menu.hidden) (this.height.hidden ? this.move : this.height).focus();
    return !this.menu.hidden;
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
    for (const element of this.heights) element.hidden = !state.canThicken;
    const { placed } = this;
    const isStill = placed?.at.x === at.x && placed.at.y === at.y;
    if (state.held && isStill) return;
    const { offsetWidth: width, offsetHeight: height } = this.menu;
    const current = isStill ? placed.menu : null;
    const menu = placeMenu(at, { width, height }, this.room(), state.line, current);
    this.placed = { at, menu };
    const { x, y } = menu;
    this.menu.style.setProperty('--x', `${x}px`);
    this.menu.style.setProperty('--y', `${y}px`);
  }
}

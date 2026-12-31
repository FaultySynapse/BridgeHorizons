import type { MemberArea, Point } from '../engine';
import type { ScreenPoint } from './gestures';
import { placeBeside } from './place-beside';
import { shieldFrom } from './press-shield';
import { sketchAreas } from './sketch-areas';

/** One thing to choose. */
export interface ChoiceRow {
  name: string;
  detail: string;
  /** What to fill in the small picture. A point is a dot. */
  areas: readonly MemberArea[];
  point: Point | null;
  /** Whether it is switched on, for a list that switches things. */
  pressed?: boolean;
}

export interface ChoiceListState {
  /** The place on the view that was pressed. */
  at: ScreenPoint;
  rows: readonly ChoiceRow[];
  /** The index of the one that is lit up, or null. */
  lit: number | null;
  /** What the small pictures show: all the areas around a place, and how many metres across. */
  around: { areas: readonly MemberArea[]; centre: Point; width: number };
}

export interface ChoiceListActions {
  /** The player points at one, or at none. */
  light(index: number | null): void;
  choose(index: number): void;
}

/** Keeps the list clear of the place that was pressed, in CSS pixels. */
const CLEARANCE = 28;

/** How far a finger may wobble before it slides, in CSS pixels. Browsers allow a little more. */
const WOBBLE = 8;

/** Within how many milliseconds a click can still come from a slide. */
const SLIDE_CLICK = 100;

/**
 * A short list beside a place, of what a press there could mean. A finger can slide over it to light
 * up each, and picks where it lifts.
 */
export class ChoiceList {
  private readonly list = document.createElement('div');
  private readonly header: HTMLElement;
  private readonly dock: HTMLElement;
  private readonly actions: ChoiceListActions;
  private readonly root: HTMLElement;
  private readonly passFocus: () => void;
  private at: ScreenPoint = { x: 0, y: 0 };
  private rows: readonly HTMLButtonElement[] = [];
  /** What the list is drawn from, to tell whether it has to be drawn again. */
  private shown = '';
  /** The finger or button that went down on the list, where, and whether it slid from there. */
  private press: {
    readonly pointer: number;
    readonly row: number | null;
    readonly from: ScreenPoint;
    slid: boolean;
  } | null = null;
  /** When a slide last picked a row. Some browsers let a short one end with a click too. */
  private slidAt = Number.NEGATIVE_INFINITY;

  /**
   * It keeps between the header and the dock where it can. `passFocus` is called when the list goes
   * while one of its rows has the focus, which would be lost.
   */
  constructor(
    root: HTMLElement,
    header: HTMLElement,
    dock: HTMLElement,
    actions: ChoiceListActions,
    passFocus: () => void,
  ) {
    this.header = header;
    this.dock = dock;
    this.actions = actions;
    this.root = root;
    this.passFocus = passFocus;
    this.list.className = 'choices panel';
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', 'What to pick here');
    this.list.hidden = true;
    root.append(this.list);
    this.listen();
  }

  show(state: ChoiceListState | null): void {
    const { list } = this;
    if (!state) {
      const losesFocus = list.contains(document.activeElement);
      list.hidden = true;
      this.shown = '';
      this.press = null;
      if (losesFocus) this.passFocus();
      return;
    }
    const { at, rows, lit } = state;
    const shown = JSON.stringify([at, rows.map(({ name, detail }) => [name, detail])]);
    if (shown !== this.shown) this.fill(state);
    this.shown = shown;
    for (const [index, row] of this.rows.entries()) row.classList.toggle('lit', index === lit);
  }

  /** Call when the controls around it have changed size. It stays under a finger that is on it. */
  refit(): void {
    if (!this.list.hidden && !this.press) this.place(this.at);
  }

  private fill({ at, rows, around }: ChoiceListState): void {
    // Changes in place where it can, so that the keys stay where they are.
    if (rows.length !== this.rows.length) {
      this.rows = rows.map(() => this.newRow());
      this.list.replaceChildren(...this.rows);
    }
    for (const [index, { name, detail, areas, point, pressed }] of rows.entries()) {
      const row = this.rows[index];
      if (!row) continue;
      const [title, more] = [document.createElement('b'), document.createElement('small')];
      title.textContent = name;
      more.textContent = detail;
      const words = document.createElement('span');
      words.append(title, more);
      row.innerHTML = sketchAreas(areas, point, around);
      row.append(words);
      row.setAttribute('aria-label', `${name}, ${detail}`);
      if (pressed === undefined) row.removeAttribute('aria-pressed');
      else row.setAttribute('aria-pressed', String(pressed));
    }
    this.place(at);
  }

  private newRow(): HTMLButtonElement {
    const row = document.createElement('button');
    row.type = 'button';
    row.addEventListener('focus', () => this.actions.light(this.rows.indexOf(row)));
    row.addEventListener('blur', () => this.actions.light(null));
    return row;
  }

  private place(at: ScreenPoint): void {
    const { list } = this;
    this.at = at;
    const scrollTop = list.hidden ? 0 : list.scrollTop;
    list.hidden = false;
    list.style.maxHeight = '';
    list.classList.remove('scrolls');
    const size = { width: list.offsetWidth, height: list.offsetHeight };
    const screen = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const { bottom: top } = this.header.getBoundingClientRect();
    const { top: bottom } = this.dock.getBoundingClientRect();
    // Rather over the header than over the controls.
    const rooms = [{ ...screen, top, bottom }, { ...screen, bottom }, screen];
    const place = placeBeside(at, size, rooms, CLEARANCE);
    list.style.left = `${place.left}px`;
    list.style.top = `${place.top}px`;
    list.style.maxHeight = `${place.height}px`;
    // Measuring it took it back to the top.
    list.scrollTop = scrollTop;
    // Then a finger has to move the list, so it cannot slide over it to pick.
    list.classList.toggle('scrolls', place.height < size.height);
  }

  private listen(): void {
    const { list, actions } = this;
    // The list takes no focus from a press, like other buttons.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('contextmenu', (event) => event.preventDefault());
    list.addEventListener('pointerdown', (event) => {
      const row = this.rowAt(event);
      const from = { x: event.clientX, y: event.clientY };
      this.press = { pointer: event.pointerId, row, from, slid: false };
      actions.light(row);
    });
    list.addEventListener('pointermove', (event) => {
      const { press } = this;
      if (press && event.pointerId !== press.pointer) return;
      const row = this.rowAt(event);
      if (press) {
        const { x, y } = press.from;
        press.slid ||=
          row !== press.row || Math.hypot(event.clientX - x, event.clientY - y) > WOBBLE;
      }
      actions.light(row);
    });
    list.addEventListener('pointerleave', () => {
      if (!this.press) actions.light(null);
    });
    // On the window, because a mouse can be let go of outside the list.
    window.addEventListener('pointerup', (event) => {
      const { press } = this;
      if (event.pointerId !== press?.pointer) return;
      this.press = null;
      const row = this.rowAt(event);
      if (event.pointerType === 'touch' || row === null) actions.light(null);
      // One that stays in place ends with a click. So does a mouse that comes back to its row.
      const isClick = event.pointerType === 'mouse' ? row === press.row : !press.slid;
      if (row === null || isClick) return;
      this.slidAt = event.timeStamp;
      this.choose(row);
    });
    // Such as when the finger turns out to scroll the list.
    window.addEventListener('pointercancel', (event) => {
      if (event.pointerId !== this.press?.pointer) return;
      this.press = null;
      actions.light(null);
    });
    list.addEventListener('click', (event) => {
      const row = this.rows.findIndex((row) => row.contains(event.target as Node));
      const isOfSlide = event.detail > 0 && event.timeStamp - this.slidAt < SLIDE_CLICK;
      if (row !== -1 && !isOfSlide) this.choose(row);
    });
  }

  private choose(row: number): void {
    const dropShield = shieldFrom(this.root, this.list);
    this.actions.choose(row);
    // One that stays open takes more presses.
    if (!this.list.hidden) dropShield();
  }

  /** The row under a pointer, wherever it was pressed first. */
  private rowAt({ clientX, clientY }: PointerEvent): number | null {
    const under = document.elementFromPoint(clientX, clientY);
    const index = this.rows.findIndex((row) => row.contains(under));
    return index === -1 ? null : index;
  }
}

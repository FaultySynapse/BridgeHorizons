import type { MemberArea, Point } from '../engine';
import type { ScreenPoint } from './gestures';
import { placeBeside } from './place-beside';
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

/**
 * A short list beside a place, of what a press there could mean. A finger can slide over it to light
 * up each, and picks where it lifts.
 */
export class ChoiceList {
  private readonly list = document.createElement('div');
  private readonly header: HTMLElement;
  private readonly dock: HTMLElement;
  private readonly actions: ChoiceListActions;
  private rows: readonly HTMLButtonElement[] = [];
  /** What the list is drawn from, to tell whether it has to be drawn again. */
  private shown = '';
  /** The finger or button that went down on the list. */
  private pointer: number | null = null;
  /** Whether the click that is about to follow has been dealt with. */
  private handled = false;

  /** It keeps between the header and the dock where it can. */
  constructor(
    root: HTMLElement,
    header: HTMLElement,
    dock: HTMLElement,
    actions: ChoiceListActions,
  ) {
    this.header = header;
    this.dock = dock;
    this.actions = actions;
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
      list.hidden = true;
      this.shown = '';
      this.pointer = null;
      return;
    }
    const { at, rows, lit } = state;
    const shown = JSON.stringify([at, rows.map(({ name, detail }) => [name, detail])]);
    if (shown !== this.shown) this.fill(state);
    this.shown = shown;
    for (const [index, row] of this.rows.entries()) row.classList.toggle('lit', index === lit);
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
    list.hidden = false;
    list.style.maxHeight = '';
    list.classList.remove('scrolls');
    const size = { width: list.offsetWidth, height: list.offsetHeight };
    const screen = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const { bottom: top } = this.header.getBoundingClientRect();
    const { top: bottom } = this.dock.getBoundingClientRect();
    const place = placeBeside(at, size, [{ ...screen, top, bottom }, screen], CLEARANCE);
    list.style.left = `${place.left}px`;
    list.style.top = `${place.top}px`;
    list.style.maxHeight = `${place.height}px`;
    // Then a finger has to move the list, so it cannot slide over it to pick.
    list.classList.toggle('scrolls', place.height < size.height);
  }

  private listen(): void {
    const { list, actions } = this;
    // The list takes no focus from a press, like other buttons.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('contextmenu', (event) => event.preventDefault());
    list.addEventListener('pointerdown', (event) => {
      this.pointer = event.pointerId;
      this.handled = false;
      actions.light(this.rowAt(event));
    });
    list.addEventListener('pointermove', (event) => {
      if (this.pointer === null || event.pointerId === this.pointer)
        actions.light(this.rowAt(event));
    });
    list.addEventListener('pointerup', (event) => {
      if (event.pointerId !== this.pointer) return;
      this.pointer = null;
      this.handled = true;
      const index = this.rowAt(event);
      if (event.pointerType === 'touch') actions.light(null);
      if (index !== null) actions.choose(index);
    });
    // Such as when the finger turns out to scroll the list.
    list.addEventListener('pointercancel', () => {
      this.pointer = null;
      actions.light(null);
    });
    list.addEventListener('pointerleave', () => {
      if (this.pointer === null) actions.light(null);
    });
    // From the keys or a screen reader. Every other click follows a press that was dealt with.
    list.addEventListener('click', (event) => {
      const isHandled = this.handled;
      this.handled = false;
      const index = this.rows.findIndex((row) => row.contains(event.target as Node));
      if (!isHandled && index !== -1) actions.choose(index);
    });
  }

  /** The row under a pointer, wherever it was pressed first. */
  private rowAt({ clientX, clientY }: PointerEvent): number | null {
    const under = document.elementFromPoint(clientX, clientY);
    const index = this.rows.findIndex((row) => row.contains(under));
    return index === -1 ? null : index;
  }
}

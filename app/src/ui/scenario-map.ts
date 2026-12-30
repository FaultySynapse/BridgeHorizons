import type { Access } from '../progress';

/** One scenario in the tree. */
export interface MapEntry {
  id: string;
  name: string;
  access: Access;
  /** The name of the scenario to pass first, if there is one. */
  afterName: string | null;
  /** The achievement points that it costs. */
  price: number;
  /** How many of its achievements the player has, and how many there are. */
  earned: number;
  total: number;
  /** Whether the player is in it now. */
  current: boolean;
  /** Where a press on it goes. */
  href: string;
  /** Those that it leads to. */
  next: MapEntry[];
}

/** PLACEHOLDER: the tree of scenarios as a plain list, until the interface is designed. */
export class ScenarioMap {
  private readonly dialog = document.createElement('dialog');
  private readonly points = document.createElement('p');
  private readonly tree = document.createElement('div');

  private readonly onBuy: (id: string) => void;

  /** `onBuy` is called when the player pays to open a scenario. Show the outcome with `update`. */
  constructor(root: HTMLElement, onBuy: (id: string) => void) {
    this.onBuy = onBuy;
    this.dialog.className = 'map';
    this.dialog.setAttribute('aria-label', 'Scenarios');
    const heading = document.createElement('h2');
    heading.textContent = 'Scenarios';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.dialog.close());
    // Keys must not reach the design behind it.
    this.dialog.addEventListener('keydown', (event) => event.stopPropagation());
    this.dialog.append(heading, this.points, this.tree, close);
    root.append(this.dialog);
  }

  open(): void {
    this.dialog.showModal();
  }

  /**
   * `points` are those left to spend. `lasts` is whether progress is still there after moving to
   * another scenario.
   */
  update(points: number, first: MapEntry, lasts: boolean): void {
    const warning = lasts ? '' : '. This browser does not let the game save them';
    this.points.textContent = `You have ${describePoints(points)} to spend${warning}`;
    this.tree.replaceChildren(this.list([first]));
  }

  private list(entries: MapEntry[]): HTMLUListElement {
    const element = document.createElement('ul');
    element.append(...entries.map((entry) => this.item(entry)));
    return element;
  }

  private item(entry: MapEntry): HTMLLIElement {
    const { id, name, access, price, current, href, next } = entry;
    const element = document.createElement('li');
    const isLink = (access.state === 'open' || access.state === 'passed') && !current;
    const box = document.createElement(isLink ? 'a' : 'div');
    if (box instanceof HTMLAnchorElement) box.href = href;
    if (current) box.setAttribute('aria-current', 'true');
    box.className = 'stage';
    box.setAttribute('data-state', access.state);
    const title = document.createElement('strong');
    title.textContent = name;
    const note = document.createElement('span');
    note.textContent = `${current ? 'You are here. ' : ''}${describeAccess(entry)}`;
    box.append(title, note);
    if (access.state === 'forSale' && access.affordable) {
      const buy = document.createElement('button');
      buy.type = 'button';
      buy.textContent = `Open for ${describePoints(price)}`;
      buy.addEventListener('click', () => {
        this.onBuy(id);
        // The button is gone. Keys go on from what it opened.
        this.tree.querySelector<HTMLElement>(`a[href="${CSS.escape(href)}"]`)?.focus();
      });
      box.append(buy);
    }
    element.append(box);
    if (next.length > 0) element.append(this.list(next));
    return element;
  }
}

/** Whether a scenario is open, and if not, what it takes. */
export function describeAccess(entry: MapEntry): string {
  const { access, afterName, price, earned, total } = entry;
  switch (access.state) {
    case 'passed':
      return `Passed, with ${earned} of ${total} achievements`;
    case 'open':
      return 'Not passed yet';
    case 'forSale':
      return access.affordable ? 'Ready to open' : `Locked. Costs ${describePoints(price)}`;
    case 'locked': {
      const costs = price > 0 ? `, then pay ${describePoints(price)}` : '';
      return `Locked. Pass ${afterName}${costs}`;
    }
  }
}

export function describePoints(points: number): string {
  return `${points} achievement ${points === 1 ? 'point' : 'points'}`;
}

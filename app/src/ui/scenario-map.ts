import type { Access } from '../progress';

/** One scenario in the tree. */
export interface MapEntry {
  id: string;
  name: string;
  access: Access;
  /** The name of the scenario to pass first, if there is one. */
  afterName: string | null;
  /** The achievement points that it takes. */
  points: number;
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

  constructor(root: HTMLElement) {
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

  /** `lasts` is whether progress is still there after moving to another scenario. */
  open(points: number, first: MapEntry, lasts: boolean): void {
    const warning = lasts ? '' : '. This browser does not let the game save them';
    this.points.textContent = `You have ${describePoints(points)}${warning}`;
    this.tree.replaceChildren(list([first]));
    this.dialog.showModal();
  }
}

/** Whether a scenario is open, and if not, what it takes. */
export function describeAccess({ access, afterName, points, earned, total }: MapEntry): string {
  if (access.state === 'open') return 'Not passed yet';
  if (access.state === 'passed') return `Passed, with ${earned} of ${total} achievements`;
  const needs = [
    ...(access.after !== null ? [`Pass ${afterName}`] : []),
    ...(access.needsPoints ? [`Earn ${describePoints(points)}`] : []),
  ];
  return `Locked. ${needs.join('. ')}`;
}

function describePoints(points: number): string {
  return `${points} achievement ${points === 1 ? 'point' : 'points'}`;
}

function list(entries: MapEntry[]): HTMLUListElement {
  const element = document.createElement('ul');
  element.append(...entries.map(item));
  return element;
}

function item(entry: MapEntry): HTMLLIElement {
  const element = document.createElement('li');
  const isLink = entry.access.state !== 'locked' && !entry.current;
  const box = document.createElement(isLink ? 'a' : 'div');
  if (box instanceof HTMLAnchorElement) box.href = entry.href;
  if (entry.current) box.setAttribute('aria-current', 'true');
  box.className = 'stage';
  box.setAttribute('data-state', entry.access.state);
  const name = document.createElement('strong');
  name.textContent = entry.name;
  const note = document.createElement('span');
  note.textContent = `${entry.current ? 'You are here. ' : ''}${describeAccess(entry)}`;
  box.append(name, note);
  element.append(box);
  if (entry.next.length > 0) element.append(list(entry.next));
  return element;
}

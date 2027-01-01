import type { Backdrop } from '../backdrop';
import type { DevState } from '../dev-mode';
import type { Achievement, Rectangle, Route, Site, Vehicle } from '../engine';
import type { Access } from '../progress';
import type { VehicleLook } from '../vehicle-look';
import { ConfirmDialog } from './confirm-dialog';
import { scrollByRightDrag } from './drag-scroll';
import { describeAchievement, nameAchievement } from './goal-text';
import { type IconName, icon } from './icons';
import { medal, setEarned } from './medal';
import { sketchSite } from './site-sketch';
import { type Link, skipLink } from './skip-link';

/** One scenario in the tree. */
export interface MapEntry {
  id: string;
  name: string;
  branch: 'tutorial' | 'town' | 'waterways' | 'highlands';
  access: Access;
  /** The name of the scenario to pass first, if there is one. */
  afterName: string | null;
  /** The achievement points that it costs. */
  price: number;
  /** What is optional in it, and whether the player has it. */
  achievements: { what: Achievement; earned: boolean }[];
  /** What its picture shows. */
  site: Site;
  route: Route;
  vehicle: Vehicle;
  vehicleLook: VehicleLook;
  backdrop: Backdrop;
  /** Whether it only teaches something. All of those are shown together, apart from the roads. */
  isLesson: boolean;
  /** Where nothing may be built. */
  clear: Rectangle[];
  /** Whether the player is in it now. */
  current: boolean;
  /** Where a press on it goes. */
  href: string;
  /** Those that it leads to. */
  next: MapEntry[];
}

/** What the map shows. */
export interface MapState {
  points: number;
  starts: MapEntry[];
  pastLessons: Link | null;
  lasts: boolean;
  dev: DevState;
  hasAll: boolean;
}

/** What the map calls each part of the tree, except the lessons, which have a board of their own. */
const BRANCHES: Partial<Record<MapEntry['branch'], string>> = {
  town: 'Town',
  waterways: 'Waterways',
  highlands: 'Highlands',
};

const STATE_ICONS: Record<Access['state'], IconName> = {
  passed: 'check',
  open: 'arrow',
  forSale: 'star',
  locked: 'lock',
};

/**
 * The tree of scenarios as places on a map that fills the screen, with roads between them. A road is
 * built once the scenario that it leads to is open.
 */
export class ScenarioMap {
  private readonly dialog = document.createElement('dialog');
  private readonly points = document.createElement('p');
  private readonly warning = document.createElement('p');
  private readonly tree = document.createElement('div');

  private readonly devButton = document.createElement('button');
  private readonly unlockButton = document.createElement('button');
  private readonly offerButton = document.createElement('button');
  private readonly clearButton = document.createElement('button');
  private dev: DevState = 'off';

  private readonly onBuy: (id: string) => void;

  /**
   * `onBuy` is called when the player pays to open a scenario, `onDev` when they change dev mode,
   * `onOfferAll` when they want all tools where they are, and `onClear` once they are sure that they want
   * to lose all progress. Show the outcome with `update`.
   */
  constructor(
    root: HTMLElement,
    onBuy: (id: string) => void,
    onDev: (state: DevState) => void,
    onOfferAll: () => void,
    onClear: () => void,
  ) {
    this.onBuy = onBuy;
    this.dialog.className = 'map';
    this.dialog.setAttribute('aria-label', 'Scenarios');
    const heading = document.createElement('h2');
    heading.textContent = 'Scenarios';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sign-button';
    close.append(icon('close'), 'Close');
    close.addEventListener('click', () => this.dialog.close());
    this.points.className = 'points';
    this.warning.className = 'warning';
    this.warning.textContent = 'This browser does not let the game save them';
    const header = document.createElement('header');
    header.className = 'sign';
    header.append(heading, this.points, close, this.warning);
    this.tree.className = 'tree';
    this.tree.setAttribute('role', 'region');
    this.tree.setAttribute('aria-label', 'Map');
    // The keys that scroll work from the start, also when nothing on the map can be pressed.
    this.tree.tabIndex = 0;
    this.tree.autofocus = true;
    scrollByRightDrag(this.tree);
    // The browser only brings the name into view, not the box around it.
    this.tree.addEventListener('focusin', ({ target }) => {
      if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
      target.closest('.stage')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    // PLACEHOLDER: in reach of every player for now (#212).
    const footer = document.createElement('footer');
    for (const button of [this.devButton, this.unlockButton, this.offerButton, this.clearButton]) {
      button.type = 'button';
      button.className = 'sign-button';
      footer.append(button);
    }
    this.devButton.addEventListener('click', () => onDev(this.dev === 'off' ? 'on' : 'off'));
    this.unlockButton.addEventListener('click', () =>
      onDev(this.dev === 'unlocked' ? 'on' : 'unlocked'),
    );
    this.offerButton.textContent = 'All tools here';
    this.offerButton.addEventListener('click', onOfferAll);
    this.clearButton.textContent = 'Clear progress';
    const sure = new ConfirmDialog(
      this.dialog,
      {
        title: 'Clear all progress?',
        text: 'Every pass, medal and point is lost, and scenarios lock again. Your bridges stay. This cannot be undone.',
        yes: 'Clear it all',
        no: 'Keep it',
      },
      onClear,
    );
    this.clearButton.addEventListener('click', () => sure.open());
    // Keys must not reach the design behind it.
    this.dialog.addEventListener('keydown', (event) => event.stopPropagation());
    this.dialog.append(header, this.tree, footer);
    root.append(this.dialog);
  }

  open(): void {
    this.dialog.showModal();
    this.tree
      .querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  }

  /**
   * `points` are those left to spend, `starts` the scenarios that come after no other, and `pastLessons`
   * where skipping the lessons leads. `lasts` is whether progress is still there after moving to another
   * scenario, and `hasAll` whether the player can use everything where they are.
   */
  update({ points, starts, pastLessons, lasts, dev, hasAll }: MapState): void {
    const count = document.createElement('b');
    count.append(icon('star'), String(points));
    this.points.replaceChildren(count, ` achievement ${noun(points)} to spend`);
    this.warning.hidden = lasts;
    this.dev = dev;
    this.devButton.textContent = dev === 'off' ? 'Dev mode' : 'Leave dev mode';
    this.unlockButton.hidden = dev === 'off';
    this.clearButton.hidden = dev === 'off';
    this.offerButton.hidden = dev === 'off' || hasAll;
    this.unlockButton.textContent = dev === 'unlocked' ? 'Lock again' : 'Unlock all';
    const lessons = starts.filter(({ isLesson }) => isLesson);
    this.tree.replaceChildren(
      ...(lessons.length > 0 ? [this.tutorial(lessons, pastLessons)] : []),
      this.list(starts.filter(({ isLesson }) => !isLesson)),
    );
  }

  /** All of the lessons, close together because nothing leads from one to another. */
  private tutorial(lessons: MapEntry[], past: Link | null): HTMLElement {
    const element = document.createElement('section');
    element.className = 'tutorial';
    element.setAttribute('aria-label', 'Tutorial');
    const heading = document.createElement('header');
    heading.className = 'sign';
    const name = document.createElement('h3');
    name.textContent = 'Tutorial';
    const note = document.createElement('p');
    note.textContent = 'Optional. One tool at a time, in any order.';
    heading.append(name, note);
    if (past) heading.append(skipLink(past));
    const list = listElement();
    list.append(
      ...lessons.map((lesson) => {
        const item = document.createElement('li');
        item.append(this.stage(lesson));
        return item;
      }),
    );
    element.append(heading, list);
    return element;
  }

  /** `from` is the branch that they come after, if any. */
  private list(entries: MapEntry[], from?: MapEntry['branch']): HTMLUListElement {
    const element = listElement();
    element.append(...entries.map((entry, i) => this.item(entry, entries.slice(i + 1), from)));
    return element;
  }

  /** `later` are those that the same scenario leads to, further on. */
  private item(entry: MapEntry, later: MapEntry[], from?: MapEntry['branch']): HTMLLIElement {
    const element = document.createElement('li');
    element.className = 'place';
    const starts = entry.branch !== from;
    if (starts) element.setAttribute('data-branch', entry.branch);
    if (entry.afterName !== null) {
      element.classList.add('next');
      element.append(road('to', isOpen(entry)));
    }
    if (later.length > 0) element.append(road('past', later.some(isOpen)));
    element.append(this.stage(entry, starts ? BRANCHES[entry.branch] : undefined));
    if (entry.next.length > 0) element.append(this.list(entry.next, entry.branch));
    return element;
  }

  /** `branch` is the name of the one that starts here. */
  private stage(entry: MapEntry, branch?: string): HTMLElement {
    const { id, name, access, price, achievements, current, href } = entry;
    const box = document.createElement('div');
    box.className = 'stage';
    box.setAttribute('data-state', access.state);
    if (current) box.setAttribute('aria-current', 'true');

    const picture = document.createElement('div');
    picture.className = 'picture';
    const { site, route, vehicle, vehicleLook, backdrop, clear } = entry;
    picture.innerHTML = sketchSite(site, route, vehicle, vehicleLook, backdrop, clear);
    if (branch) {
      const label = document.createElement('span');
      label.className = 'branch';
      label.textContent = branch;
      picture.append(label);
    }
    if (current) {
      const here = document.createElement('span');
      here.className = 'here';
      here.append(icon('pin'), 'You are here');
      picture.append(here);
    }

    const title = document.createElement('strong');
    title.className = 'sign';
    // The link covers the whole box, but is only called by its name.
    const link = document.createElement(isOpen(entry) && !current ? 'a' : 'span');
    if (link instanceof HTMLAnchorElement) link.href = href;
    link.textContent = name;
    title.append(icon(STATE_ICONS[access.state]), link);

    const note = document.createElement('p');
    note.textContent = describeAccess(entry);
    box.append(picture, title, note);
    if (access.state === 'forSale' && access.affordable) {
      const buy = document.createElement('button');
      buy.type = 'button';
      buy.className = 'sign-button';
      buy.textContent = `Open for ${describePoints(price)}`;
      buy.addEventListener('click', () => {
        this.onBuy(id);
        // The button is gone. Keys go on from what it opened, which the way past the lessons may lead to too.
        this.tree.querySelector<HTMLElement>(`.stage a[href="${CSS.escape(href)}"]`)?.focus();
      });
      box.append(buy);
    }
    if (achievements.length > 0) {
      const tokens = listElement();
      tokens.className = 'tokens';
      tokens.setAttribute('aria-label', 'Achievements');
      tokens.append(...achievements.map(({ what, earned }) => token(what, earned)));
      box.append(tokens);
    }
    return box;
  }
}

/** Safari does not call it a list without its bullets, unless told to. */
function listElement(): HTMLUListElement {
  const element = document.createElement('ul');
  element.setAttribute('role', 'list');
  return element;
}

/** A medal, or the empty place for one. */
function token(what: Achievement, earned: boolean): HTMLLIElement {
  const element = document.createElement('li');
  element.className = 'token';
  element.title = describeAchievement(what);
  const disc = medal(what);
  setEarned(disc, earned);
  const short = document.createElement('span');
  short.setAttribute('aria-hidden', 'true');
  short.textContent = nameAchievement(what);
  const full = document.createElement('span');
  full.className = 'spoken';
  full.textContent = `${describeAchievement(what)}, ${earned ? 'earned' : 'not earned'}`;
  element.append(disc, short, full);
  return element;
}

function road(way: 'to' | 'past', built: boolean): HTMLElement {
  const element = document.createElement('i');
  element.className = `way ${way}`;
  element.toggleAttribute('data-built', built);
  return element;
}

function isOpen({ access: { state } }: MapEntry): boolean {
  return state === 'open' || state === 'passed';
}

/** Whether a scenario is open, and if not, what it takes. */
export function describeAccess(entry: MapEntry): string {
  const { access, afterName, price, achievements } = entry;
  switch (access.state) {
    case 'passed': {
      if (achievements.length === 0) return 'Passed';
      const earned = achievements.filter((achievement) => achievement.earned).length;
      return `Passed, with ${earned} of ${achievements.length} achievements`;
    }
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
  return `${points} achievement ${noun(points)}`;
}

function noun(points: number): string {
  return points === 1 ? 'point' : 'points';
}

import type { Achievement, AchievementStanding, GoalPart, Outcome } from '../engine';
import type { Drawers } from './drawers';
import { button } from './elements';
import { describeAchievement, describeFailure, describeGoal } from './goal-text';
import { icon } from './icons';
import { medal, setEarned } from './medal';

export interface GoalState {
  verdict: 'undecided' | 'passed' | 'failed';
  goal: Outcome[];
  achievements: AchievementStanding[];
}

/** What the player has done here before, with any design. */
export interface Kept {
  passed: boolean;
  /** One for each achievement, in the same order. */
  achievements: readonly boolean[];
}

type Mark = 'open' | 'done' | 'missed';

/** Each mark has a shape of its own, so that colour is not needed to tell them apart. */
const MARKS: Record<Mark, { sign: string; name: string }> = {
  open: { sign: '○', name: 'open' },
  done: { sign: '✓', name: 'done' },
  missed: { sign: '✕', name: 'missed' },
};

const STANDING_MARKS: Record<AchievementStanding, Mark> = {
  possible: 'open',
  earned: 'done',
  missed: 'missed',
};

/**
 * A list of what the scenario asks for, folded away behind a button, and a line
 * with the verdict of a test.
 */
export class GoalPanel {
  /** Says whether the player has met the main goal, with any design. */
  private readonly goalHeading: HTMLElement;
  private readonly goalParts: HTMLLIElement[];
  private readonly achievements: HTMLLIElement[];
  private readonly verdict = document.createElement('p');
  /** Leads on after a pass. */
  private readonly next = document.createElement('a');
  private shown = '';

  /**
   * The list goes in `root`, the button in `header`, and the verdict in `dock`. `drawers` opens it. `name` is that of the
   * scenario, and `onScenarios` is called when the player wants to see the others.
   */
  constructor(
    root: HTMLElement,
    header: HTMLElement,
    dock: HTMLElement,
    drawers: Drawers,
    name: string,
    goal: readonly GoalPart[],
    achievements: readonly Achievement[],
    onScenarios: () => void,
  ) {
    const list = document.createElement('section');
    list.className = 'goals';
    list.id = 'goals';
    list.setAttribute('aria-label', 'Goals');
    this.goalParts = goal.map(describeGoal).map(item);
    this.achievements = achievements.map((what) => {
      const element = item(describeAchievement(what));
      element.prepend(medal(what));
      return element;
    });
    const title = document.createElement('div');
    title.className = 'scenario sign';
    const others = document.createElement('button');
    others.type = 'button';
    others.className = 'sign-button';
    others.append(icon('map'), 'Scenarios');
    others.addEventListener('click', onScenarios);
    title.append(name, others);
    const [heading, parts] = group('Goal', this.goalParts);
    heading.append(document.createElement('b'));
    this.goalHeading = heading;
    list.append(title, heading, parts);
    if (achievements.length > 0) list.append(...group('Achievements', this.achievements));

    const open = button('Goals', () => {});
    open.className = 'goals-button panel';
    drawers.add(open, list);
    header.append(open);
    root.append(list);

    this.next.className = 'sign-button';
    this.verdict.className = 'verdict sign';
    this.verdict.setAttribute('role', 'status');
    dock.append(this.verdict);
  }

  /** Points out what the player already has, whatever becomes of the present design. */
  showKept({ passed, achievements }: Kept): void {
    tag(this.goalHeading, passed ? 'Passed' : '');
    achievements.forEach((earned, i) => {
      const element = this.achievements[i];
      const token = element?.querySelector('.medal');
      if (token) setEarned(token, earned);
      tag(element, earned ? 'Earned' : '');
    });
  }

  /** Cheap to call for every frame of a test. `next` is where to go on once it is passed. */
  update(state: GoalState, next: { name: string; href: string } | null = null): void {
    const key = JSON.stringify([state, next]);
    if (key === this.shown) return;
    this.shown = key;
    state.goal.forEach((outcome, i) => {
      mark(this.goalParts[i], markOf(outcome));
    });
    state.achievements.forEach((standing, i) => {
      mark(this.achievements[i], STANDING_MARKS[standing]);
    });
    this.verdict.textContent = describeVerdict(state);
    if (state.verdict === 'passed' && next) {
      this.next.href = next.href;
      this.next.replaceChildren(icon('arrow'), next.name);
      this.next.setAttribute('aria-label', `Next: ${next.name}`);
      this.verdict.append(' ', this.next);
    }
    this.verdict.setAttribute('data-verdict', state.verdict);
  }
}

/** One line on how the test went, or nothing while that is open. */
export function describeVerdict({ verdict, goal, achievements }: GoalState): string {
  if (verdict === 'undecided') return '';
  if (verdict === 'failed') {
    const reasons = goal.flatMap((o) => (o.type === 'notMet' ? [describeFailure(o.reason)] : []));
    return `Not passed: ${reasons.join('. ')}`;
  }
  if (achievements.length === 0) return 'Passed';
  const earned = achievements.filter((standing) => standing === 'earned').length;
  return `Passed, with ${earned} of ${achievements.length} achievements`;
}

function markOf(outcome: Outcome): Mark {
  if (outcome.type === 'undecided') return 'open';
  return outcome.type === 'met' ? 'done' : 'missed';
}

function mark(item: HTMLLIElement | undefined, to: Mark): void {
  if (!item) return;
  item.setAttribute('data-mark', to);
  const sign = item.querySelector('.mark');
  if (!sign) return;
  sign.textContent = MARKS[to].sign;
  sign.setAttribute('aria-label', MARKS[to].name);
}

function tag(item: HTMLElement | undefined, text: string): void {
  const element = item?.querySelector('b');
  if (element) element.textContent = text;
}

function item(text: string): HTMLLIElement {
  const element = document.createElement('li');
  const sign = document.createElement('i');
  sign.className = 'mark';
  sign.setAttribute('role', 'img');
  const words = document.createElement('span');
  words.textContent = text;
  element.append(sign, words, document.createElement('b'));
  mark(element, 'open');
  return element;
}

function group(title: string, items: HTMLElement[]): [heading: HTMLElement, list: HTMLElement] {
  const heading = document.createElement('h2');
  heading.textContent = title;
  const list = document.createElement('ul');
  list.append(...items);
  return [heading, list];
}

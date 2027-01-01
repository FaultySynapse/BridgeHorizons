import { accessTo, type Progress } from './progress';
import { clearancesOf, type Scenario, type Stage } from './scenarios';
import { ALWAYS, EVERYTHING, type Offer } from './skill';
import { describePoints, type MapEntry } from './ui/scenario-map';
import type { Link } from './ui/skip-link';

type Tree = readonly [Stage, ...Stage[]];

/** The part of the page's address that names the scenario. */
const PARAMETER = 'scenario';

/**
 * The scenario that the address asks for, or else the one that was played last. If that is still locked or
 * not known, the first that is open and not passed yet, or else the first of all. Lessons no longer count
 * for that once the player has passed anything else. Here and below, `unlocksAll` is whether every scenario
 * is open anyway.
 */
export function scenarioAt(
  search: string,
  last: string | null,
  tree: Tree,
  progress: Progress,
  unlocksAll = false,
): Scenario {
  const id = new URLSearchParams(search).get(PARAMETER) ?? last;
  const stage = tree.find(({ scenario }) => scenario.id === id);
  if (stage && isOpen(stage, progress, unlocksAll)) return stage.scenario;
  const isPastLessons = tree.some(
    ({ scenario }) => !scenario.lesson && progress.passed[scenario.id],
  );
  const left = tree.find(
    (each) =>
      !(isPastLessons && each.scenario.lesson) &&
      accessTo(each.scenario.id, each, progress, unlocksAll).state === 'open',
  );
  return (left ?? tree[0]).scenario;
}

/**
 * What the player can open now and could not before, by name, with the price if there is one. Not what is
 * passed by now.
 */
export function newlyOpen(
  tree: Tree,
  before: Progress,
  now: Progress,
  unlocksAll = false,
): string[] {
  if (unlocksAll) return [];
  return tree
    .filter(
      (stage) => canOpen(stage, now) && !canOpen(stage, before) && !now.passed[stage.scenario.id],
    )
    .map(({ scenario: { id, name }, ...gate }) =>
      accessTo(id, gate, now).state === 'forSale'
        ? `${name} (for ${describePoints(gate.price)})`
        : name,
    );
}

/**
 * What the player can use in a scenario: everything, except in a lesson, which leaves out what would
 * distract from what it is about.
 */
export function offerIn({ lesson }: Scenario): Offer {
  return lesson ? new Set([...ALWAYS, ...lesson.offers]) : EVERYTHING;
}

/**
 * The scenario to go on with after this one: the first that it leads to, is open and is not passed yet.
 * After a lesson that is the next one that is not passed, and after the last what skipping them leads to.
 */
export function nextAfter(
  { id, lesson }: Scenario,
  tree: Tree,
  progress: Progress,
  unlocksAll = false,
): Link | null {
  const isLeft = (stage: Stage) =>
    accessTo(stage.scenario.id, stage, progress, unlocksAll).state === 'open';
  if (!lesson) {
    const next = tree.find((stage) => stage.after === id && isLeft(stage));
    return next ? linkTo(next.scenario) : null;
  }
  const later = tree.slice(tree.findIndex(({ scenario }) => scenario.id === id) + 1);
  const next = later.find((stage) => stage.scenario.lesson && isLeft(stage));
  return next ? linkTo(next.scenario) : pastLessons(tree, progress, unlocksAll);
}

/** Where a player goes who skips the lessons: the first scenario after them that is left to pass. */
export function pastLessons(tree: Tree, progress: Progress, unlocksAll = false): Link | null {
  const levels = tree.filter(({ scenario }) => !scenario.lesson);
  const left = levels.find(
    (each) => accessTo(each.scenario.id, each, progress, unlocksAll).state === 'open',
  );
  const level = left ?? levels[0];
  return level ? linkTo(level.scenario) : null;
}

const linkTo = (scenario: Scenario): Link => ({ name: scenario.name, href: hrefOf(scenario) });

const hrefOf = ({ id }: Scenario) => `?${new URLSearchParams({ [PARAMETER]: id })}`;

/** The tree as the player sees it: each scenario that comes after no other, with all that it leads to. */
export function mapOf(
  tree: Tree,
  progress: Progress,
  current: Scenario,
  unlocksAll = false,
): MapEntry[] {
  const entry = (stage: Stage): MapEntry => {
    const { scenario, branch, after, price } = stage;
    const { id, name, site, task, vehicleLook, backdrop, achievements } = scenario;
    const earned = progress.passed[id]?.achievements ?? [];
    return {
      id,
      name,
      branch,
      access: accessTo(id, stage, progress, unlocksAll),
      afterName: tree.find((other) => other.scenario.id === after)?.scenario.name ?? null,
      price,
      achievements: Object.entries(achievements).map(([key, what]) => ({
        what,
        earned: earned.includes(key),
      })),
      site,
      route: task.route,
      vehicle: task.vehicle,
      vehicleLook,
      backdrop,
      clear: clearancesOf(task.goal).map(({ area }) => area),
      current: scenario === current,
      href: hrefOf(scenario),
      isLesson: scenario.lesson !== undefined,
      next: tree.filter((other) => other.after === id).map(entry),
    };
  };
  return tree.filter(({ after }) => after === null).map(entry);
}

function isOpen(stage: Stage, progress: Progress, unlocksAll = false): boolean {
  const { state } = accessTo(stage.scenario.id, stage, progress, unlocksAll);
  return state === 'open' || state === 'passed';
}

function canOpen(stage: Stage, progress: Progress): boolean {
  const access = accessTo(stage.scenario.id, stage, progress);
  return access.state === 'forSale' ? access.affordable : isOpen(stage, progress);
}

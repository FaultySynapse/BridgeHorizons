import { accessTo, type Progress } from './progress';
import { clearancesOf, type Scenario, type Stage } from './scenarios';
import { EVERYTHING, type Offer } from './skill';
import { describePoints, type MapEntry } from './ui/scenario-map';

type Tree = readonly [Stage, ...Stage[]];

/** The part of the page's address that names the scenario. */
const PARAMETER = 'scenario';

/**
 * The scenario that the address asks for, or else the one that was played last. If that is still locked or
 * not known, the first that is open and not passed yet, or else the first of all. Here and below,
 * `unlocksAll` is whether every scenario is open anyway.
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
  const left = tree.find(
    (each) => accessTo(each.scenario.id, each, progress, unlocksAll).state === 'open',
  );
  return (left ?? tree[0]).scenario;
}

/**
 * What the player can open now and could not before, by name, with the price if there is one. Not what is
 * passed or skipped by now.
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
 * Progress in which every lesson before what the player has passed or bought counts as passed. So a new
 * lesson never holds up those who are past it.
 *
 * Who passed something without the lessons before it played before there were any, or in dev mode. What
 * came after it was open to them, so the lessons that are there now count too.
 */
export function withLessons(tree: Tree, progress: Progress): Progress {
  const passed = { ...progress.passed };
  const stageOf = (id: string | null) => tree.find(({ scenario }) => scenario.id === id);
  for (const id of [...Object.keys(passed), ...Object.keys(progress.bought)]) {
    let before = stageOf(stageOf(id)?.after ?? null);
    let skipped = false;
    for (; before; before = stageOf(before.after)) {
      const { scenario } = before;
      if (!scenario.lesson || passed[scenario.id]) continue;
      passed[scenario.id] = { achievements: [] };
      skipped = true;
    }
    if (!skipped || !progress.passed[id]) continue;
    for (const { scenario, after } of tree) {
      if (after === id && scenario.lesson) passed[scenario.id] ??= { achievements: [] };
    }
  }
  const isSame = Object.keys(passed).length === Object.keys(progress.passed).length;
  return isSame ? progress : { ...progress, passed };
}

/**
 * What the player can use in a scenario: in a lesson only what it is about, and in a challenge what it
 * brings and all that they have learned. `unlocksAll` offers everything in challenges.
 */
export function offerIn(
  { id, lesson }: Scenario,
  tree: Tree,
  progress: Progress,
  unlocksAll = false,
): Offer {
  if (lesson) return new Set(lesson.offers);
  if (unlocksAll) return EVERYTHING;
  const known = tree.filter(({ scenario }) => scenario.id === id || progress.passed[scenario.id]);
  return new Set(
    known.flatMap(({ scenario, brings = [] }) => [...(scenario.lesson?.offers ?? []), ...brings]),
  );
}

/**
 * The scenario to go on with after this one: the first that it leads to, is open and is not passed yet.
 * It goes on past lessons that are passed or skipped.
 */
export function nextAfter(
  { id }: Scenario,
  tree: Tree,
  progress: Progress,
  unlocksAll = false,
): { name: string; href: string } | null {
  const next = tree.find(
    (stage) =>
      stage.after === id &&
      accessTo(stage.scenario.id, stage, progress, unlocksAll).state === 'open',
  );
  if (next) return { name: next.scenario.name, href: hrefOf(next.scenario) };
  for (const { scenario, after } of tree) {
    if (after !== id || !scenario.lesson || !progress.passed[scenario.id]) continue;
    const later = nextAfter(scenario, tree, progress, unlocksAll);
    if (later) return later;
  }
  return null;
}

const hrefOf = ({ id }: Scenario) => `?${new URLSearchParams({ [PARAMETER]: id })}`;

/** The tree as the player sees it, from its first scenario on. */
export function mapOf(
  tree: Tree,
  progress: Progress,
  current: Scenario,
  unlocksAll = false,
): MapEntry {
  const entry = (stage: Stage): MapEntry => {
    const { scenario, after, price } = stage;
    const { id, name, site, task, vehicleLook, backdrop, achievements } = scenario;
    const earned = progress.passed[id]?.achievements ?? [];
    return {
      id,
      name,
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
  return entry(tree[0]);
}

function isOpen(stage: Stage, progress: Progress, unlocksAll = false): boolean {
  const { state } = accessTo(stage.scenario.id, stage, progress, unlocksAll);
  return state === 'open' || state === 'passed';
}

function canOpen(stage: Stage, progress: Progress): boolean {
  const access = accessTo(stage.scenario.id, stage, progress);
  return access.state === 'forSale' ? access.affordable : isOpen(stage, progress);
}

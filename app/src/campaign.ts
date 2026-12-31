import { accessTo, type Progress } from './progress';
import { clearancesOf, type Scenario, type Stage } from './scenarios';
import { describePoints, type MapEntry } from './ui/scenario-map';

type Tree = readonly [Stage, ...Stage[]];

/** The part of the page's address that names the scenario. */
const PARAMETER = 'scenario';

/**
 * The scenario that the address asks for, or else the one that was played last. The first if that is
 * still locked or not known. Here and below, `unlocksAll` is whether every scenario is open anyway.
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
  return stage && isOpen(stage, progress, unlocksAll) ? stage.scenario : tree[0].scenario;
}

/** What the player can open now and could not before, by name, with the price if there is one. */
export function newlyOpen(
  tree: Tree,
  before: Progress,
  now: Progress,
  unlocksAll = false,
): string[] {
  if (unlocksAll) return [];
  return tree
    .filter((stage) => canOpen(stage, now) && !canOpen(stage, before))
    .map(({ scenario: { id, name }, ...gate }) =>
      accessTo(id, gate, now).state === 'forSale'
        ? `${name} (for ${describePoints(gate.price)})`
        : name,
    );
}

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
      href: `?${new URLSearchParams({ [PARAMETER]: id })}`,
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

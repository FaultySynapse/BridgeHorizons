import { accessTo, type Progress } from './progress';
import type { Scenario, Stage } from './scenarios';
import type { MapEntry } from './ui/scenario-map';

type Tree = readonly [Stage, ...Stage[]];

/** The part of the page's address that names the scenario. */
const PARAMETER = 'scenario';

/** The scenario that the address asks for, or the first if there is none or it is still locked. */
export function scenarioAt(search: string, tree: Tree, progress: Progress): Scenario {
  const id = new URLSearchParams(search).get(PARAMETER);
  const stage = tree.find(({ scenario }) => scenario.id === id);
  return stage && isOpen(stage, progress) ? stage.scenario : tree[0].scenario;
}

/** The names of the scenarios that are open now and were not before. */
export function newlyOpen(tree: Tree, before: Progress, now: Progress): string[] {
  return tree
    .filter((stage) => isOpen(stage, now) && !isOpen(stage, before))
    .map(({ scenario }) => scenario.name);
}

/** The tree as the player sees it, from its first scenario on. */
export function mapOf(tree: Tree, progress: Progress, current: Scenario): MapEntry {
  const entry = (stage: Stage): MapEntry => {
    const { scenario, after, points } = stage;
    const { id, name, achievements } = scenario;
    const keys = Object.keys(achievements);
    return {
      id,
      name,
      access: accessTo(id, stage, progress),
      afterName: tree.find((other) => other.scenario.id === after)?.scenario.name ?? null,
      points,
      earned: keys.filter((key) => progress[id]?.achievements.includes(key)).length,
      total: keys.length,
      current: scenario === current,
      href: `?${new URLSearchParams({ [PARAMETER]: id })}`,
      next: tree.filter((other) => other.after === id).map(entry),
    };
  };
  return entry(tree[0]);
}

function isOpen(stage: Stage, progress: Progress): boolean {
  return accessTo(stage.scenario.id, stage, progress).state !== 'locked';
}

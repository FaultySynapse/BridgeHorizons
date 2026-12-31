import { expect, test } from 'vitest';
import { mapOf, newlyOpen, scenarioAt } from './campaign';
import type { Progress } from './progress';
import type { Stage } from './scenarios';
import { TREE } from './scenarios';

const stage = (id: string, after: string | null, price: number): Stage => ({
  scenario: { ...TREE[0].scenario, id, name: id.toUpperCase() },
  after,
  price,
});
const tree = [
  stage('gap', null, 0),
  stage('river', 'gap', 0),
  stage('sea', 'river', 0),
  stage('hill', 'gap', 2),
] as const;
const none = { passed: {}, bought: {} };
/** The first scenario passed with these achievements. */
const gapWith = (...achievements: string[]) => ({ passed: { gap: { achievements } }, bought: {} });

test('the address picks the scenario, unless it is locked or unknown', () => {
  const at = (search: string, progress: Progress = none) =>
    scenarioAt(search, null, tree, progress).id;
  expect(at('')).toBe('gap');
  expect(at('?scenario=moon')).toBe('gap');
  expect(at('?scenario=river')).toBe('gap');
  expect(at('?scenario=river', gapWith())).toBe('river');
  const sea = { achievements: [] };
  expect(at('?scenario=sea', { passed: { sea }, bought: {} })).toBe('sea');
  // It can be bought, but has not been.
  expect(at('?scenario=hill', gapWith('thrifty', 'sturdy'))).toBe('gap');
  expect(at('?scenario=hill', { ...gapWith('thrifty', 'sturdy'), bought: { hill: 2 } })).toBe(
    'hill',
  );
});

test('without an address, the player goes on where they were', () => {
  const at = (search: string, last: string) => scenarioAt(search, last, tree, gapWith()).id;
  expect(at('', 'river')).toBe('river');
  expect(at('?scenario=gap', 'river')).toBe('gap');
  expect(at('', 'hill')).toBe('gap');
});

test('tells what a pass lets the player open', () => {
  expect(newlyOpen(tree, none, gapWith())).toEqual(['RIVER']);
  const rich = gapWith('thrifty', 'sturdy');
  const branch = 'HILL (for 2 achievement points)';
  expect(newlyOpen(tree, none, rich)).toEqual(['RIVER', branch]);
  expect(newlyOpen(tree, gapWith('sturdy'), rich)).toEqual([branch]);
  expect(newlyOpen(tree, gapWith('sturdy'), { ...rich, bought: { hill: 2 } })).toEqual(['HILL']);
  expect(newlyOpen(tree, gapWith(), gapWith('sturdy'))).toEqual([]);
});

test('unlocking everything opens each scenario, without passing or buying any', () => {
  const at = (id: string) => scenarioAt(`?scenario=${id}`, null, tree, none, true).id;
  expect(['gap', 'river', 'sea', 'hill'].map(at)).toEqual(['gap', 'river', 'sea', 'hill']);
  expect(at('moon')).toBe('gap');
  const map = mapOf(tree, gapWith('sturdy'), tree[0].scenario, true);
  expect(map.access).toEqual({ state: 'passed' });
  const [river, hill] = map.next;
  for (const entry of [river, river?.next[0], hill]) {
    expect(entry?.access).toEqual({ state: 'open' });
    expect(entry?.achievements.some(({ earned }) => earned)).toBe(false);
  }
  // They were open before the pass.
  expect(newlyOpen(tree, none, gapWith('thrifty', 'sturdy'), true)).toEqual([]);
});

test('the map follows the tree', () => {
  // One that is no longer in the game still counts as a point, but not as one of this scenario.
  const map = mapOf(tree, gapWith('sturdy', 'gone'), tree[1].scenario);
  const { vehicleLook, backdrop } = tree[0].scenario;
  expect(map).toMatchObject({ id: 'gap', current: false, vehicleLook, backdrop });
  // The safety margin is the second of the five.
  expect(map.achievements.map(({ earned }) => earned)).toEqual([false, true, false, false, false]);
  expect(map.next.map(({ id }) => id)).toEqual(['river', 'hill']);
  const [river, hill] = map.next;
  expect(river).toMatchObject({ current: true, afterName: 'GAP', href: '?scenario=river' });
  expect(river?.next.map(({ id, access }) => [id, access.state])).toEqual([['sea', 'locked']]);
  expect(hill?.access).toEqual({ state: 'forSale', affordable: true });
});

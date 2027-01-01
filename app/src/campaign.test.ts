import { expect, test } from 'vitest';
import { mapOf, newlyOpen, nextAfter, offerIn, pastLessons, scenarioAt } from './campaign';
import type { Progress } from './progress';
import type { Stage } from './scenarios';
import { FIRST_CROSSING } from './scenarios/first-crossing';
import { EVERYTHING } from './skill';

const stage = (id: string, after: string | null, price: number): Stage => ({
  scenario: { ...FIRST_CROSSING, id, name: id.toUpperCase() },
  after,
  branch: 'town',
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
  // It can be bought, but has not been, so the first that is left to pass opens.
  expect(at('?scenario=hill', gapWith('thrifty', 'sturdy'))).toBe('river');
  const all = { gap: sea, river: sea, sea };
  expect(at('?scenario=hill', { passed: all, bought: {} })).toBe('gap');
  expect(at('?scenario=hill', { ...gapWith('thrifty', 'sturdy'), bought: { hill: 2 } })).toBe(
    'hill',
  );
});

test('without an address, the player goes on where they were', () => {
  const at = (search: string, last: string) => scenarioAt(search, last, tree, gapWith()).id;
  expect(at('', 'river')).toBe('river');
  expect(at('?scenario=gap', 'river')).toBe('gap');
  expect(at('', 'hill')).toBe('river');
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
  const [map] = mapOf(tree, gapWith('sturdy'), tree[0].scenario, true);
  expect(map?.access).toEqual({ state: 'passed' });
  const [river, hill] = map?.next ?? [];
  for (const entry of [river, river?.next[0], hill]) {
    expect(entry?.access).toEqual({ state: 'open' });
    expect(entry?.achievements.some(({ earned }) => earned)).toBe(false);
  }
  // They were open before the pass.
  expect(newlyOpen(tree, none, gapWith('thrifty', 'sturdy'), true)).toEqual([]);
});

test('the map follows the tree', () => {
  // One that is no longer in the game still counts as a point, but not as one of this scenario.
  const [map, ...others] = mapOf(tree, gapWith('sturdy', 'gone'), tree[1].scenario);
  expect(others).toEqual([]);
  const { vehicleLook, backdrop } = tree[0].scenario;
  expect(map).toMatchObject({ id: 'gap', current: false, vehicleLook, backdrop });
  // The safety margin is the second of the five.
  expect(map?.achievements.map(({ earned }) => earned)).toEqual([false, true, false, false, false]);
  expect(map?.next.map(({ id }) => id)).toEqual(['river', 'hill']);
  const [river, hill] = map?.next ?? [];
  expect(river).toMatchObject({ current: true, afterName: 'GAP', href: '?scenario=river' });
  expect(river?.next.map(({ id, access }) => [id, access.state])).toEqual([['sea', 'locked']]);
  expect(hill?.access).toEqual({ state: 'forSale', affordable: true });
});

const lesson = (id: string): Stage => {
  const { scenario, ...rest } = stage(id, null, 0);
  const about = { achievements: {}, lesson: { offers: ['bend'] as const } };
  return { ...rest, scenario: { ...scenario, ...about } };
};
const taught = [
  lesson('draw'),
  lesson('bend'),
  lesson('glue'),
  stage('gap', null, 0),
  stage('river', 'gap', 0),
  stage('hill', 'gap', 2),
] as const;
const passedAll = (...ids: string[]) => ({
  passed: Object.fromEntries(ids.map((id) => [id, { achievements: [] }])),
  bought: {},
});

test('a lesson offers only what it is about and what makes building easier, and a level everything', () => {
  expect([...offerIn(taught[0].scenario)].sort()).toEqual(['bend', 'remove', 'select']);
  expect(offerIn(taught[3].scenario)).toEqual(EVERYTHING);
});

test('the map has each lesson by itself', () => {
  const starts = mapOf(taught, none, taught[3].scenario);
  expect(starts.map(({ id, isLesson, access }) => [id, isLesson, access.state])).toEqual([
    ['draw', true, 'open'],
    ['bend', true, 'open'],
    ['glue', true, 'open'],
    ['gap', false, 'open'],
  ]);
});

test('the game starts with the lessons, until the player is past them', () => {
  const at = (...passed: string[]) => scenarioAt('', null, taught, passedAll(...passed)).id;
  expect(at()).toBe('draw');
  expect(at('draw')).toBe('bend');
  expect(at('draw', 'bend', 'glue')).toBe('gap');
  expect(at('gap')).toBe('river');
  // The address still leads to one.
  expect(scenarioAt('?scenario=bend', null, taught, passedAll('gap')).id).toBe('bend');
});

test('leads on to what is open and not passed yet', () => {
  const next = (index: 0 | 1 | 2 | 3, progress: Progress, unlocksAll = false) =>
    nextAfter(taught[index].scenario, taught, progress, unlocksAll)?.name ?? null;
  expect(nextAfter(taught[0].scenario, taught, none)).toEqual({
    name: 'BEND',
    href: '?scenario=bend',
  });
  expect(next(0, passedAll('draw', 'bend'))).toBe('GLUE');
  // Not back to those that were left out.
  expect(next(2, passedAll('glue'))).toBe('GAP');
  expect(next(2, passedAll('glue', 'gap'))).toBe('RIVER');
  expect(next(3, none)).toBeNull();
  expect(next(3, passedAll('gap'))).toBe('RIVER');
  // What costs points takes a choice of the player.
  expect(next(3, passedAll('gap', 'river'))).toBeNull();
  expect(next(3, passedAll('gap', 'river'), true)).toBe('HILL');
});

test('skipping the lessons leads to the first level that is left, or else the first', () => {
  const past = (...passed: string[]) => pastLessons(taught, passedAll(...passed))?.name;
  expect(past()).toBe('GAP');
  expect(past('gap')).toBe('RIVER');
  expect(past('gap', 'river')).toBe('GAP');
  expect(pastLessons([lesson('draw')], none)).toBeNull();
});

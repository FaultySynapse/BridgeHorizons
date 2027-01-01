import { expect, test } from 'vitest';
import { mapOf, newlyOpen, nextAfter, offerIn, scenarioAt, withLessons } from './campaign';
import type { Progress } from './progress';
import type { Stage } from './scenarios';
import { FIRST_CROSSING } from './scenarios/first-crossing';
import { EVERYTHING, type Skill } from './skill';

const stage = (id: string, after: string | null, price: number): Stage => ({
  scenario: { ...FIRST_CROSSING, id, name: id.toUpperCase() },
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

const lesson = (id: string, after: string | null, offers: Skill[]): Stage => {
  const { scenario, ...rest } = stage(id, after, 0);
  return { ...rest, scenario: { ...scenario, achievements: {}, lesson: { offers } } };
};
const taught = [
  lesson('draw', null, ['build', 'timber']),
  stage('gap', 'draw', 0),
  lesson('bend', 'gap', ['bend', 'timber']),
  { ...stage('river', 'bend', 0), brings: ['steel'] },
  stage('hill', 'bend', 2),
] as const;
const offered = (index: 0 | 1 | 2 | 3, progress: Progress, unlocksAll = false) =>
  [...offerIn(taught[index].scenario, taught, progress, unlocksAll)].sort();
const passedAll = (...ids: string[]) => ({
  passed: Object.fromEntries(ids.map((id) => [id, { achievements: [] }])),
  bought: {},
});

test('a lesson offers only what it is about, whatever the player has learned', () => {
  expect(offered(0, none)).toEqual(['build', 'timber']);
  expect(offered(2, passedAll('draw', 'gap', 'bend'), true)).toEqual(['bend', 'timber']);
});

test('a challenge offers what it brings and all that was learned, also later on', () => {
  expect(offered(1, passedAll('draw'))).toEqual(['build', 'timber']);
  expect(offered(1, passedAll('draw', 'gap'))).toEqual(['build', 'timber']);
  const learned = passedAll('draw', 'gap', 'bend');
  const all = ['bend', 'build', 'steel', 'timber'];
  expect(offered(1, learned)).toEqual(['bend', 'build', 'timber']);
  expect(offered(3, learned)).toEqual(all);
  expect(offered(1, passedAll('draw', 'gap', 'bend', 'river'))).toEqual(all);
  expect(offered(1, none, true)).toHaveLength(EVERYTHING.size);
});

test('those who are past a new lesson have learned it', () => {
  // The challenges in between are not counted, because they were not met.
  expect(Object.keys(withLessons(taught, passedAll('river')).passed).sort()).toEqual([
    'bend',
    'draw',
    'river',
  ]);
  const bought = { passed: {}, bought: { hill: 2 } };
  expect(Object.keys(withLessons(taught, bought).passed).sort()).toEqual(['bend', 'draw']);
  // From before there were lessons, when the river was open after the gap.
  const old = withLessons(taught, passedAll('gap'));
  expect(Object.keys(old.passed).sort()).toEqual(['bend', 'draw', 'gap']);
  expect(scenarioAt('', 'river', taught, old).id).toBe('river');
  // Those who had the lessons before it still have the next to do.
  const learning = passedAll('draw', 'gap');
  expect(withLessons(taught, learning)).toBe(learning);
  // Nothing new, so nothing to save. One that is no longer in the game changes nothing.
  const complete = passedAll('draw', 'gap', 'gone');
  expect(withLessons(taught, complete)).toBe(complete);
});

test('does not call new what was skipped since', () => {
  expect(newlyOpen(taught, passedAll('draw'), passedAll('draw', 'gap', 'bend'))).toEqual(['RIVER']);
});

test('leads on to what is open and not passed yet', () => {
  const next = (index: 0 | 1 | 2, progress: Progress, unlocksAll = false) =>
    nextAfter(taught[index].scenario, taught, progress, unlocksAll);
  expect(next(0, none)).toBeNull();
  expect(next(0, passedAll('draw'))).toEqual({ name: 'GAP', href: '?scenario=gap' });
  // Past a challenge the player finds the way on the map, but a lesson is only on the way.
  expect(next(0, passedAll('draw', 'gap', 'bend'))).toBeNull();
  expect(next(1, passedAll('draw', 'gap', 'bend'))?.name).toBe('RIVER');
  expect(next(1, passedAll('draw', 'gap', 'bend', 'river'))).toBeNull();
  // What costs points takes a choice of the player.
  expect(next(2, passedAll('bend', 'river'))).toBeNull();
  expect(next(2, passedAll('bend', 'river'), true)?.name).toBe('HILL');
});

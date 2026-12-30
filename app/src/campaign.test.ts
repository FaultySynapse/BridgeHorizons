import { expect, test } from 'vitest';
import { mapOf, newlyOpen, scenarioAt } from './campaign';
import type { Stage } from './scenarios';
import { TREE } from './scenarios';

const stage = (id: string, after: string | null, points: number): Stage => ({
  scenario: { ...TREE[0].scenario, id, name: id.toUpperCase() },
  after,
  points,
});
const tree = [
  stage('gap', null, 0),
  stage('river', 'gap', 0),
  stage('sea', 'river', 0),
  stage('hill', 'gap', 2),
] as const;
const passed = (...achievements: string[]) => ({ achievements });

test('the address picks the scenario, unless it is locked or unknown', () => {
  const at = (search: string, progress = {}) => scenarioAt(search, tree, progress).id;
  expect(at('')).toBe('gap');
  expect(at('?scenario=moon')).toBe('gap');
  expect(at('?scenario=river')).toBe('gap');
  expect(at('?scenario=river', { gap: passed() })).toBe('river');
  expect(at('?scenario=sea', { sea: passed() })).toBe('sea');
});

test('tells which scenarios a pass opened', () => {
  const plain = { gap: passed() };
  expect(newlyOpen(tree, {}, plain)).toEqual(['RIVER']);
  expect(newlyOpen(tree, {}, { gap: passed('thrifty', 'sturdy') })).toEqual(['RIVER', 'HILL']);
  expect(newlyOpen(tree, plain, { gap: passed('sturdy') })).toEqual([]);
});

test('the map follows the tree', () => {
  // One that is no longer in the game still counts as a point, but not as one of this scenario.
  const map = mapOf(tree, { gap: passed('sturdy', 'gone') }, tree[1].scenario);
  expect(map).toMatchObject({ id: 'gap', earned: 1, total: 5, current: false });
  expect(map.next.map(({ id }) => id)).toEqual(['river', 'hill']);
  const [river, hill] = map.next;
  expect(river).toMatchObject({ current: true, afterName: 'GAP', href: '?scenario=river' });
  expect(river?.next.map(({ id, access }) => [id, access.state])).toEqual([['sea', 'locked']]);
  expect(hill?.access).toEqual({ state: 'open' });
});

import { expect, test } from 'vitest';
import { DevMode } from './dev-mode';
import { Journey } from './journey';
import { ProgressStore } from './progress';
import { examplesOf, type Stage } from './scenarios';
import { FIRST_CROSSING } from './scenarios/first-crossing';
import { EVERYTHING, type Skill } from './skill';

const stage = (id: string, after: string | null, price = 0): Stage => ({
  scenario: { ...FIRST_CROSSING, id, name: id.toUpperCase() },
  after,
  branch: 'town',
  price,
});
const lesson = (id: string, ...offers: Skill[]): Stage => {
  const { scenario } = stage(id, null);
  return {
    scenario: { ...scenario, achievements: {}, lesson: { offers } },
    branch: 'tutorial',
    after: null,
    price: 0,
  };
};
const TREE = [
  lesson('plank', 'build', 'timber'),
  stage('gap', null),
  lesson('bends', 'bend'),
  stage('river', 'gap'),
  stage('hill', 'gap', 2),
] as const;
const COUNT = Object.keys(FIRST_CROSSING.achievements).length;
/** The first so many achievements earned, and the others missed. */
const earning = (count: number) =>
  Array.from({ length: COUNT }, (_, i) => (i < count ? ('earned' as const) : ('missed' as const)));

/** In one of the scenarios, with what was saved before. */
function start(at: number, ...passed: string[]) {
  const saved = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
  const progress = new ProgressStore(storage);
  for (const id of passed) progress.addPass(id, []);
  const { scenario } = TREE[at] ?? TREE[0];
  const enter = () => new Journey(scenario, TREE, new ProgressStore(storage), new DevMode(storage));
  return { journey: enter(), enter };
}

test('a pass is kept, leads on, and tells what it opened until the test has gone', () => {
  const { journey, enter } = start(1, 'plank');
  expect(journey.kept.passed).toBe(false);
  expect(journey.opened).toEqual([]);
  expect(journey.next).toBeNull();

  expect(journey.pass(earning(2))).toBe(true);
  expect(journey.kept).toEqual({
    passed: true,
    achievements: earning(2).map((standing) => standing === 'earned'),
  });
  expect(journey.opened).toEqual(['RIVER', 'HILL (for 2 achievement points)']);
  expect(journey.next?.name).toBe('RIVER');
  expect(journey.overview.points).toBe(2);
  // The same again adds nothing, and is no reason to forget what the first one opened.
  expect(journey.pass(earning(1))).toBe(false);
  expect(journey.opened).toHaveLength(2);

  journey.leaveTest();
  expect(journey.opened).toEqual([]);
  expect(enter().kept.passed).toBe(true);
});

test('lessons lead from one to the next, and skipping them to the first level that is left', () => {
  const { journey } = start(0);
  expect(journey.skip?.name).toBe('GAP');
  expect(journey.next?.name).toBe('BENDS');
  expect(start(2).journey.next?.name).toBe('GAP');
  const later = start(2, 'plank', 'gap').journey;
  expect(later.skip?.name).toBe('RIVER');
  expect(later.next?.name).toBe('RIVER');
  // Nothing to skip outside of one.
  expect(start(1).journey.skip).toBeNull();
});

test('a scenario is bought for its price, if there are enough points', () => {
  const { journey } = start(1, 'plank');
  journey.pass(earning(1));
  journey.buy('hill');
  expect(journey.overview.points).toBe(1);
  journey.pass(earning(3));
  journey.buy('hill');
  expect(journey.overview.points).toBe(1);
});

test('a level offers everything from the start', () => {
  const { journey } = start(1);
  expect(journey.offer).toEqual(EVERYTHING);
  expect(journey.overview.hasAll).toBe(true);
});

test('a lesson keeps to what it is about, until everything is asked for', () => {
  const { journey, enter } = start(0);
  const few = new Set(['select', 'remove', 'build', 'timber']);
  journey.switchDev('unlocked');
  expect(journey.offer).toEqual(few);
  expect(journey.overview.hasAll).toBe(false);
  journey.offerEverything();
  expect(journey.overview.hasAll).toBe(true);
  // Not taken away before the player leaves.
  journey.switchDev('off');
  expect(journey.offer).toEqual(EVERYTHING);
  expect(enter().offer).toEqual(few);
});

test('clearing starts as a new player, and locks what dev mode had opened', () => {
  const { journey } = start(1, 'plank');
  journey.pass(earning(2));
  journey.switchDev('unlocked');
  journey.clear();
  expect(journey.kept.passed).toBe(false);
  expect(journey.overview).toMatchObject({ points: 0, dev: 'on' });
});

test('unlocking everything leads on to what comes next, and is not told as opened', () => {
  const { journey } = start(1);
  expect(journey.next).toBeNull();
  journey.switchDev('unlocked');
  expect(journey.next?.name).toBe('RIVER');
  expect(journey.overview.starts.map(({ id }) => id)).toEqual(['plank', 'gap', 'bends']);
  expect(journey.overview.starts[1]?.next[0]?.access.state).toBe('open');
  journey.pass([]);
  expect(journey.opened).toEqual([]);
});

test('takes in what another tab has saved', () => {
  const { journey, enter } = start(1, 'plank');
  const other = enter();
  other.pass(earning(1));
  other.switchDev('on');
  expect(journey.kept.passed).toBe(false);
  journey.refresh();
  expect(journey.kept.passed).toBe(true);
  expect(journey.overview.dev).toBe('on');
});

test('only dev mode gives example bridges away', () => {
  const store = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
  const dev = new DevMode(storage);
  const journey = new Journey(FIRST_CROSSING, TREE, new ProgressStore(storage), dev);
  expect(journey.examples).toEqual([]);
  journey.switchDev('on');
  expect(journey.examples).toEqual(examplesOf(FIRST_CROSSING));
  expect(journey.examples.length).toBeGreaterThan(0);
  journey.switchDev('off');
  expect(journey.examples).toEqual([]);
});

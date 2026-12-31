import { expect, test } from 'vitest';
import { NO_PROGRESS, parseProgress, withPass } from './progress';
import { ProgressStore } from './store';

/** Like `localStorage`, for one or more stores. */
function storage() {
  const saved = new Map<string, string>();
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

test('achievements add up over several designs, and none is lost', () => {
  const first = withPass(NO_PROGRESS, 'gap', ['sturdy']);
  const second = withPass(first, 'gap', ['timber', 'sturdy']);
  expect(second.passed).toEqual({ gap: { achievements: ['sturdy', 'timber'] } });
  expect(withPass(second, 'gap', [])).toBe(second);
});

test('a pass without achievements counts too', () => {
  expect(withPass(NO_PROGRESS, 'gap', []).passed).toEqual({
    gap: { achievements: [] },
  });
});

test('progress is there again on the next visit', () => {
  const device = storage();
  const store = new ProgressStore(() => device);
  expect(store.of('gap')).toBeNull();
  expect(store.addPass('gap', ['sturdy'])).toBe(true);
  expect(store.addPass('gap', ['sturdy'])).toBe(false);
  expect(new ProgressStore(() => device).of('gap')).toEqual({ achievements: ['sturdy'] });
});

test('two open tabs do not undo what the other saved', () => {
  const device = storage();
  const [one, two] = [new ProgressStore(() => device), new ProgressStore(() => device)];
  one.addPass('gap', ['sturdy']);
  two.addPass('gap', ['timber']);
  two.addPass('river', []);
  expect(new ProgressStore(() => device).all.passed).toEqual({
    gap: { achievements: ['sturdy', 'timber'] },
    river: { achievements: [] },
  });
});

test('goes on without storage', () => {
  const store = new ProgressStore(() => {
    throw new Error('Blocked');
  });
  expect(store.addPass('gap', ['sturdy'])).toBe(true);
  expect(store.of('gap')).toEqual({ achievements: ['sturdy'] });
  expect(store.lasts).toBe(false);
});

test('notices when the device has no room left', () => {
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error('Full');
    },
  };
  const store = new ProgressStore(() => full);
  expect(store.lasts).toBe(true);
  store.addPass('gap', []);
  expect(store.lasts).toBe(false);
  store.refresh();
  expect(store.of('gap')).not.toBeNull();
});

test('takes in what another tab has saved', () => {
  const device = storage();
  const [one, two] = [new ProgressStore(() => device), new ProgressStore(() => device)];
  one.addPass('gap', ['sturdy']);
  expect(two.of('gap')).toBeNull();
  two.refresh();
  expect(two.of('gap')).toEqual({ achievements: ['sturdy'] });
});

test('paying for a scenario uses up points, also in another tab', () => {
  const device = storage();
  const [one, two] = [new ProgressStore(() => device), new ProgressStore(() => device)];
  const gate = { after: 'gap', price: 2 };
  one.addPass('gap', ['sturdy', 'timber', 'thrifty']);
  expect(two.buy('hill', gate)).toBe(true);
  expect(two.buy('hill', gate)).toBe(false);
  expect(one.buy('sea', gate)).toBe(false);
  expect(new ProgressStore(() => device).all.bought).toEqual({ hill: 2 });
  // A later pass does not lose it.
  one.addPass('gap', ['boltless']);
  expect(new ProgressStore(() => device).all.bought).toEqual({ hill: 2 });
});

test('clearing leaves nothing, and no other tab brings it back', () => {
  const device = storage();
  const [one, two] = [new ProgressStore(() => device), new ProgressStore(() => device)];
  one.addPass('gap', ['sturdy', 'timber']);
  one.buy('hill', { after: 'gap', price: 2 });
  two.refresh();
  one.clear();
  expect(one.all).toMatchObject(NO_PROGRESS);
  expect(new ProgressStore(() => device).all).toMatchObject(NO_PROGRESS);
  // Something new that it passes from here on counts.
  two.addPass('river', ['thrifty']);
  const river = { river: { achievements: ['thrifty'] } };
  expect(new ProgressStore(() => device).all).toMatchObject({ passed: river, bought: {} });
  expect(new ProgressStore(() => device).of('gap')).toBeNull();
  one.clear();
  two.refresh();
  expect(two.of('river')).toBeNull();
});

test('can be cleared without storage', () => {
  const store = new ProgressStore(() => {
    throw new Error('Blocked');
  });
  store.addPass('gap', ['sturdy']);
  store.clear();
  store.refresh();
  expect(store.of('gap')).toBeNull();
});

test('damaged saves are skipped, and the rest is kept', () => {
  for (const text of [null, '', 'no', '3', 'null', '[]', '{"passed":1}']) {
    expect(parseProgress(text)).toEqual(NO_PROGRESS);
  }
  const passed = { gap: { achievements: ['sturdy', 4] }, river: 1, hill: {}, sea: null };
  const bought = { hill: 2, sea: -1, moon: 'free' };
  expect(parseProgress(JSON.stringify({ passed, bought }))).toEqual({
    passed: { gap: { achievements: ['sturdy'] } },
    bought: { hill: 2 },
  });
});

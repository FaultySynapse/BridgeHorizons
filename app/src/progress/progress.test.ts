import { expect, test } from 'vitest';
import { parseProgress, withPass } from './progress';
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
  const first = withPass({}, 'gap', ['sturdy']);
  const second = withPass(first, 'gap', ['timber', 'sturdy']);
  expect(second).toEqual({ gap: { achievements: ['sturdy', 'timber'] } });
  expect(withPass(second, 'gap', [])).toBe(second);
});

test('a pass without achievements counts too', () => {
  expect(withPass({}, 'gap', [])).toEqual({ gap: { achievements: [] } });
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
  expect(new ProgressStore(() => device).all).toEqual({
    gap: { achievements: ['timber', 'sturdy'] },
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

test('damaged saves are skipped, and the rest is kept', () => {
  for (const text of [null, '', 'no', '3', 'null', '[]']) expect(parseProgress(text)).toEqual({});
  const mixed = { gap: { achievements: ['sturdy', 4] }, river: 1, hill: {}, sea: null };
  expect(parseProgress(JSON.stringify(mixed))).toEqual({ gap: { achievements: ['sturdy'] } });
});

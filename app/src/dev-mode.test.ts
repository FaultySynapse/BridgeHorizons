import { expect, test } from 'vitest';
import { DevMode } from './dev-mode';

function storage(saved: Record<string, string> = {}) {
  return () => ({
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => {
      saved[key] = value;
    },
  });
}

test('is off until switched on, and is still there after moving to another scenario', () => {
  const device = storage();
  const dev = new DevMode(device);
  expect(dev.state).toBe('off');
  expect(dev.unlocksAll).toBe(false);
  dev.set('on');
  expect(dev.unlocksAll).toBe(false);
  expect(new DevMode(device).state).toBe('on');
  dev.set('unlocked');
  expect(new DevMode(device).unlocksAll).toBe(true);
  dev.set('off');
  expect(new DevMode(device).state).toBe('off');
});

test('takes in what another tab changed', () => {
  const device = storage();
  const [here, there] = [new DevMode(device), new DevMode(device)];
  there.set('unlocked');
  here.refresh();
  expect(here.unlocksAll).toBe(true);
});

test('is off when what was saved makes no sense', () => {
  expect(new DevMode(storage({ 'bridge-horizons.dev.1': 'cheese' })).state).toBe('off');
});

test('works until the page closes where nothing can be saved', () => {
  const dev = new DevMode(() => {
    throw new Error('Blocked');
  });
  expect(dev.state).toBe('off');
  dev.set('unlocked');
  dev.refresh();
  expect(dev.unlocksAll).toBe(true);
});

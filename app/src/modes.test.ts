import { expect, test, vi } from 'vitest';
import { Modes } from './modes';

test('starts in Build, without results', () => {
  const modes = new Modes(vi.fn());
  expect(modes.current).toBe('build');
  expect(modes.rules).toEqual({ edit: true, results: null });
});

test('Check shows own weight, and Test shows a test and allows no edits', () => {
  const modes = new Modes(vi.fn());
  modes.switchTo('check');
  expect(modes.rules.results).toBe('own-weight');
  modes.switchTo('test');
  expect(modes.rules).toEqual({ edit: false, results: 'test' });
});

test('reports a switch once it has happened, and not a switch to the same mode', () => {
  const seen: string[] = [];
  const modes: Modes = new Modes(() => seen.push(modes.current));
  modes.switchTo('build');
  modes.switchTo('test');
  modes.switchTo('test');
  modes.switchTo('build');
  expect(seen).toEqual(['test', 'build']);
});

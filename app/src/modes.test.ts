import { expect, test, vi } from 'vitest';
import { Modes } from './modes';

test('starts in Build, without results', () => {
  const modes = new Modes(vi.fn());
  expect(modes.current).toBe('build');
  expect(modes.rules).toEqual({ edit: true, results: null, loads: false });
});

test('Check shows own weight and takes loads, and Test shows a test and allows no edits', () => {
  const modes = new Modes(vi.fn());
  modes.switchTo('check');
  expect(modes.rules).toEqual({ edit: true, results: 'own-weight', loads: true });
  modes.switchTo('test');
  expect(modes.rules).toEqual({ edit: false, results: 'test', loads: false });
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

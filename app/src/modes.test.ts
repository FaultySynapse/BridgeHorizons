import { expect, test, vi } from 'vitest';
import { Modes } from './modes';

test('starts in Build, without results', () => {
  const modes = new Modes(vi.fn());
  expect(modes.current).toBe('build');
  expect(modes.rules).toEqual({ edit: true, results: null });
});

test('Test shows a test and allows no edits', () => {
  const modes = new Modes(vi.fn());
  modes.switchTo('test');
  expect(modes.rules).toEqual({ edit: false, results: 'test' });
});

test('results for own weight stay until they are switched off, also through a test', () => {
  const modes = new Modes(vi.fn());
  const checking = { edit: true, results: 'own-weight' };
  modes.check(true);
  expect(modes.rules).toEqual(checking);
  modes.switchTo('test');
  expect(modes.rules.results).toBe('test');
  modes.switchTo('build');
  expect(modes.rules).toEqual(checking);
  modes.check(false);
  expect(modes.rules).toEqual({ edit: true, results: null });
});

test('asking for results is no switch of modes', () => {
  const onChange = vi.fn();
  new Modes(onChange).check(true);
  expect(onChange).not.toHaveBeenCalled();
});

test('reports a switch once it has happened, and not a switch to the same', () => {
  const seen: string[] = [];
  const modes: Modes = new Modes(() => seen.push(`${modes.current} ${modes.rules.results}`));
  modes.switchTo('build');
  modes.switchTo('test');
  modes.switchTo('test');
  modes.switchTo('build');
  expect(seen).toEqual(['test test', 'build null']);
});

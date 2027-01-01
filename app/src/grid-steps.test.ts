import { expect, test, vi } from 'vitest';
import { GridSteps } from './grid-steps';
import { GRID } from './placeholders';

function storage(saved: Record<string, string> = {}) {
  return () => ({
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => {
      saved[key] = value;
    },
  });
}

const blocked = () => {
  throw new Error('Blocked');
};

test('every place on a coarse grid is also on the finer ones, and so are its strong lines', () => {
  for (const [i, { step, major }] of GRID.levels.entries()) {
    const coarser = GRID.levels[i - 1]?.step ?? major;
    for (const larger of [coarser, major]) {
      expect(larger / step).toBeGreaterThan(1);
      expect(larger / step).toBeCloseTo(Math.round(larger / step), 9);
    }
  }
});

test('gets finer while zooming in, and coarser again', () => {
  const grid = new GridSteps(GRID, storage());
  const seen: number[] = [];
  for (const scale of [1, 12, 30, 45, 90, 200, 250]) {
    grid.zoomTo(scale);
    seen.push(grid.step);
  }
  expect(seen).toEqual([1, 1, 1, 0.5, 0.25, 0.25, 0.05]);
  grid.zoomTo(12);
  expect(grid.step).toBe(1);
});

test('a step that the player fixed stays at any zoom, and after the page loads again', () => {
  const device = storage();
  const grid = new GridSteps(GRID, device);
  grid.choose(0.25);
  for (const scale of [5, 50, 500]) {
    grid.zoomTo(scale);
    expect(grid.step).toBe(0.25);
  }
  expect(new GridSteps(GRID, device).state.choice).toBe(0.25);
  grid.choose('auto');
  expect(grid.step).toBe(0.05);
  expect(new GridSteps(GRID, device).state.choice).toBe('auto');
});

test('leaves out lines that would blur together, though points still snap to them', () => {
  const grid = new GridSteps(GRID, storage());
  grid.choose(0.05);
  grid.zoomTo(20);
  expect(grid.step).toBe(0.05);
  expect(grid.state.drawn.step).toBe(0.5);
  grid.zoomTo(200);
  expect(grid.state.drawn.step).toBe(0.05);
  // Never finer than what points snap to.
  grid.choose(1);
  expect(grid.state.drawn.step).toBe(1);
});

test('tells how it is at first, and then only what changes', () => {
  const grid = new GridSteps(GRID, storage());
  const listener = vi.fn();
  grid.listen(listener);
  expect(listener).toHaveBeenCalledTimes(1);
  grid.zoomTo(12);
  grid.zoomTo(13);
  expect(listener).toHaveBeenCalledTimes(1);
  grid.zoomTo(50);
  expect(listener).toHaveBeenCalledTimes(2);
  // The same step, but the player has to see that it no longer follows the zoom.
  grid.choose(0.5);
  expect(listener).toHaveBeenCalledTimes(3);
});

test('follows the zoom where nothing can be saved, or what was saved makes no sense', () => {
  const grid = new GridSteps(GRID, blocked);
  expect(grid.state.choice).toBe('auto');
  grid.choose(0.5);
  expect(grid.step).toBe(0.5);
  for (const saved of ['cheese', '', '0', '-1', '0.3']) {
    const device = storage({ 'bridge-horizons.grid.1': saved });
    expect(new GridSteps(GRID, device).state.choice).toBe('auto');
  }
});

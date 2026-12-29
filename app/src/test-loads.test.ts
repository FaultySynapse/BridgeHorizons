import { expect, test, vi } from 'vitest';
import { TestLoads } from './test-loads';

const at = (x: number) => ({ x, y: 0 });

test('a new load is selected, and only the selected one changes', () => {
  const onChange = vi.fn();
  const loads = new TestLoads([1, 2, 5], onChange);
  loads.add(at(1), 2);
  loads.add(at(2), 2);
  expect(loads.selected).toBe(1);
  loads.move(at(9));
  loads.resize(1);
  expect(loads.all).toEqual([
    { id: 0, position: at(1), mass: 2 },
    { id: 1, position: at(9), mass: 5 },
  ]);
  expect(onChange).toHaveBeenCalledTimes(4);
});

test('stops at the lightest and heaviest load', () => {
  const loads = new TestLoads([1, 2], vi.fn());
  expect(loads.canResize(1)).toBe(false);
  loads.add(at(0), 1);
  expect([loads.canResize(-1), loads.canResize(1)]).toEqual([false, true]);
  loads.resize(-1);
  loads.resize(1);
  loads.resize(1);
  expect(loads.all[0]?.mass).toBe(2);
});

test('removes only the selected load, and never uses its id again', () => {
  const loads = new TestLoads([1], vi.fn());
  loads.add(at(1), 1);
  loads.add(at(2), 1);
  loads.select(0);
  loads.remove();
  loads.remove();
  expect(loads.selected).toBeNull();
  loads.add(at(3), 1);
  expect(loads.all.map(({ id }) => id)).toEqual([1, 2]);
});

test('selecting changes no load', () => {
  const loads = new TestLoads([1], vi.fn());
  loads.add(at(1), 1);
  const before = loads.all;
  loads.select(null);
  expect(loads.all).toBe(before);
});

import { expect, test, vi } from 'vitest';
import type { TestLoad } from './engine';
import { LoadTools } from './load-tools';
import { TestLoads } from './test-loads';

const at = (x: number, y: number) => ({ x, y });

/** One pixel is one metre, and loads stand on the level y = 5. */
function setUp() {
  const others = {
    hover: vi.fn(),
    grab: vi.fn(() => false),
    move: vi.fn(),
    drop: vi.fn(),
    cancel: vi.fn(),
    tap: vi.fn(),
    pan: vi.fn(),
    pinch: vi.fn(),
    zoom: vi.fn(),
  };
  const mode = { canLoad: true };
  const loads = new TestLoads([10], vi.fn());
  const footOf = ({ position }: TestLoad) => at(position.x, 5);
  const onTap = vi.fn();
  const tools = new LoadTools({
    loads,
    mass: 10,
    others,
    canLoad: () => mode.canLoad,
    pointAt: (point) => point,
    loadAt: ({ x }) => {
      const index = loads.all.findIndex(({ position }) => Math.abs(position.x - x) < 1);
      return index === -1 ? null : index;
    },
    footOf,
    onTap,
    onPlacing: vi.fn(),
  });
  const positions = () => loads.all.map(({ position }) => position);
  return { tools, loads, others, mode, positions, onTap };
}

test('places one load where the press ends, and then no more', () => {
  const { tools, others, positions } = setUp();
  tools.startPlacing();
  expect(tools.grab(at(1, 2))).toBe(true);
  expect(positions()).toEqual([at(1, 2)]);
  tools.move(at(4, 3), true);
  tools.drop(at(6, 3), true);
  expect(positions()).toEqual([at(6, 3)]);
  expect(tools.placing).toBe(false);
  expect(tools.grab(at(20, 2))).toBe(false);
  expect(others.grab).toHaveBeenCalledTimes(1);
});

test('drags a load from where it stands, without a jump', () => {
  const { tools, loads, positions } = setUp();
  loads.add(at(3, 0), 10);
  loads.select(null);
  expect(tools.grab(at(3.5, 6))).toBe(true);
  expect(loads.selected).toBe(0);
  tools.move(at(3.5, 6), false);
  expect(positions()).toEqual([at(3, 0)]);
  tools.move(at(7.5, 6), true);
  expect(positions()).toEqual([at(7, 5)]);
});

test('a second finger puts a dragged load back, and lets a new one be placed again', () => {
  const { tools, loads, positions } = setUp();
  loads.add(at(3, 0), 10);
  tools.grab(at(3, 5));
  tools.move(at(9, 5), true);
  tools.cancel();
  expect(positions()).toEqual([at(3, 0)]);
  tools.startPlacing();
  tools.grab(at(20, 5));
  tools.cancel();
  expect(positions()).toEqual([at(3, 0)]);
  expect(tools.placing).toBe(true);
});

test('a point of the selected member comes before a load over it', () => {
  const { tools, loads, others } = setUp();
  loads.add(at(3, 0), 10);
  loads.select(null);
  others.grab.mockReturnValue(true);
  expect(tools.grab(at(3, 5))).toBe(true);
  expect(loads.selected).toBeNull();
});

test('leaves presses alone where loads are not allowed', () => {
  const { tools, loads, others, mode } = setUp();
  loads.add(at(3, 0), 10);
  mode.canLoad = false;
  tools.startPlacing();
  expect(tools.placing).toBe(false);
  expect(tools.grab(at(3, 5))).toBe(false);
  expect(others.grab).toHaveBeenCalledWith(at(3, 5));
});

test('a press elsewhere lets go of the load and goes on to the design', () => {
  const { tools, loads, others, onTap } = setUp();
  loads.add(at(3, 0), 10);
  tools.tap(at(9, 9));
  expect(loads.selected).toBeNull();
  expect(others.tap).toHaveBeenCalledWith(at(9, 9));
  expect(onTap).toHaveBeenCalledWith(at(9, 9));
});

test('a press on a point that does not move also reads out what is there', () => {
  const { tools, others, mode, onTap } = setUp();
  others.grab.mockReturnValue(true);
  tools.grab(at(3, 5));
  tools.drop(at(9, 5), true);
  expect(onTap).not.toHaveBeenCalled();
  tools.grab(at(3, 5));
  tools.drop(at(3, 5), false);
  expect(onTap).toHaveBeenCalledWith(at(3, 5));
  expect(others.drop).toHaveBeenLastCalledWith(at(3, 5), false);
  // While drawing, a press places a point.
  onTap.mockClear();
  mode.canLoad = false;
  tools.grab(at(3, 5));
  tools.drop(at(3, 5), false);
  expect(onTap).not.toHaveBeenCalled();
});

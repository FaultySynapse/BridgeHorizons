import { expect, test } from 'vitest';
import { type Design, EMPTY_DESIGN } from '../editor';
import { at, DESIGN, pixel, setup } from './fixture';

/** Picks the tool, in a world where loads are drawn at the level y = 6. */
function setUp(design: Design = DESIGN) {
  const world = setup(design);
  world.tools.toggle('load');
  const positions = () => world.loads.all.map(({ position }) => position);
  return { ...world, positions };
}

test('each press places a load where it ends, and selects it', () => {
  const { tools, loads, editor, positions } = setUp();
  expect(tools.grab(pixel(1, 2))).toBe(true);
  expect(positions()).toEqual([at(1, 2)]);
  tools.move(pixel(4, 3), true);
  tools.drop(pixel(6, 3), true);
  expect(positions()).toEqual([at(6, 3)]);
  tools.grab(pixel(9, 2));
  tools.drop(pixel(9.1, 2), false);
  expect(positions()).toEqual([at(6, 3), at(9, 2)]);
  expect(loads.selected).toBe(1);
  expect(loads.all[1]?.mass).toBe(10);
  expect(tools.active).toBe('load');
  expect(editor.design).toBe(DESIGN);
});

test('drags a load from where it is drawn, without a jump', () => {
  const { tools, loads, positions } = setUp();
  loads.add(at(3, 0), 10);
  loads.add(at(8, 0), 10);
  tools.grab(pixel(3.25, 7));
  expect(loads.selected).toBe(0);
  tools.move(pixel(3.25, 7), false);
  expect(positions()).toEqual([at(3, 0), at(8, 0)]);
  tools.move(pixel(5.25, 7), true);
  expect(positions()).toEqual([at(5, 6), at(8, 0)]);
  tools.drop(pixel(5.25, 7), true);
  tools.move(pixel(9, 7), true);
  expect(positions()).toEqual([at(5, 6), at(8, 0)]);
});

test('a second finger puts a dragged load back, and takes a new one away', () => {
  const { tools, loads, positions } = setUp();
  loads.add(at(3, 0), 10);
  loads.select(null);
  tools.grab(pixel(3, 6));
  tools.move(pixel(9, 6), true);
  tools.cancel();
  expect(positions()).toEqual([at(3, 0)]);
  expect(loads.selected).toBeNull();
  loads.select(0);
  tools.grab(pixel(7, 6));
  tools.cancel();
  expect(positions()).toEqual([at(3, 0)]);
  // Its controls stay, so that the player can zoom in on it.
  expect(loads.selected).toBe(0);
  // Nothing is left to follow or to take back.
  tools.move(pixel(5, 6), true);
  tools.cancel();
  expect(positions()).toEqual([at(3, 0)]);
});

test('with nothing built, a press moves the view, but a load that is left can be taken', () => {
  const { tools, loads, positions } = setUp(EMPTY_DESIGN);
  expect(tools.grab(pixel(1, 2))).toBe(false);
  expect(positions()).toEqual([]);
  loads.add(at(3, 0), 10);
  expect(tools.grab(pixel(3, 6))).toBe(true);
});

test('loads stay when the tool is put down, but only the tool can take hold of them', () => {
  const { tools, loads, positions } = setUp();
  tools.grab(pixel(5, 6));
  tools.drop(pixel(5, 6), false);
  tools.back();
  expect(loads.selected).toBeNull();
  expect(positions()).toEqual([at(5, 6)]);
  expect(tools.grab(pixel(5, 6))).toBe(false);
  expect(loads.selected).toBeNull();
});

test('going back during a press takes only that load, and keeps the tool', () => {
  const { tools, positions } = setUp();
  tools.grab(pixel(5, 6));
  tools.back();
  expect(positions()).toEqual([]);
  expect(tools.active).toBe('load');
  tools.back();
  expect(tools.active).toBe('modify');
});

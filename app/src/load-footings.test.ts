import { expect, test } from 'vitest';
import type { TestLoad } from './engine';
import { LoadFootings } from './load-footings';

const at = (x: number, y: number) => ({ x, y });
const load = (id: number, x: number, y: number): TestLoad => ({ id, position: at(x, y), mass: 1 });
const standing = { asked: at(3, 8), position: at(3, 1), displacement: at(0, -0.1) };

test('a load stays where it stood while results are missing', () => {
  const footings = new LoadFootings();
  const pressed = load(0, 3, 8);
  expect(footings.of(pressed, true)).toEqual({
    position: at(3, 8),
    displacement: at(0, 0),
    standing: true,
  });
  footings.update(new Map([[0, standing]]));
  expect(footings.of(pressed, true)).toEqual({
    position: at(3, 1),
    displacement: at(0, -0.1),
    standing: true,
  });
  expect(footings.of(pressed, false)).toEqual({
    position: at(3, 1),
    displacement: at(0, 0),
    standing: true,
  });
});

test('a load that is dragged moves along from where it stood', () => {
  const footings = new LoadFootings();
  footings.update(new Map([[0, standing]]));
  expect(footings.of(load(0, 5, 7), true).position).toEqual(at(5, 1));
});

test('tells apart loads with nothing under them', () => {
  const footings = new LoadFootings();
  const loads = [load(0, 3, 8), load(1, 9, 8)];
  footings.update(
    new Map([
      [0, standing],
      [1, null],
    ]),
  );
  expect(loads.map((one) => footings.of(one, true).standing)).toEqual([true, false]);
  footings.clear(loads);
  expect(loads.map((one) => footings.of(one, true).standing)).toEqual([false, false]);
});

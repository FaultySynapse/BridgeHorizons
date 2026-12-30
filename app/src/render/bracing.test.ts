import { expect, test } from 'vitest';
import type { MemberArea, Station } from '../engine';
import { brace, stepsAlong } from './bracing';

const member = 0;
const place = { back: 2, front: 3 };
const line = (...points: [number, number][]): Station[] =>
  points.map(([x, y]) => ({ position: { x, y }, height: 1 }));
const area = (...outline: number[]): MemberArea => ({
  outline: new Float64Array(outline),
  holes: [],
});
const NOTHING = { roads: [], solids: [] };

test('steps are even around a corner, and end near both ends', () => {
  const steps = stepsAlong(line([0, 0], [5, 0], [5, 5]), 3, 0.5);
  expect(steps.map(({ position: { x, y } }) => [x, y])).toEqual([
    [0.5, 0],
    [3.5, 0],
    [5, 1.5],
    [5, 4.5],
  ]);
});

test('a short member has one place, in the middle', () => {
  const [middle, ...others] = stepsAlong(line([0, 0], [1.2, 0]), 3, 0.5);
  expect(middle?.position.x).toBeCloseTo(0.6);
  expect(others).toEqual([]);
});

test('a member shorter than its insets gets none', () => {
  expect(stepsAlong(line([0, 0], [0.8, 0]), 3, 0.5)).toEqual([]);
});

test('ties the two sides together, with a cross between each two bars', () => {
  const bars = brace([{ axis: line([0, 0], [9, 0]), place, member }], NOTHING);
  const straight = bars.filter(({ from, to }) => from.x === to.x);
  expect(straight.map(({ from }) => from.x)).toEqual([0.5, 4.5, 8.5]);
  expect(bars).toHaveLength(3 + 2 * 2);
  for (const { from, to } of bars) expect([from.z, to.z].sort()).toEqual([-2, 2]);
});

test('leaves room for vehicles above a road, but not below or high above it', () => {
  const roads = [-20, 0, 20, 0];
  const at = (y: number) =>
    brace([{ axis: line([-9, y], [9, y]), place, member }], { roads, solids: [] });
  expect(at(0)).toEqual([]);
  expect(at(3)).toEqual([]);
  expect(at(7)).not.toEqual([]);
  expect(at(-1.5)).not.toEqual([]);
});

test('an arch over a road is braced only at the top', () => {
  const arch = line([-10, 0], [-6, 6], [6, 6], [10, 0]);
  const bars = brace([{ axis: arch, place, member }], { roads: [-20, 0, 20, 0], solids: [] });
  expect(bars.length).toBeGreaterThan(0);
  for (const { from, to } of bars) expect(Math.min(from.y, to.y)).toBeGreaterThan(4.5);
});

test('no diagonal passes through what is between two free bars', () => {
  const axis = line([0, 0], [5, 0]);
  const solids = [area(2, -1, 3, -1, 3, 1, 2, 1)];
  const bars = brace([{ axis, place, member }], { roads: [], solids });
  expect(bars.map(({ from, to }) => [from.x, to.x])).toEqual([
    [0.5, 0.5],
    [4.5, 4.5],
  ]);
});

test('bars of two members never crowd each other', () => {
  const axis = line([0, 0], [9, 0]);
  const near = line([0, 0.5], [9, 0.5]);
  const once = brace([{ axis, place, member }], NOTHING);
  const both = [
    { axis, place, member },
    { axis: near, place, member },
  ];
  expect(brace(both, NOTHING)).toEqual(once);
});

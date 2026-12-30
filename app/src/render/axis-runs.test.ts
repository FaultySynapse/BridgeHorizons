import { expect, test } from 'vitest';
import type { MemberArea, Station } from '../engine';
import { runsWithin } from './axis-runs';

const station = (x: number, y = 0, height = 1): Station => ({ position: { x, y }, height });
const box = (left: number, right: number): MemberArea => ({
  outline: new Float64Array([left, -1, right, -1, right, 1, left, 1]),
  holes: [],
});

test('a member that is whole keeps its axis', () => {
  const axis = [station(0), station(4, 0.5), station(10)];
  expect(runsWithin(axis, [box(0, 10)])).toEqual([axis]);
});

test('the axis has gaps where a member is cut, with the right height at each end', () => {
  const axis = [station(0, 0, 1), station(10, 0, 2)];
  expect(runsWithin(axis, [box(6, 10), box(0, 4)])).toEqual([
    [station(0, 0, 1), station(4, 0, 1.4)],
    [station(6, 0, 1.6), station(10, 0, 2)],
  ]);
  const holed = { ...box(0, 10), holes: [box(2, 8).outline] };
  expect(runsWithin(axis, [holed])).toHaveLength(2);
  expect(runsWithin(axis, [])).toEqual([]);
});

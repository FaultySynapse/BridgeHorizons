import { describe, expect, test } from 'vitest';
import type { CurveType, Point } from '../engine';
import {
  type Design,
  EMPTY_DESIGN,
  moveShape,
  resizeShape,
  restyle,
  scaleShape,
  shapeBetween,
  sizeHandle,
} from './index';

const at = (x: number, y: number): Point => ({ x, y });

/** One member from the origin, 4 m long and 2 m wide. */
function design(curve: CurveType, end = at(4, 0)): Design {
  const stations = [at(0, 0), end].map((position) => ({ position, height: 2 }));
  return {
    ...EMPTY_DESIGN,
    structure: { members: [{ material: 'steel', curve, stations }], joints: [] },
    selection: { member: 0, point: 1 },
  };
}
const heights = (after: Design) => after.structure.members[0]?.stations.map(({ height }) => height);

describe('even shapes', () => {
  // The sides of a regular one have the same length, by the corners that the core gives it.
  test('have equal sides', () => {
    const [start, end] = [at(0, 0), at(1, 0)];
    const width = (shape: Parameters<typeof shapeBetween>[0]) =>
      shapeBetween(shape, 'steel', start, end).stations[0]?.height ?? 0;
    const triangle = width('triangle');
    expect(Math.hypot(1, triangle / 2)).toBeCloseTo(triangle);
    // From an end to the corner a quarter along, and then half its length.
    expect(Math.hypot(0.25, width('hexagon') / 2)).toBeCloseTo(0.5);
    expect(width('oval')).toBe(1);
    expect(width('octagon')).toBe(1);
  });
});

test('scaling keeps the proportions, down to the least width', () => {
  expect(heights(scaleShape(design('oval'), at(0, 6), 0.1))).toEqual([3, 3]);
  expect(heights(scaleShape(design('oval'), at(1, 0), 0.8))).toEqual([0.8, 0.8]);
  const before = design('oval');
  expect(scaleShape(before, at(0, 0), 0.1)).toBe(before);
  expect(scaleShape(before, at(4, 0), 0.1)).toBe(before);
});

test('only shapes are moved or resized as a whole', () => {
  const steps = { sizeStep: 0.1, least: 0.1 };
  const straight = design('straight');
  expect(moveShape(straight, at(1, 1))).toBe(straight);
  expect(resizeShape(straight, 1, steps)).toBe(straight);
  expect(sizeHandle(straight, 1)).toBeNull();
  const oval = design('oval');
  expect(moveShape(oval, at(0, 0))).toBe(oval);
  expect(resizeShape(oval, 2.04, steps)).toBe(oval);
  expect(heights(resizeShape(oval, 2.06, steps))).toEqual([2.1, 2.1]);
});

test.each([
  ['level', at(4, 0), at(2, 3)],
  ['drawn to the left', at(-4, 0), at(-2, 3)],
  ['upright', at(0, 4), at(3, 2)],
  ['drawn down', at(0, -4), at(3, -2)],
])('the dot is above a shape that is %s, or right of an upright one', (_, end, dot) => {
  expect(sizeHandle(design('oval', end), 2)?.at).toEqual(dot);
});

test('a shape with two ends can become another, but no path or circle', () => {
  const curveOf = (before: CurveType, asked: CurveType) =>
    restyle(design(before), { curve: asked }, () => 1).structure.members[0]?.curve;
  expect(curveOf('oval', 'triangle')).toBe('triangle');
  expect(curveOf('oval', 'smooth')).toBe('oval');
  expect(curveOf('oval', 'circle')).toBe('oval');
  expect(curveOf('smooth', 'oval')).toBe('smooth');
});

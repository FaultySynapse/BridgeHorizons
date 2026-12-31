import { expect, test } from 'vitest';
import type { MemberShape, Station } from '../engine';
import { grainOf } from './grain';
import { slabGeometry } from './member-geometry';

const axis = (...points: [number, number][]): Station[] =>
  points.map(([x, y]) => ({ position: { x, y }, height: 1 }));

test('measures along a bent member and across it', () => {
  const grain = grainOf(axis([0, 0], [4, 0], [4, 3]));
  expect(grain({ x: 1, y: 0.5 })).toEqual([1, 0.5]);
  expect(grain({ x: 3.5, y: 2 })).toEqual([6, 0.5]);
  expect(grain({ x: 4.2, y: 3 })[0]).toBeCloseTo(7);
});

test('a circle, or an axis with a point twice, has a grain too', () => {
  expect(grainOf(axis([5, 5]))({ x: 1, y: 2 })).toEqual([1, 2]);
  expect(grainOf(axis([0, 0], [0, 0], [2, 0]))({ x: 1, y: 0 })).toEqual([1, 0]);
});

test('texture coordinates of a solid are in metres on every side', () => {
  const shape: MemberShape = {
    material: 'timber',
    areas: [{ outline: new Float64Array([0, -0.5, 6, -0.5, 6, 0.5, 0, 0.5]), holes: [] }],
    middles: [],
    path: [],
    axis: axis([0, 0], [6, 0]),
  };
  const uv = slabGeometry(shape, 1, 3).getAttribute('uv');
  const [us, vs] = [0, 1].map((k) =>
    Array.from({ length: uv.count }, (_, i) => uv.getComponent(i, k)),
  );
  // The ends go into the depth instead, from the back to the front.
  expect([Math.min(...(us ?? [])), Math.max(...(us ?? []))]).toEqual([0, 9]);
  // From the lower edge at the back to the upper edge at the front.
  expect([Math.min(...(vs ?? [])), Math.max(...(vs ?? []))]).toEqual([-0.5, 3.5]);
});

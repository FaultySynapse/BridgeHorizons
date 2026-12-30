import { expect, test } from 'vitest';
import type { Point } from '../../engine';
import {
  areaOf,
  axisOf,
  cutUp,
  hull,
  length,
  minus,
  signedArea,
  stretches,
  strip,
  tidy,
} from './plane';

const box = (left: number, low: number, right: number, high: number): Point[] => [
  { x: left, y: low },
  { x: right, y: low },
  { x: right, y: high },
  { x: left, y: high },
];
const long = (points: readonly Point[]) =>
  points.slice(1).reduce((sum, at, i) => sum + length(minus(at, points[i] ?? at)), 0);

test('finds the parts of an edge that are inside of another shape, and those that are not', () => {
  const beam = box(-5, 0, 5, 1);
  const post = areaOf(box(-1, 0.5, 1, 4));
  const inside = stretches(beam, [post], 'inside');
  expect(inside.map(({ points }) => long(points))).toEqual([2]);
  const [outside, ...more] = stretches(beam, [post], 'outside');
  expect(more).toEqual([]);
  // All around, without the two metres under the post.
  expect(long(outside?.points ?? [])).toBeCloseTo(20);
  expect(outside?.closed).toBe(false);
  // The way in is up from the lower edge, and down from the upper one.
  for (const [i, { y }] of (outside?.points ?? []).entries()) {
    expect(Math.sign(outside?.inwards[i]?.y ?? 0)).toBe(y === 0 ? 1 : -1);
  }
});

test('an edge that nothing covers stays closed, whichever way it runs', () => {
  for (const ring of [box(0, 0, 4, 2), box(0, 0, 4, 2).reverse()]) {
    const [whole] = stretches(ring, [], 'outside');
    expect(whole?.closed).toBe(true);
    if (!whole) return;
    // A frame that is 0.5 m wide.
    expect(Math.abs(signedArea(strip(whole, 0, 0.5)))).toBeCloseTo(4 * 2 - 3 * 1);
  }
});

test('the hull leaves out what is inside, and is anticlockwise', () => {
  const corners = hull([...box(0, 0, 2, 2), { x: 1, y: 1 }, { x: 1, y: 0 }]);
  expect(corners).toHaveLength(4);
  expect(signedArea(corners)).toBeCloseTo(4);
});

test('drops corners that make no difference', () => {
  const ring = [...box(0, 0, 2, 2), { x: 0, y: 1 }, { x: 0, y: 1 }];
  expect(tidy(ring)).toHaveLength(4);
});

test('finds places along a bent middle line, with the height there', () => {
  const at = (x: number, y: number, height: number) => ({ position: { x, y }, height });
  const axis = axisOf([at(0, 0, 1), at(4, 0, 1), at(4, 4, 3)]);
  expect(axis.length).toBe(8);
  expect(axis.at(6)).toMatchObject({ at: { x: 4, y: 2 }, way: { x: 0, y: 1 }, height: 2 });
  expect(axis.nearest({ x: 5, y: 1 }).s).toBeCloseTo(5);
});

test('cuts up an open line', () => {
  const [line] = stretches(box(-5, 0, 5, 1), [areaOf(box(-1, 0.5, 1, 4))], 'inside');
  const parts = line ? cutUp(line, [areaOf(box(-0.5, 0, 0.25, 4))], 'outside') : [];
  expect(parts.map(({ points }) => long(points))).toEqual([0.75, 0.5]);
});

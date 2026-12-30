import { Box3, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { postsOn, Railings } from './railings';

const level = [-3, 0, 1, 0, 1, 0, 5, 0];
const places = (posts: { x: number; y: number }[]) =>
  posts.map(({ x, y }) => [x, y]).sort(([a = 0], [b = 0]) => a - b);

test('posts stand at even steps and at both ends, once each', () => {
  expect(places(postsOn(level, level))).toEqual([-3, -2, 0, 2, 4, 5].map((x) => [x, 0]));
  // The same for a road given from right to left.
  const back = [5, 0, 1, 0, 1, 0, -3, 0];
  expect(places(postsOn(back, back))).toEqual(places(postsOn(level, level)));
});

test('an end close to a post gets no other one', () => {
  const line = [0.1, 0, 4, 0];
  expect(places(postsOn(line, line))).toEqual([
    [0.1, 0],
    [2, 0],
    [4, 0],
  ]);
});

test('posts move with the road, and a break adds one to each side of it', () => {
  const broken = [-3, 0, 1, -2, 1.5, 3, 5.5, 3];
  expect(places(postsOn(broken, level))).toEqual([
    [-3, 0],
    [-2, -0.5],
    [0, -1.5],
    [1, -2],
    [1.5, 3],
    [2.5, 3],
    [4.5, 3],
    [5.5, 3],
  ]);
});

test('they line both edges, and leave the road itself free', () => {
  const railings = new Railings(1.9);
  railings.set(level, level, 1);
  const shown = () => {
    const { geometry } = railings.object;
    const position = geometry.getAttribute('position');
    const corners = Array.from(geometry.index?.array ?? []).slice(0, geometry.drawRange.count);
    return corners.map((i) => new Vector3().fromBufferAttribute(position, i));
  };
  for (const { z } of shown()) expect(Math.abs(z)).toBeGreaterThanOrEqual(1.9 - 1e-6);
  const { min, max } = new Box3().setFromPoints(shown());
  expect([min.x, max.x]).toEqual([-3.03, 5.03].map((x) => expect.closeTo(x)));
  expect(max.z).toBeCloseTo(-min.z);
  expect(max.y).toBeCloseTo(1);
  // Nothing of the longer road stays behind.
  railings.set([0, 0, 1, 0], [0, 0, 1, 0], 0.5);
  expect(new Box3().setFromPoints(shown()).max.x).toBeCloseTo(1.03);
  expect(railings.object.material.opacity).toBe(0.5);
  railings.set([], [], 1);
  expect(railings.object.visible).toBe(false);
});

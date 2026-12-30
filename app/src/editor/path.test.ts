import { expect, test } from 'vitest';
import type { Station } from '../engine';
import { nearestOnPath, snapBetween } from './path';

const at = (x: number, y = 0) => ({ x, y });
const station = (x: number, y = 0, height = 1): Station => ({ position: at(x, y), height });

test('finds the place on a path, between which points it is, and the height there', () => {
  const stations = [station(0), station(4, 0, 2), station(4, 6, 3)];
  const path = [station(0), station(2, 0, 1.4), station(4, 0, 2), station(4, 6, 3)];
  const near = nearestOnPath(stations, path, at(3, 1));
  expect(near).toMatchObject({ index: 1, distance: 1, station: { position: at(3) } });
  expect(near?.station.height).toBeCloseTo(1.7);
  expect(nearestOnPath(stations, path, at(6, 3))).toEqual({
    index: 2,
    distance: 2,
    station: station(4, 3, 2.5),
  });
  // Past an end, the end is nearest.
  expect(nearestOnPath(stations, path, at(-3, 4))).toMatchObject({ index: 1, distance: 5 });
  expect(nearestOnPath(stations.slice(0, 1), path.slice(0, 1), at(0))).toBeNull();
});

test('tells the parts of a path that crosses itself apart', () => {
  const loop = [station(0), station(10), station(10, 5), station(5, 5), station(5, -5)];
  expect(nearestOnPath(loop, loop, at(3, 0.1))?.index).toBe(1);
  expect(nearestOnPath(loop, loop, at(5.1, 3))?.index).toBe(4);
});

test('snaps to the grid, and to the middle where that is not on it', () => {
  expect(snapBetween(at(2.3, 1.1), 1, at(0), at(5))).toEqual(at(2.5, 1));
  expect(snapBetween(at(2.2, 1.1), 1, at(0), at(5))).toEqual(at(2, 1));
  // The middle is on the grid, so there is nothing to add.
  expect(snapBetween(at(4.6, 2.2), 1, at(0), at(10))).toEqual(at(5, 2));
  expect(snapBetween(at(3.4, 2.2), 1, at(0), at(0))).toEqual(at(3, 2));
});

test('a place snapped to the middle of a slope is as far from both ends', () => {
  const [a, b] = [at(0), at(7, 4)];
  const { x, y } = snapBetween(at(2.5, 3.8), 1, a, b);
  expect(Math.hypot(x - a.x, y - a.y)).toBeCloseTo(Math.hypot(x - b.x, y - b.y));
  // By a whole step from the line between them.
  expect(Math.hypot(x - 3.5, y - 2)).toBeCloseTo(2);
});

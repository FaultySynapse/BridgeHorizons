import { expect, test } from 'vitest';
import { membersWithin, pointsWithin, pointWithin } from './hit';

const ring = (x0: number, y0: number, x1: number, y1: number) =>
  new Float64Array([x0, y1, x1, y1, x1, y0, x0, y0]);
const box = (...corners: Parameters<typeof ring>) => ({
  areas: [{ outline: ring(...corners), holes: [] }],
});

test('finds the nearest point within reach', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
  ];
  expect(pointWithin(points, { x: 2, y: 0 }, 5)).toBe(1);
  expect(pointWithin(points, { x: 2, y: 0 }, 0.5)).toBeNull();
});

test('finds a member from inside it, and from just outside', () => {
  const outlines = [box(0, 0, 10, 1), box(0, 5, 10, 6)];
  expect(membersWithin(outlines, { x: 5, y: 0.5 }, 0, 0)).toEqual([0]);
  expect(membersWithin(outlines, { x: 5, y: 4.5 }, 1, 0)).toEqual([1]);
  expect(membersWithin(outlines, { x: 5, y: 3 }, 1, 0)).toEqual([]);
  expect(membersWithin(outlines, { x: 12, y: 0.5 }, 1, 0)).toEqual([]);
});

test('the hollow of a bent member is not inside it', () => {
  const outline = new Float64Array([0, 0, 10, 0, 10, 1, 1, 1, 1, 10, 0, 10]);
  const corner = { areas: [{ outline, holes: [] }] };
  expect(membersWithin([corner], { x: 5, y: 5 }, 1, 0)).toEqual([]);
  expect(membersWithin([corner], { x: 0.5, y: 5 }, 0, 0)).toEqual([0]);
});

test('a hole is not inside a member', () => {
  const frame = { areas: [{ outline: ring(0, 0, 10, 10), holes: [ring(1, 1, 9, 9)] }] };
  expect(membersWithin([frame], { x: 0.5, y: 5 }, 0, 0)).toEqual([0]);
  expect(membersWithin([frame], { x: 5, y: 5 }, 1, 0)).toEqual([]);
  expect(membersWithin([frame], { x: 1.5, y: 5 }, 1, 0)).toEqual([0]);
});

test('finds all that are as near as the nearest, or hardly further away', () => {
  const members = [box(0, 0, 4, 4), box(2, 2, 6, 6), box(6.5, 0, 8, 8)];
  expect(membersWithin(members, { x: 3, y: 3 }, 1, 0)).toEqual([1, 0]);
  expect(membersWithin(members, { x: 5, y: 3 }, 1, 1)).toEqual([1, 0]);
  expect(membersWithin(members, { x: 6.2, y: 3 }, 1, 0.05)).toEqual([1]);
  expect(membersWithin(members, { x: 6.2, y: 3 }, 1, 0.2)).toEqual([1, 2]);
  expect(membersWithin(members, { x: 6.2, y: 3 }, 0.1, 0.2)).toEqual([]);
});

test('finds points that are as near as each other', () => {
  const points = [0, 1, 1.2].map((x) => ({ x, y: 0 }));
  expect(pointsWithin(points, { x: 0.9, y: 0 }, 1, 0.1)).toEqual([1]);
  expect(pointsWithin(points, { x: 0.9, y: 0 }, 1, 0.25)).toEqual([1, 2]);
  expect(pointsWithin(points, { x: 3, y: 0 }, 1, 9)).toEqual([]);
});

test('finds every piece of a member that is cut, and nothing of one that is all gone', () => {
  const [left] = box(0, 0, 4, 1).areas;
  const [right] = box(6, 0, 10, 1).areas;
  const cut = { areas: [left, right].flatMap((area) => area ?? []) };
  const members = [cut, { areas: [] }];
  expect(membersWithin(members, { x: 2, y: 0.5 }, 0, 0)).toEqual([0]);
  expect(membersWithin(members, { x: 8, y: 0.5 }, 0, 0)).toEqual([0]);
  expect(membersWithin(members, { x: 5, y: 0.5 }, 0.5, 0)).toEqual([]);
});

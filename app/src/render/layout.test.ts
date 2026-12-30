import { expect, test } from 'vitest';
import type { JointType, PartId } from '../engine';
import { type Laid, layOut } from './layout';

const ROOM = { front: 3, inner: 2, thickness: 0.4 };
const member = (height: number, more: Partial<Laid> = {}): Laid => ({
  circle: false,
  road: false,
  height,
  ...more,
});
const between = (a: number, b: number, type: JointType['type'] = 'bolted') => ({
  between: [{ member: a }, { member: b }] as [PartId, PartId],
  joint: { type } as JointType,
});

test('members that do not overlap are all in front', () => {
  const places = layOut([member(1), member(2)], [], ROOM);
  for (const { back, front } of places) {
    expect(front).toBe(3);
    expect(back).toBeCloseTo(2.6);
  }
});

test('members that overlap lie side by side, with the slender one in front', () => {
  for (const type of ['bolted', 'glued', 'slide', 'separate'] as const) {
    const [deep, slender] = layOut([member(2), member(1)], [between(0, 1, type)], ROOM);
    expect(slender?.front).toBe(3);
    expect(deep?.front).toBeCloseTo(slender?.back ?? 0);
  }
});

test('merged members share a layer, also through a third', () => {
  const joints = [between(0, 1, 'merged'), between(1, 2, 'merged'), between(2, 3)];
  const [a, b, c, other] = layOut([member(1), member(1), member(3), member(2)], joints, ROOM);
  expect(a).toEqual(b);
  expect(b).toEqual(c);
  expect(other?.front).toBe(3);
  expect(a?.front).toBeCloseTo(other?.back ?? 0);
});

test('road is furthest in, however slender it is', () => {
  const members = [member(0.2, { road: true }), member(1), member(2)];
  const joints = [between(0, 1), between(0, 2), between(1, 2)];
  const [road, slender, deep] = layOut(members, joints, ROOM);
  expect(road?.front).toBeCloseTo(deep?.back ?? 0);
  expect(deep?.front).toBeCloseTo(slender?.back ?? 0);
});

test('many layers get thinner, so that none reaches into the roadway', () => {
  const members = Array.from({ length: 8 }, (_, i) => member(i));
  const joints = members.flatMap((_, a) => members.slice(0, a).map((_, b) => between(a, b)));
  const places = layOut(members, joints, ROOM);
  expect(Math.min(...places.map(({ back }) => back))).toBeCloseTo(ROOM.inner);
  expect(new Set(places.map(({ front }) => front.toFixed(6))).size).toBe(8);
});

test('a circle reaches through all that it holds, and moves none of it', () => {
  const members = [member(1), member(2), member(0.5, { circle: true })];
  const joints = [between(0, 1, 'separate'), between(0, 2, 'slide'), between(2, 1, 'slide')];
  const [front, behind, circle] = layOut(members, joints, ROOM);
  expect(front?.front).toBe(3);
  expect(circle?.front).toBeGreaterThan(3);
  expect(circle?.back).toBeLessThan(behind?.back ?? 0);
});

test('the ground moves no member out of the front', () => {
  const joint = { between: [{ member: 0 }, { anchor: 0 }] as [PartId, PartId] };
  const [place] = layOut([member(1)], [{ ...joint, joint: { type: 'bolted' } }], ROOM);
  expect(place?.front).toBe(3);
});

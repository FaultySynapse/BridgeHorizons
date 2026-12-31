import { expect, test } from 'vitest';
import type { JointShape, Member, MemberArea, MemberShape } from './engine';
import { highlightOf } from './highlight';
import type { Choice, Drawn } from './tools';

const area = (x: number): MemberArea => ({
  outline: new Float64Array([x, 0, x + 1, 0, x + 1, 1]),
  holes: [],
});
const AREAS = [area(0), area(1), area(2)];
const REGION = area(9);
const DRAWN: Drawn = {
  members: AREAS.map(
    (_, y): Member => ({
      material: 'steel',
      curve: 'straight',
      stations: [0, 1].map((x) => ({ position: { x, y }, height: 1 })),
    }),
  ),
  shapes: AREAS.map((area) => ({ areas: [area] }) as unknown as MemberShape),
  trims: undefined,
  joints: [],
  parts: null,
  preview: false,
};
const joint = (between: JointShape['between']): Choice => ({
  kind: 'joint',
  joint: { between, region: REGION } as JointShape,
});
const member = (member: number): Choice => ({ kind: 'member', member });

test('fills what a press selects, and outlines the members involved', () => {
  const across = joint([{ member: 0 }, { member: 2 }]);
  expect(highlightOf({ target: across, among: [across] }, DRAWN)).toEqual({
    filled: [REGION],
    outlined: [AREAS[0], AREAS[2], REGION],
    point: null,
  });
  expect(highlightOf({ target: member(1), among: [member(1)] }, DRAWN)).toEqual({
    filled: [AREAS[1]],
    outlined: [AREAS[1]],
    point: null,
  });
  const point: Choice = { kind: 'point', member: 1, point: 1 };
  expect(highlightOf({ target: point, among: [point, member(0)] }, DRAWN)).toEqual({
    filled: [],
    outlined: [AREAS[1]],
    point: { x: 1, y: 1 },
  });
});

test('what an earlier press picked stays filled', () => {
  const picked = member(2);
  expect(
    highlightOf({ target: null, among: [member(0), member(1)], picked: [picked] }, DRAWN),
  ).toEqual({
    filled: [AREAS[2]],
    outlined: [AREAS[2], AREAS[0], AREAS[1]],
    point: null,
  });
  // Pointing at that again fills it once.
  expect(highlightOf({ target: picked, among: [picked], picked: [picked] }, DRAWN).filled).toEqual([
    AREAS[2],
  ]);
});

test('only outlines all that a press could mean, while that is not clear', () => {
  const among = [joint([{ member: 0 }, { anchor: 0 }]), member(0), member(1)];
  expect(highlightOf({ target: null, among }, DRAWN)).toEqual({
    filled: [],
    outlined: [AREAS[0], AREAS[1], REGION],
    point: null,
  });
  expect(highlightOf({ target: null, among: [] }, DRAWN).outlined).toEqual([]);
});

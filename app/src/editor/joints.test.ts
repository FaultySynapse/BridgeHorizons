import { expect, test } from 'vitest';
import type { JointSetting, Member, PartId } from '../engine';
import {
  changeHeight,
  type Design,
  EMPTY_DESIGN,
  finishMember,
  movePoint,
  removeMember,
  replaceMember,
} from '.';

const at = (x: number, y = 0) => ({ x, y });
const member = (y: number): Member => ({
  material: 'steel',
  curve: 'straight',
  stations: [0, 10].map((x) => ({ position: at(x, y), height: 1 })),
});
const pin = (a: PartId, b: PartId): JointSetting => ({
  between: [a, b],
  near: at(0),
  joint: { type: 'pinned', at: null },
});
const [first, second, third] = [{ member: 0 }, { member: 1 }, { member: 2 }];
const ground = { anchor: 1 };

const DESIGN: Design = {
  ...EMPTY_DESIGN,
  structure: {
    members: [member(0), member(1), member(2)],
    joints: [pin(first, second), pin(first, third), pin(third, ground)],
  },
  selection: { member: 1, point: 0 },
};

test('changing or adding a member keeps the choices for joints', () => {
  const { joints, members } = DESIGN.structure;
  const [before] = members as [Member];
  for (const after of [
    movePoint(DESIGN, at(3, 3)),
    changeHeight(DESIGN, 1, 0.25),
    replaceMember(DESIGN, before, member(9)),
    finishMember({ ...DESIGN, selection: null, draft: member(5) }),
  ]) {
    expect(after).not.toBe(DESIGN);
    expect(after.structure.joints).toBe(joints);
  }
});

test('removing a member drops its choices and the others follow their members', () => {
  const { joints } = removeMember(DESIGN).structure;
  expect(joints).toEqual([pin(first, second), pin(second, ground)]);
});

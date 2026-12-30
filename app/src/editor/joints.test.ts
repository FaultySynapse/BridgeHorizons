import { expect, test } from 'vitest';
import type { JointSetting, JointShape, Member, PartId } from '../engine';
import {
  changeHeight,
  chosen,
  type Design,
  EMPTY_DESIGN,
  finishMember,
  movePoint,
  notKept,
  removeMember,
  replaceMember,
  select,
  selectedJoint,
  selectJoint,
  setJoint,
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

test('choosing a type again replaces the first choice', () => {
  const place = { between: [second, first], near: at(0) } as const;
  const bolted = setJoint(DESIGN, place, { type: 'bolted' });
  expect(bolted.structure.joints).toHaveLength(3);
  expect(bolted.structure.joints[0]?.joint).toEqual({ type: 'bolted' });
  expect(setJoint(bolted, place, { type: 'bolted' })).toBe(bolted);
  expect(setJoint(DESIGN, place, { type: 'pinned', at: null })).toBe(DESIGN);
  expect(setJoint(DESIGN, place, { type: 'pinned', at: at(1) })).not.toBe(DESIGN);
  // Another place where the same two meet.
  const other = setJoint(DESIGN, { ...place, near: at(9) }, { type: 'bolted' });
  expect(other.structure.joints).toHaveLength(4);
});

test('the part that is kept in a sliding joint follows its member', () => {
  const place = { between: [first, third], near: at(0) } as const;
  const slides = setJoint(DESIGN, place, { type: 'slide', kept: third });
  expect(slides.structure.joints[1]?.joint).toEqual({ type: 'slide', kept: third });
  expect(setJoint(slides, place, { type: 'slide', kept: third })).toBe(slides);
  expect(setJoint(slides, place, { type: 'slide', kept: first })).not.toBe(slides);
  expect(setJoint(slides, place, { type: 'slide', kept: null })).not.toBe(slides);
  // The third moves up when the second goes.
  const { joints } = removeMember(slides).structure;
  expect(joints[0]?.joint).toEqual({ type: 'slide', kept: second });
});

test('the other part of a sliding joint is the one that is not kept', () => {
  const joint = { between: [first, ground], kept: first } as JointShape;
  expect(notKept(joint)).toBe(ground);
  expect(notKept({ ...joint, kept: ground })).toBe(first);
});

test('choosing a sliding joint stores which part is kept', () => {
  const joint = { between: [first, second], kept: second } as JointShape;
  expect(chosen(joint, { type: 'slide', kept: null })).toEqual({ type: 'slide', kept: second });
  expect(chosen(joint, { type: 'slide', kept: first })).toEqual({ type: 'slide', kept: first });
  expect(chosen(joint, { type: 'bolted' })).toEqual({ type: 'bolted' });
});

test('only one of a joint and a member is selected', () => {
  const place = { between: [first, second], near: at(0) } as const;
  const joint = selectJoint(DESIGN, place);
  expect(joint).toMatchObject({ selection: null, joint: place });
  expect(selectJoint(joint, place)).toBe(joint);
  expect(select(joint, null).joint).toBeNull();
  expect(select(joint, { member: 0, point: null }).joint).toBeNull();
  const drawing = { ...DESIGN, selection: null, draft: member(5) };
  expect(selectJoint(drawing, place)).toBe(drawing);
});

test('the selected joint is the nearest of the same parts', () => {
  const shape = (between: [PartId, PartId], x: number) => ({ between, near: at(x) }) as JointShape;
  const all = [shape([first, third], 1), shape([first, second], 7), shape([first, second], 2)];
  const design = selectJoint(DESIGN, { between: [first, second], near: at(0) });
  expect(selectedJoint(design, all)).toBe(all[2]);
  expect(selectedJoint(design, all.slice(0, 1))).toBeNull();
  expect(selectedJoint(DESIGN, all)).toBeNull();
});

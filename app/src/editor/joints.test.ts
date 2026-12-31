import { expect, test } from 'vitest';
import type { JointSetting, JointShape, Member, PartId } from '../engine';
import {
  addMember,
  changeHeight,
  chosen,
  type Design,
  EMPTY_DESIGN,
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
const apart = (a: PartId, b: PartId): JointSetting => ({
  between: [a, b],
  near: at(0),
  joint: { type: 'separate' },
});
const [first, second, third] = [{ member: 0 }, { member: 1 }, { member: 2 }];
const ground = { anchor: 1 };

const DESIGN: Design = {
  ...EMPTY_DESIGN,
  structure: {
    members: [member(0), member(1), member(2)],
    joints: [apart(first, second), apart(first, third), apart(third, ground)],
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
    addMember(DESIGN, member(5)),
  ]) {
    expect(after).not.toBe(DESIGN);
    expect(after.structure.joints).toBe(joints);
  }
});

test('removing a member drops its choices and the others follow their members', () => {
  const { joints } = removeMember(DESIGN).structure;
  expect(joints).toEqual([apart(first, second), apart(second, ground)]);
});

test('choosing a type again replaces the first choice', () => {
  const place = { between: [second, first], near: at(0) } as const;
  const bolted = setJoint(DESIGN, place, { type: 'bolted' });
  expect(bolted.structure.joints).toHaveLength(3);
  expect(bolted.structure.joints[0]?.joint).toEqual({ type: 'bolted' });
  expect(setJoint(bolted, place, { type: 'bolted' })).toBe(bolted);
  expect(setJoint(DESIGN, place, { type: 'separate' })).toBe(DESIGN);
  expect(setJoint(DESIGN, place, { type: 'bolted' })).not.toBe(DESIGN);
  // Another place where the same two meet.
  const other = setJoint(DESIGN, { ...place, near: at(9) }, { type: 'bolted' });
  expect(other.structure.joints).toHaveLength(4);
});

test.each(['glued', 'slide'] as const)(
  'the part that is kept in a %s joint follows its member',
  (type) => {
    const place = { between: [first, third], near: at(0) } as const;
    const cut = setJoint(DESIGN, place, { type, kept: third });
    expect(cut.structure.joints[1]?.joint).toEqual({ type, kept: third });
    expect(setJoint(cut, place, { type, kept: third })).toBe(cut);
    expect(setJoint(cut, place, { type, kept: first })).not.toBe(cut);
    expect(setJoint(cut, place, { type, kept: null })).not.toBe(cut);
    // The third moves up when the second goes.
    const { joints } = removeMember(cut).structure;
    expect(joints[0]?.joint).toEqual({ type, kept: second });
  },
);

test('a glued joint is not a sliding one, even if the same part is kept', () => {
  const place = { between: [first, third], near: at(0) } as const;
  const glued = setJoint(DESIGN, place, { type: 'glued', kept: third });
  expect(setJoint(glued, place, { type: 'slide', kept: third })).not.toBe(glued);
});

test('the other part of a sliding joint is the one that is not kept', () => {
  const joint = { between: [first, ground], kept: first } as JointShape;
  expect(notKept(joint)).toBe(ground);
  expect(notKept({ ...joint, kept: ground })).toBe(first);
});

test.each(['glued', 'slide'] as const)('choosing a %s joint stores which part is kept', (type) => {
  const joint = {
    between: [first, second],
    joint: { type: 'bolted' },
    kept: second,
  } as JointShape;
  expect(chosen(joint, { type, kept: null })).toEqual({ type, kept: second });
  expect(chosen(joint, { type, kept: first })).toEqual({ type, kept: first });
  expect(chosen(joint, { type: 'bolted' })).toEqual({ type: 'bolted' });
  // A member that is bolted to the ground sits in it, whichever of them is the stiffer.
  const seated = { ...joint, between: [first, ground], kept: first } as JointShape;
  expect(chosen(seated, { type, kept: null })).toEqual({ type, kept: null });
  const sliding = { ...seated, joint: { type: 'slide', kept: ground }, kept: ground } as JointShape;
  expect(chosen(sliding, { type, kept: null })).toEqual({ type, kept: ground });
});

test('only one of a joint and a member is selected', () => {
  const place = { between: [first, second], near: at(0) } as const;
  const joint = selectJoint(DESIGN, place);
  expect(joint).toMatchObject({ selection: null, joint: place });
  expect(selectJoint(joint, place)).toBe(joint);
  expect(select(joint, null).joint).toBeNull();
  expect(select(joint, { member: 0, point: null }).joint).toBeNull();
  const drawing = {
    ...DESIGN,
    selection: null,
    draft: { material: 'steel', curve: 'straight', side: 'middle', start: at(5) },
  } as const;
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

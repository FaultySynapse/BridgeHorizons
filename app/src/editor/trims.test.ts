import { expect, test } from 'vitest';
import type { MemberPart, Trim } from '../engine';
import { EMPTY_DESIGN, removeMember, renumberTrims, toggleTrim } from './index';

const trim = (member: number, over: number): Trim => ({
  member,
  inside: [{ member: over }],
  beside: [{ anchor: 0 }],
  nth: 0,
  of: 1,
});
const partOf = (member: number, toggled: Trim[]): MemberPart => ({
  member,
  area: { outline: new Float64Array(), holes: [] },
  isTrimmed: false,
  toggled,
});

test('cutting a part away or bringing it back leaves the trims of other members alone', () => {
  const structure = { members: [], joints: [], trims: [trim(4, 1), trim(1, 7)] };
  const cut = toggleTrim({ ...EMPTY_DESIGN, structure }, partOf(1, [trim(1, 7), trim(1, 9)]));
  expect(cut.structure.trims).toEqual([trim(4, 1), trim(1, 7), trim(1, 9)]);
  expect(toggleTrim(cut, partOf(1, [])).structure.trims).toEqual([trim(4, 1)]);
  expect(toggleTrim(EMPTY_DESIGN, partOf(1, [trim(1, 9)])).structure.trims).toEqual([trim(1, 9)]);
});

test('trims follow members to new indices', () => {
  const moved = renumberTrims([trim(0, 2)], (index) => 2 - index);
  expect(moved).toEqual([trim(2, 0)]);
});

test('deleting a member drops its trims and those that are known by it', () => {
  const member = { material: 'steel', curve: 'straight', stations: [] } as const;
  const members = [0, 1, 2, 3].map(() => ({ ...member, stations: [] }));
  const trims = [trim(0, 1), trim(1, 2), trim(2, 3), trim(3, 0)];
  const selection = { member: 1, point: null };
  const design = { ...EMPTY_DESIGN, structure: { members, joints: [], trims }, selection };
  expect(removeMember(design).structure.trims).toEqual([trim(1, 2), trim(2, 0)]);
});

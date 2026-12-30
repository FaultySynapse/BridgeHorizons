import { expect, test } from 'vitest';
import type { MemberPart, Trim } from '../engine';
import { EMPTY_DESIGN, removeMember, renumberTrims, trimNext } from './index';

const trim = (member: number, over: number): Trim => ({
  member,
  inside: [{ member: over }],
  beside: [{ anchor: 0 }],
  nth: 0,
  of: 1,
});
const AREA = { outline: new Float64Array(), holes: [] };

/** The part of each of these members where they overlap member 9, given what is trimmed. */
const partsOf = (members: number[], trims: Trim[]): MemberPart[] =>
  members.map((member) => {
    const isTrimmed = trims.some((other) => other.member === member);
    return { member, area: AREA, isTrimmed, toggled: isTrimmed ? [] : [trim(member, 9)] };
  });

/** Which members are trimmed after each of some presses at the place where they overlap. */
function press(members: number[], times: number, start: Trim[] = []): number[][] {
  let design = { ...EMPTY_DESIGN, structure: { members: [], joints: [], trims: start } };
  return Array.from({ length: times }, () => {
    const before = design.structure.trims;
    const next = trimNext(design, partsOf(members, before));
    design = {
      ...next,
      structure: { ...next.structure, trims: next.structure.trims ?? [] },
    } as typeof design;
    return design.structure.trims.map(({ member }) => member).sort();
  });
}

test('a press cuts one part away, and the next brings it back', () => {
  expect(press([1], 3)).toEqual([[1], [], [1]]);
});

test('where members overlap, presses go from one to the next, to all and to none', () => {
  expect(press([2, 1], 5)).toEqual([[2], [1], [1, 2], [], [2]]);
  expect(press([3, 2, 1], 5)).toEqual([[3], [2], [1], [1, 2, 3], []]);
  // Two of three cannot come from presses here, but can from elsewhere.
  expect(press([3, 2, 1], 1, [trim(2, 9), trim(3, 9)])).toEqual([[]]);
});

test('leaves the trims of other members alone, and does nothing where there is no part', () => {
  expect(press([1], 2, [trim(4, 1)])).toEqual([[1, 4], [4]]);
  expect(trimNext(EMPTY_DESIGN, [])).toBe(EMPTY_DESIGN);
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

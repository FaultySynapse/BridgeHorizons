import { describe, expect, test } from 'vitest';
import type { JointSetting, Member, Point } from '../engine';
import { addCopies, changeCopies, fittingTimes } from './copies';
import { type Design, EMPTY_DESIGN, select } from './design';
import { confirmPattern, dropPattern } from './pattern-edits';

const at = (x: number, y: number): Point => ({ x, y });
const member = (from: Point, to: Point, more: Partial<Member> = {}): Member => ({
  material: 'steel',
  curve: 'straight',
  stations: [from, to].map((position) => ({ position, height: 0.5 })),
  ...more,
});

/** A deck, a post on it and a brace from that. The post is glued to the deck and bolted to the brace. */
const DECK = member(at(0, 0), at(20, 0), { road: true });
const POST = member(at(2, 0), at(2, 3), { placement: 'left' });
const BRACE = member(at(2, 3), at(4, 0), { material: 'timber' });
const JOINTS: JointSetting[] = [
  {
    between: [{ member: 0 }, { member: 1 }],
    near: at(2, 0),
    joint: { type: 'glued', kept: { member: 1 } },
  },
  { between: [{ member: 2 }, { member: 1 }], near: at(2, 3), joint: { type: 'separate' } },
  { between: [{ member: 0 }, { anchor: 0 }], near: at(0, 0), joint: { type: 'separate' } },
];
const BEFORE: Design = {
  ...EMPTY_DESIGN,
  structure: { members: [DECK, POST, BRACE], joints: JOINTS },
};
const TWICE = addCopies(BEFORE, { originals: [1, 2], step: at(4, 1), count: 2 });

describe('copies', () => {
  test('lie at equal steps, and are like the originals in all else', () => {
    expect(TWICE.structure.members).toEqual([
      DECK,
      POST,
      BRACE,
      member(at(6, 1), at(6, 4), { placement: 'left' }),
      member(at(6, 4), at(8, 1), { material: 'timber' }),
      member(at(10, 2), at(10, 5), { placement: 'left' }),
      member(at(10, 5), at(12, 2), { material: 'timber' }),
    ]);
    expect(TWICE.copies).toMatchObject({ count: 2, size: 4 });
  });

  test('are joined like the originals, to each other and to what was not copied', () => {
    expect(TWICE.structure.joints.slice(0, 3)).toEqual(JOINTS);
    expect(TWICE.structure.joints.slice(3)).toEqual([
      {
        between: [{ member: 0 }, { member: 3 }],
        near: at(6, 1),
        joint: { type: 'glued', kept: { member: 3 } },
      },
      { between: [{ member: 4 }, { member: 3 }], near: at(6, 4), joint: { type: 'separate' } },
      {
        between: [{ member: 0 }, { member: 5 }],
        near: at(10, 2),
        joint: { type: 'glued', kept: { member: 5 } },
      },
      { between: [{ member: 6 }, { member: 5 }], near: at(10, 5), joint: { type: 'separate' } },
    ]);
  });

  test('change in number, and leave nothing behind when they are taken back', () => {
    const once = changeCopies(TWICE, 1);
    expect(once.structure.members).toEqual(TWICE.structure.members.slice(0, 5));
    expect(once.structure.joints).toEqual(TWICE.structure.joints.slice(0, 5));
    expect(changeCopies(once, 2)).toEqual(TWICE);
    expect(changeCopies(TWICE, 2)).toBe(TWICE);
    expect(dropPattern(TWICE)).toEqual(BEFORE);
  });

  test('are done once the player goes on', () => {
    expect(confirmPattern(TWICE)).toEqual({ ...TWICE, copies: null });
    expect(select(TWICE, { member: 1, point: null }).copies).toBeNull();
    expect(changeCopies(confirmPattern(TWICE), 1)).toEqual(confirmPattern(TWICE));
  });

  test('need something to copy, and another place for it', () => {
    expect(addCopies(BEFORE, { originals: [1], step: at(0, 0), count: 1 })).toBe(BEFORE);
    expect(addCopies(BEFORE, { originals: [], step: at(1, 0), count: 1 })).toBe(BEFORE);
    expect(addCopies(BEFORE, { originals: [9], step: at(1, 0), count: 1 })).toBe(BEFORE);
  });
});

test('there is a limit to the times and to the members, but one copy is always possible', () => {
  const limits = { mostTimes: 20, mostMembers: 60 };
  expect(fittingTimes(0, 1, limits)).toBe(1);
  expect(fittingTimes(21, 1, limits)).toBe(20);
  expect(fittingTimes(9, 10, limits)).toBe(6);
  expect(fittingTimes(2, 90, limits)).toBe(1);
});

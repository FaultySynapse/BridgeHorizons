import { expect, test } from 'vitest';
import type { Member, Point } from '../engine';
import { addCopies, changeCopies } from './copies';
import { type Design, EMPTY_DESIGN } from './design';
import { type PatternKind, railsInBox } from './pattern';
import { addPattern, confirmPattern } from './pattern-edits';
import { canMovePattern, movePattern, movePatternPoint, patternPoints } from './pattern-points';
import type { Rails } from './rails';

const at = (x: number, y: number): Point => ({ x, y });
const line = (from: Point, to: Point): Member => ({
  material: 'steel',
  curve: 'straight',
  stations: [from, to].map((position) => ({ position, height: 0.2 })),
});
const DECK = line(at(0, 0), at(20, 0));
const WITH_DECK: Design = { ...EMPTY_DESIGN, structure: { members: [DECK], joints: [] } };

function truss(kind: PatternKind = 'zigzag'): Design {
  const rails = railsInBox(at(0, 2), at(12, 5), 0.2, 2) as Rails;
  const pattern = {
    kind,
    material: 'steel',
    count: 4,
    height: 0.2,
    rails,
    ownRails: true,
  } as const;
  return addPattern(WITH_DECK, pattern);
}

const places = (design: Design) => patternPoints(design).map((point) => point.at);
const positions = ({ structure }: Design) =>
  structure.members.map(({ stations }) => stations.map(({ position }) => position));

test('a truss has its four corners as points', () => {
  expect(places(truss())).toEqual([at(0, 2), at(12, 2), at(0, 5), at(12, 5)]);
  expect(patternPoints(confirmPattern(truss()))).toEqual([]);
});

test('each corner moves on its own, and the members follow', () => {
  const before = truss('posts');
  for (const [index, to] of [at(-2, 1), at(15, 1), at(1, 7), at(12, 3)].entries()) {
    const after = movePatternPoint(before, index, to);
    expect(places(after)).toEqual(places(before).with(index, to));
    expect(after.pattern?.count).toBe(4);
    expect(after.structure.members[0]).toBe(DECK);
  }
  // Drawn 3 m deep, and now 1 m at one end.
  const ends = positions(movePatternPoint(before, 3, at(12, 3)));
  expect(ends).toContainEqual([at(12, 2), at(12, 3)]);
  expect(ends).toContainEqual([at(0, 2), at(0, 5)]);
});

const KINDS: PatternKind[] = ['posts', 'zigzag', 'braced', 'crossed'];

test('two corners can meet, and both sides run to that tip', () => {
  for (const kind of KINDS) {
    const tip = movePatternPoint(truss(kind), 3, at(12, 2));
    const [, lower, upper] = positions(tip);
    expect(lower?.at(-1), kind).toEqual(at(12, 2));
    expect(upper?.at(-1), kind).toEqual(at(12, 2));
    for (const [from, to] of positions(tip)) expect(from).not.toEqual(to);
  }
});

test('a side that is only a point makes a fan, without any member twice', () => {
  for (const kind of KINDS) {
    const fan = movePatternPoint(movePatternPoint(truss(kind), 2, at(6, 5)), 3, at(6, 5));
    const names = positions(fan).map((ends) =>
      ends
        .map(({ x, y }) => `${x} ${y}`)
        .sort()
        .join(),
    );
    expect(names.length, kind).toBeGreaterThan(3);
    expect(new Set(names).size, kind).toBe(names.length);
  }
});

test('stays as it is where nothing would be left of it, or nothing changes', () => {
  const before = truss();
  expect(movePatternPoint(before, 3, at(12, 5))).toBe(before);
  expect(movePatternPoint(before, 9, at(1, 1))).toBe(before);
  expect(movePattern(before, at(0, 0))).toBe(before);
  const flat = movePatternPoint(before, 2, at(0, 2));
  expect(movePatternPoint(flat, 3, at(12, 2))).toBe(flat);
});

test('a truss moves as a whole, and nothing else does', () => {
  const before = truss();
  const after = movePattern(before, at(0.25, -0.5));
  expect(positions(after)).toEqual(
    positions(before).map((stations, i) =>
      i === 0 ? stations : stations.map(({ x, y }) => at(x + 0.25, y - 0.5)),
    ),
  );
});

function fill(a: Member, b: Member, kind: PatternKind = 'posts'): Design {
  const rails: Rails = [a.stations, b.stations];
  const before = { ...EMPTY_DESIGN, structure: { members: [a, b], joints: [] } };
  const pattern = {
    kind,
    material: 'steel',
    count: 4,
    height: 0.2,
    rails,
    ownRails: false,
  } as const;
  return addPattern(before, pattern);
}

test('a pattern between other members stays with them, and both its sides end together', () => {
  const filled = fill(DECK, line(at(2, 5), at(20, 5)));
  expect(places(filled)).toEqual([at(2, 0), at(20, 0), at(2, 5), at(20, 5)]);
  expect(canMovePattern(filled)).toBe(false);
  expect(movePattern(filled, at(1, 0))).toBe(filled);
  // Beside the member, so what counts is how far along it is.
  const less = movePatternPoint(filled, 3, at(10, 7));
  expect(places(less)).toEqual([at(2, 0), at(10, 0), at(2, 5), at(10, 5)]);
  const posts = positions(less).slice(2);
  expect(posts.map(([from]) => from?.x)).toEqual([2, 4, 6, 8, 10]);
  expect(less.structure.members.slice(0, 2)).toEqual(filled.structure.members.slice(0, 2));
  // Not past the end of either, nor past its other end.
  expect(places(movePatternPoint(less, 1, at(40, 0)))).toEqual(places(filled));
  expect(movePatternPoint(less, 1, at(1, 0))).toBe(less);
});

test('on a mast and a deck, each end moves on its own, also where they meet', () => {
  const filled = fill(DECK, line(at(0, 0), at(0, 10)), 'posts');
  expect(places(filled)).toEqual([at(0, 0), at(20, 0), at(0, 0), at(0, 10)]);
  const higher = movePatternPoint(filled, 0, at(0, 4));
  expect(places(higher)).toEqual([at(0, 0), at(20, 0), at(0, 4), at(0, 10)]);
  const further = movePatternPoint(higher, 0, at(8, 0));
  expect(places(further)).toEqual([at(8, 0), at(20, 0), at(0, 4), at(0, 10)]);
  expect(positions(further).slice(2)).toContainEqual([at(8, 0), at(0, 4)]);
});

test('both sides of a mast in the middle of a deck change alike', () => {
  const filled = fill(DECK, line(at(10, 0), at(10, 8)));
  const ends = places(filled);
  const less = movePatternPoint(
    filled,
    ends.findIndex(({ x }) => x === 20),
    at(15, 0),
  );
  const xs = places(less).map(({ x }) => x);
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([5, 15]);
});

test('copies have the place of the first one, and keep their number', () => {
  const copies = changeCopies(
    addCopies(WITH_DECK, { originals: [0], step: at(0, 3), count: 1 }),
    2,
  );
  expect(patternPoints(copies)).toEqual([{ at: at(10, 3), from: at(10, 0) }]);
  const moved = movePatternPoint(copies, 0, at(11, 4));
  expect(moved.copies).toMatchObject({ step: at(1, 4), count: 2 });
  expect(positions(moved)[2]).toEqual([at(2, 8), at(22, 8)]);
  expect(movePattern(copies, at(0.25, 0)).copies?.step).toEqual(at(0.25, 3));
  // Right on top of what they are of.
  expect(movePatternPoint(copies, 0, at(10, 0))).toBe(copies);
});

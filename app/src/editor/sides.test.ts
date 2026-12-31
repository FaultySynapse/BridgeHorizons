import { expect, test } from 'vitest';
import type { Member, Point } from '../engine';
import {
  type Design,
  EMPTY_DESIGN,
  memberBetween,
  placementOn,
  restyle,
  type Side,
  sideOf,
  slopeOf,
} from '.';

const at = (x: number, y = 0): Point => ({ x, y });
const SIDES: Side[] = ['above', 'middle', 'below'];

function draw(side: Side, from: Point, to: Point): Member {
  const member = memberBetween({ material: 'steel', curve: 'straight', side }, from, to, 1);
  if (!member) throw new Error('No member');
  return member;
}

const selected = (member: Member): Design => ({
  ...EMPTY_DESIGN,
  structure: { members: [member], joints: [] },
  selection: { member: 0, point: null },
});

const SAME = { usual: 1, step: 0.05, lowest: 0.05 };

test('above is up on screen, whichever way a member is drawn', () => {
  expect(placementOn('above', at(0), at(5))).toBe('left');
  expect(placementOn('above', at(5), at(0))).toBe('right');
  expect(placementOn('below', at(0), at(5))).toBe('right');
  expect(placementOn('below', at(5), at(0))).toBe('left');
  expect(placementOn('middle', at(5), at(0))).toBe('centred');
});

test('on an upright member above is to the left, whichever way it is drawn', () => {
  // Seen from below, the left is on the left. Seen from above, it is on the right.
  expect(placementOn('above', at(0, 0), at(0, 5))).toBe('left');
  expect(placementOn('above', at(0, 5), at(0, 0))).toBe('right');
});

test('a member tells the side that it was drawn on', () => {
  const ends = [at(5), at(-5), at(0, 5), at(0, -5), at(1, 5), at(-1, 5), at(1, -5), at(-1, -5)];
  for (const side of SIDES) {
    for (const end of ends) expect(sideOf(draw(side, at(0), end))).toBe(side);
  }
  const { placement: _, ...old } = draw('middle', at(0), at(5));
  expect(sideOf(old)).toBe('middle');
});

test('tells steep members from level ones, and which way they lean', () => {
  const slope = (to: Point) => slopeOf(draw('middle', at(0), to));
  expect([at(5, 5), at(-5, 5), at(5, -5), at(-5)].map(slope)).toEqual(Array(4).fill('level'));
  expect([at(4, 5), at(-4, -5), at(0, 5), at(0, -5)].map(slope)).toEqual(Array(4).fill('rising'));
  expect([at(-4, 5), at(4, -5)].map(slope)).toEqual(['falling', 'falling']);
});

test('changing sides moves the material and leaves the points', () => {
  const before = selected(draw('middle', at(5), at(0)));
  const after = restyle(before, { side: 'below' }, () => SAME);
  const [was, is] = [before, after].map(({ structure }) => structure.members[0]);
  expect(is).toEqual({ ...was, placement: 'left' });
  expect(restyle(after, { side: 'below' }, () => SAME)).toBe(after);
  const thinner = restyle(after, { material: 'cable', side: 'above' }, (material) =>
    material === 'cable' ? { ...SAME, usual: 0.2 } : SAME,
  );
  const [cable] = thinner.structure.members;
  expect(cable).toMatchObject({ material: 'cable', placement: 'right' });
  expect(cable?.stations.map(({ height }) => height)).toEqual([0.2, 0.2]);
});

test('a ready-made shape has no sides', () => {
  const stations = [at(0), at(5)].map((position) => ({ position, height: 1 }));
  for (const shape of [
    { curve: 'circle', stations: stations.slice(1) },
    { curve: 'oval', stations },
  ] as const) {
    const before = selected({ material: 'steel', ...shape, stations: [...shape.stations] });
    expect(restyle(before, { side: 'above' }, () => SAME)).toBe(before);
    const timber = restyle(before, { material: 'timber', side: 'above' }, () => SAME);
    expect(timber.structure.members[0]).not.toHaveProperty('placement');
  }
});

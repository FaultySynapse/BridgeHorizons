import { describe, expect, test } from 'vitest';
import type { Member, Placement } from '../engine';
import { arch, type Design, EMPTY_DESIGN, moveMember, thicken } from '.';

const STEPS = { step: 0.25, lowest: 0.25 };
const at = (x: number, y = 0) => ({ x, y });

/** A selected member with points at these places along it, as thick as this. */
function design(
  points: [x: number, height: number][],
  placement: Placement = 'left',
  point: number | null = null,
): Design {
  const stations = points.map(([x, height]) => ({ position: at(x), height }));
  const member: Member = { material: 'steel', curve: 'straight', stations, placement };
  return {
    ...EMPTY_DESIGN,
    structure: { members: [member], joints: [] },
    selection: { member: 0, point },
  };
}

const stations = ({ structure }: Design) => structure.members[0]?.stations ?? [];
const heights = (d: Design) => stations(d).map(({ height }) => height);

describe('thickness', () => {
  test('changes every point by the same, in whole steps', () => {
    const before = design([
      [0, 1],
      [5, 2],
      [10, 1.5],
    ]);
    expect(heights(thicken(before, 0.6, STEPS))).toEqual([1.5, 2.5, 2]);
    expect(heights(thicken(before, -0.6, STEPS))).toEqual([0.5, 1.5, 1]);
    expect(thicken(before, 0.2, STEPS)).toBe(before);
    expect(thicken(before, -0.2, STEPS)).toBe(before);
  });

  test('stops at the thinnest and keeps the shape', () => {
    const before = design([
      [0, 0.75],
      [5, 2],
    ]);
    expect(heights(thicken(before, -9, STEPS))).toEqual([0.25, 1.5]);
    expect(thicken(thicken(before, -9, STEPS), -1, STEPS)).toEqual(thicken(before, -9, STEPS));
  });

  test('brings the edges onto the grid, on whichever side of the line they are', () => {
    // With 1.25 m, an edge would be 0.625 m from the line.
    const centred = design(
      [
        [0, 1.25],
        [5, 1.25],
      ],
      'centred',
    );
    expect(heights(thicken(centred, 0.25, STEPS))).toEqual([1.5, 1.5]);
    expect(heights(thicken(centred, 0.7, STEPS))).toEqual([1.5, 1.5]);
    expect(heights(thicken(centred, 0.75, STEPS))).toEqual([2, 2]);
    expect(heights(thicken(centred, -0.25, STEPS))).toEqual([1, 1]);
    const above = design([
      [0, 1.25],
      [5, 1.25],
    ]);
    expect(heights(thicken(above, 0.25, STEPS))).toEqual([1.5, 1.5]);
  });

  test('can change only one point', () => {
    const before = design(
      [
        [0, 1],
        [5, 2],
        [10, 3],
      ],
      'left',
      1,
    );
    expect(heights(thicken(before, 0.5, STEPS, 1))).toEqual([1, 2.5, 3]);
    expect(heights(thicken(before, -9, STEPS, 1))).toEqual([1, 0.25, 3]);
    expect(heights(thicken(before, 0.5, STEPS))).toEqual([1.5, 2.5, 3.5]);
  });

  test('takes every step of a cable, whose steps are not exact', () => {
    let cable = design(
      [
        [0, 0.05],
        [5, 0.05],
      ],
      'centred',
    );
    const seen: (number | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      cable = thicken(cable, 0.1, { step: 0.05, lowest: 0.05 });
      seen.push(heights(cable)[0]);
    }
    expect(seen).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
  });
});

describe('arch', () => {
  test('thickens the ends along a parabola, and leaves the middle', () => {
    const before = design([
      [0, 1],
      [2.5, 1],
      [5, 1],
      [10, 1],
    ]);
    expect(heights(arch(before, 1, STEPS))).toEqual([2, 1.25, 1, 2]);
  });

  test('gives a member with two points one in the middle, once it does something', () => {
    const before = design(
      [
        [0, 1],
        [10, 2],
      ],
      'left',
      1,
    );
    expect(arch(before, 0.1, STEPS)).toBe(before);
    const after = arch(before, 0.5, STEPS);
    expect(stations(after)).toEqual([
      { position: at(0), height: 1.5 },
      { position: at(5), height: 1.5 },
      { position: at(10), height: 2.5 },
    ]);
    expect(after.selection).toEqual({ member: 0, point: null });
  });

  test('down makes the ends thinner than the middle, no further than the thinnest', () => {
    const before = design([
      [0, 1],
      [5, 1],
      [10, 1.5],
    ]);
    expect(heights(arch(before, -9, STEPS))).toEqual([0.25, 1, 0.75]);
  });

  test('comes down again to a middle that is as thin as can be', () => {
    // By straight lines, the third of these is not quite in the middle.
    for (const [bend, rise] of [
      [1, 3],
      [2, 5],
      [3, 1],
      [3, 7],
      [4, 3],
    ] as const) {
      const [member] = design([[0, 0.25]]).structure.members;
      const places = [at(0), at(bend, rise), at(10, rise + 1), at(20 - bend, rise), at(20)];
      const stations = places.map((position) => ({ position, height: 0.25 }));
      if (!member) throw new Error('No member');
      const before = {
        ...design([[0, 1]]),
        structure: { members: [{ ...member, stations }], joints: [] },
      };
      const after = arch(arch(before, 1, STEPS), -1, STEPS);
      for (const height of heights(after)) expect(height).toBeCloseTo(0.25, 5);
    }
  });

  test('comes down again past a thin point that is near the middle', () => {
    const [member] = design([[0, 0.25]]).structure.members;
    if (!member) throw new Error('No member');
    const places = [at(0), at(8, 6), at(13, 1), at(30)];
    const stations = places.map((position) => ({ position, height: 0.25 }));
    const before = {
      ...design([[0, 1]]),
      structure: { members: [{ ...member, stations }], joints: [] },
    };
    for (const height of heights(arch(arch(before, 1, STEPS), -1, STEPS))) {
      expect(height).toBeCloseTo(0.25, 5);
    }
  });

  test('what goes up comes down again', () => {
    const before = design([
      [0, 1],
      [3, 1],
      [5, 1],
      [10, 1],
    ]);
    const back = arch(arch(before, 0.75, STEPS), -0.75, STEPS);
    expect(heights(back)).toEqual(heights(before));
  });
});

test('neither changes a ready-made shape', () => {
  const oval = design([
    [0, 1],
    [5, 1],
  ]);
  const [member] = oval.structure.members;
  if (!member) throw new Error('No member');
  const before = {
    ...oval,
    structure: { members: [{ ...member, curve: 'oval' as const }], joints: [] },
  };
  expect(thicken(before, 1, STEPS)).toBe(before);
  expect(arch(before, 1, STEPS)).toBe(before);
});

test('moving a member moves all of its points, and nothing else about it', () => {
  const before = design([
    [0, 1],
    [5, 2],
  ]);
  const after = moveMember(before, at(2, -1));
  expect(stations(after)).toEqual([
    { position: at(2, -1), height: 1 },
    { position: at(7, -1), height: 2 },
  ]);
  expect(moveMember(before, at(0, 0))).toBe(before);
});

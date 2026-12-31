import { describe, expect, test } from 'vitest';
import type { Member, Point } from '../engine';
import { type Design, EMPTY_DESIGN, select } from './design';
import { startMember } from './draw';
import { selectJoints } from './joints';
import {
  fittingCount,
  nextCount,
  type Pattern,
  type PatternKind,
  patternMembers,
  railsInBox,
  usualCount,
} from './pattern';
import { addPattern, changePattern, confirmPattern, dropPattern } from './pattern-edits';
import type { Rail } from './rails';

const at = (x: number, y: number): Point => ({ x, y });
const rail = (...places: [number, number][]): Rail =>
  places.map(([x, y]) => ({ position: at(x, y), height: 0.5 }));

function pattern(kind: PatternKind, count: number, rails: Pattern['rails'], ownRails = false) {
  return { kind, material: 'steel', count, height: 0.25, rails, ownRails } as const;
}

/** Each member as the places it runs between. */
const ends = (members: Member[]) =>
  members.map(({ stations }) => stations.map(({ position: { x, y } }) => [x, y]));

/** The same members seen in a mirror that stands at a place, in an order of their own. */
const sorted = (members: Member[], mirror?: number) =>
  ends(members)
    .map((places) =>
      places
        .map(([x = 0, y = 0]) => [mirror === undefined ? x : 2 * mirror - x + 0, y])
        .sort(([a = 0, b = 0], [c = 0, d = 0]) => a - c || b - d),
    )
    .map((places) => JSON.stringify(places))
    .sort();

const LEVEL: Pattern['rails'] = [rail([0, 0], [12, 0]), rail([0, 3], [12, 3])];

describe('between two level members', () => {
  test('posts stand at equal steps, from end to end', () => {
    expect(ends(patternMembers(pattern('posts', 3, LEVEL)))).toEqual(
      [0, 4, 8, 12].map((x) => [
        [x, 0],
        [x, 3],
      ]),
    );
  });

  test('a zigzag begins and ends at the first', () => {
    expect(ends(patternMembers(pattern('zigzag', 4, LEVEL)))).toEqual([
      [
        [0, 0],
        [3, 3],
      ],
      [
        [3, 3],
        [6, 0],
      ],
      [
        [6, 0],
        [9, 3],
      ],
      [
        [9, 3],
        [12, 0],
      ],
    ]);
  });

  test('slopes between posts go down towards the middle, whichever member comes first', () => {
    const slopes = [
      [
        [0, 3],
        [6, 0],
      ],
      [
        [6, 0],
        [12, 3],
      ],
    ];
    const [low, high] = LEVEL;
    expect(ends(patternMembers(pattern('braced', 2, [low, high]))).slice(3)).toEqual(slopes);
    expect(ends(patternMembers(pattern('braced', 2, [high, low]))).slice(3)).toEqual(slopes);
  });

  test('crossed posts have two slopes at each step', () => {
    expect(patternMembers(pattern('crossed', 3, LEVEL))).toHaveLength(4 + 6);
  });

  test('every kind is the same seen from the other side', () => {
    for (const kind of ['posts', 'zigzag', 'braced', 'crossed'] as const) {
      const members = patternMembers(pattern(kind, 4, LEVEL));
      expect(sorted(members), kind).toEqual(sorted(members, 6));
    }
  });

  test('the direction that a member was drawn in makes no difference', () => {
    const [low] = LEVEL;
    const backwards: Pattern['rails'] = [low, rail([12, 3], [0, 3])];
    expect(patternMembers(pattern('crossed', 3, backwards))).toEqual(
      patternMembers(pattern('crossed', 3, LEVEL)),
    );
  });
});

test('fills only where two members lie beside each other', () => {
  const rails: Pattern['rails'] = [rail([0, 0], [12, 0]), rail([4, 3], [20, 3])];
  const members = patternMembers(pattern('posts', 2, rails));
  expect(ends(members).map(([a]) => a?.[0])).toEqual([4, 8, 12]);
});

test('posts on an arch are upright, and none is left where it meets the deck', () => {
  const arch = rail([0, 0], [2, 2], [5, 3], [8, 2], [10, 0]);
  const members = patternMembers(pattern('posts', 10, [rail([0, 0], [10, 0]), arch]));
  expect(ends(members)).toEqual(
    [
      [1, 1],
      [2, 2],
      [3, 2.333333],
      [4, 2.666667],
      [5, 3],
      [6, 2.666667],
      [7, 2.333333],
      [8, 2],
      [9, 1],
    ].map(([x, y]) => [
      [x, 0],
      [x, y],
    ]),
  );
  // Slopes that would run inside the deck or the arch are left out too.
  const zigzag = patternMembers(pattern('zigzag', 10, [rail([0, 0], [10, 0]), arch]));
  expect(sorted(zigzag)).toEqual(sorted(zigzag, 5));
});

test('a mast and a deck are joined from the corner outwards, however they were drawn', () => {
  const [mast, deck] = [rail([0, 8], [0, 0]), rail([0, 0], [16, 0])];
  const stays = [
    [
      [0, 4],
      [8, 0],
    ],
    [
      [0, 8],
      [16, 0],
    ],
  ];
  expect(ends(patternMembers(pattern('posts', 2, [mast, deck])))).toEqual(stays);
  const turned = [...mast].reverse();
  expect(ends(patternMembers(pattern('posts', 2, [turned, deck])))).toEqual(stays);
});

test('a mast in the middle of a deck has stays on both sides, also if it goes on below', () => {
  const deck = rail([0, 0], [20, 0]);
  const mirrored = [
    [
      [0, 0],
      [10, 8],
    ],
    [
      [5, 0],
      [10, 4],
    ],
    [
      [10, 4],
      [15, 0],
    ],
    [
      [10, 8],
      [20, 0],
    ],
  ]
    .map((places) => JSON.stringify(places))
    .sort();
  for (const foot of [0, -3]) {
    for (const mast of [rail([10, foot], [10, 8]), rail([10, 8], [10, foot])]) {
      expect(sorted(patternMembers(pattern('posts', 2, [mast, deck])))).toEqual(mirrored);
      expect(sorted(patternMembers(pattern('posts', 2, [deck, mast])))).toEqual(mirrored);
    }
  }
});

test('a mast that hangs above the deck has one stay straight down', () => {
  const rails: Pattern['rails'] = [rail([10, 2], [10, 10]), rail([0, 0], [20, 0])];
  const stays = sorted(patternMembers(pattern('posts', 2, rails)));
  expect(stays).toHaveLength(5);
  expect(new Set(stays).size).toBe(5);
});

test('both sides of a mast share the limit', () => {
  const mast: Pattern['rails'] = [rail([10, 0], [10, 8]), rail([0, 0], [20, 0])];
  expect(nextCount(pattern('posts', 10, mast), 1, 20)).toBe(10);
  expect(usualCount('posts', mast, 6)).toBeLessThanOrEqual(3);
});

test('a deck half-way up a frame is filled evenly', () => {
  const frame = rail([0, 0], [0, 6], [12, 6], [12, 0]);
  const zigzag = patternMembers(pattern('zigzag', 4, [frame, rail([0, 3], [12, 3])]));
  expect(zigzag.length).toBeGreaterThan(0);
  expect(sorted(zigzag)).toEqual(sorted(zigzag, 6));
});

test('posts end at the side of a frame that faces the other member', () => {
  const frame = rail([0, 0], [0, 5], [10, 5], [10, 0]);
  const rails: Pattern['rails'] = [frame, rail([0, 8], [10, 8])];
  expect(ends(patternMembers(pattern('posts', 2, rails)))).toEqual(
    [0, 5, 10].map((x) => [
      [x, 5],
      [x, 8],
    ]),
  );
  const zigzag = patternMembers(pattern('zigzag', 4, rails));
  expect(sorted(zigzag)).toEqual(sorted(zigzag, 5));
});

test('there is nothing between members that lie in each other', () => {
  const deck = rail([0, 0], [10, 0]);
  const near = rail([0, 0.25], [10, 0.25]);
  for (const kind of ['posts', 'crossed'] as const) {
    expect(patternMembers(pattern(kind, 5, [deck, deck]))).toEqual([]);
    expect(patternMembers(pattern(kind, 5, [deck, near]))).toEqual([]);
  }
});

describe('a new truss', () => {
  const sides = (from: Point, to: Point) =>
    railsInBox(from, to, 0.5, 2)?.map((side) => side.map(({ position: { x, y } }) => [x, y]));

  test('lies along the longer way of the box, and starts at its first corner', () => {
    expect(sides(at(0, 0), at(12, -3))).toEqual([
      [
        [0, 0],
        [12, 0],
      ],
      [
        [0, -3],
        [12, -3],
      ],
    ]);
    expect(sides(at(4, 0), at(1, 9))).toEqual([
      [
        [4, 0],
        [4, 9],
      ],
      [
        [1, 0],
        [1, 9],
      ],
    ]);
  });

  test('has room inside when it is drawn flat, and needs two corners', () => {
    expect(sides(at(0, 0), at(12, 0))?.[1]).toEqual([
      [0, 2],
      [12, 2],
    ]);
    expect(sides(at(0, 0), at(12, -1))?.[1]).toEqual([
      [0, -2],
      [12, -2],
    ]);
    expect(sides(at(3, 3), at(3, 3))).toBeUndefined();
  });

  test('has no loose ends', () => {
    const [bottom, top] = ends(patternMembers(pattern('zigzag', 4, LEVEL, true)));
    expect(bottom).toEqual([
      [0, 0],
      [12, 0],
    ]);
    expect(top).toEqual([
      [3, 3],
      [9, 3],
    ]);
    const [, whole] = ends(patternMembers(pattern('braced', 4, LEVEL, true)));
    expect(whole).toEqual([
      [0, 3],
      [12, 3],
    ]);
  });
});

test('a truss is equally thick all over, whatever that was when it was drawn', () => {
  for (const kind of ['posts', 'zigzag', 'braced', 'crossed'] as const) {
    const members = patternMembers(pattern(kind, 4, LEVEL, true));
    const heights = members.flatMap(({ stations }) => stations.map(({ height }) => height));
    expect(new Set(heights), kind).toEqual(new Set([0.25]));
  }
});

test('the smallest zigzag is a triangle', () => {
  expect(ends(patternMembers(pattern('zigzag', 2, LEVEL, true)))).toEqual([
    [
      [0, 0],
      [12, 0],
    ],
    [
      [0, 0],
      [6, 3],
    ],
    [
      [6, 3],
      [12, 0],
    ],
  ]);
});

describe('the number of steps', () => {
  test('fits the kind and the limit', () => {
    expect(fittingCount('posts', 3.4, 20)).toBe(3);
    expect(fittingCount('posts', 0.2, 20)).toBe(1);
    expect(fittingCount('zigzag', 5, 20)).toBe(6);
    expect(fittingCount('braced', 90, 21)).toBe(20);
    expect(fittingCount('posts', Number.POSITIVE_INFINITY, 20)).toBe(20);
    expect(nextCount(pattern('zigzag', 4, LEVEL), -1, 20)).toBe(2);
    expect(nextCount(pattern('zigzag', 2, LEVEL), -1, 20)).toBe(2);
    expect(nextCount(pattern('posts', 20, LEVEL), 1, 20)).toBe(20);
  });

  test('makes steps about as long as the members are apart', () => {
    expect(usualCount('posts', LEVEL, 20)).toBe(4);
    expect(usualCount('zigzag', LEVEL, 20)).toBe(6);
  });
});

describe('as an edit', () => {
  const lone: Member = { material: 'steel', curve: 'straight', stations: [...LEVEL[0]] };
  const before: Design = {
    ...EMPTY_DESIGN,
    structure: { members: [lone], joints: [] },
    selection: { member: 0, point: null },
  };
  const posts = pattern('posts', 3, LEVEL);
  const added = addPattern(before, posts);

  test('adds all members at once, and lets go of what was selected', () => {
    expect(added.structure.members).toEqual([lone, ...patternMembers(posts)]);
    expect(added).toMatchObject({ selection: null, isNew: false, pattern: { size: 4 } });
  });

  test('changes as a whole until it is done', () => {
    const more = changePattern(added, { count: 5, material: 'timber' });
    expect(more.structure.members).toHaveLength(1 + 6);
    expect(more.structure.members[0]).toBe(lone);
    expect(more.structure.members[6]?.material).toBe('timber');
    expect(more.pattern).toMatchObject({ count: 5, size: 6 });
    expect(changePattern(added, { count: 3 })).toBe(added);
    const done = confirmPattern(added);
    expect(done.structure).toBe(added.structure);
    expect(changePattern(done, { count: 5 })).toBe(done);
    expect(confirmPattern(done)).toBe(done);
  });

  test('can be taken back until it is done', () => {
    expect(dropPattern(added).structure.members).toEqual([lone]);
    expect(dropPattern(added).pattern).toBeNull();
    expect(dropPattern(before)).toBe(before);
  });

  test('is done once the player goes on to something else', () => {
    expect(select(added, { member: 0, point: null }).pattern).toBeNull();
    expect(select(added, null)).toBe(added);
    const joint = { between: [{ member: 0 }, { member: 1 }], near: at(0, 0) } as const;
    expect(selectJoints(added, [joint]).pattern).toBeNull();
    const style = { material: 'steel', curve: 'straight', side: 'middle' } as const;
    expect(startMember(added, style, at(0, 9)).pattern).toBeNull();
  });

  test('does not get so thick that nothing shows between the sides of a truss', () => {
    const truss = addPattern(before, pattern('zigzag', 4, LEVEL, true));
    expect(changePattern(truss, { height: 1 })).not.toBe(truss);
    expect(changePattern(truss, { height: 3 })).toBe(truss);
  });

  test('changes nothing where there is no room', () => {
    const [deck] = LEVEL;
    expect(addPattern(before, pattern('posts', 3, [deck, deck]))).toBe(before);
  });
});

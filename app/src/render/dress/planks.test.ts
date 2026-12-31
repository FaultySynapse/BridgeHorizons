import { expect, test } from 'vitest';
import type { JointShape, JointType, MaterialId, MemberShape, Point } from '../../engine';
import { layOut } from '../layout';
import { boxFrom, shared, sizeOf } from './areas';
import { dress } from './dress';
import { meetingsOf } from './meetings';
import type { Dress, Piece } from './pieces';
import { isIn } from './plane';

const ROOM = { front: 3, inner: 2, thickness: 0.6 };
/** The layer of members, for wood, and a quarter of its depth. */
const MIDDLE = 2.7;
const QUARTER = (0.68 * 0.6) / 4;

function bar(from: Point, to: Point, height: number, material: MaterialId = 'timber'): MemberShape {
  const long = Math.hypot(to.x - from.x, to.y - from.y);
  const side = {
    x: ((from.y - to.y) / long) * (height / 2),
    y: ((to.x - from.x) / long) * (height / 2),
  };
  const outline = new Float64Array([
    ...[from.x - side.x, from.y - side.y, to.x - side.x, to.y - side.y],
    ...[to.x + side.x, to.y + side.y, from.x + side.x, from.y + side.y],
  ]);
  return {
    material,
    areas: [{ outline, holes: [] }],
    middles: [],
    path: [],
    axis: [from, to].map((position) => ({ position, height })),
  };
}
const p = (x: number, y: number): Point => ({ x, y });

/** Joins all that overlap, as they are until the player chooses otherwise if no type is given. */
function dressed(
  members: MemberShape[],
  type?: JointType['type'] | ((a: number) => JointType['type']),
  roads: number[] = [],
): Dress {
  const joints = members.flatMap((a, i) =>
    members.slice(i + 1).flatMap((b, k) =>
      shared(a.areas, b.areas).map((region) => {
        const natural = a.material === b.material ? 'merged' : 'bolted';
        const own = (typeof type === 'function' ? type(i) : type) ?? natural;
        return {
          between: [{ member: i }, { member: i + 1 + k }],
          joint: { type: own, ...(own === 'glued' && { kept: null }) },
          kept: { member: i },
          region,
        } as unknown as JointShape;
      }),
    ),
  );
  const places = layOut(
    members.map(({ material }) => material),
    [],
    ROOM,
  );
  return dress(members, meetingsOf(members, joints), places, new Set(roads), new Map());
}

/** What fills this place, this many quarters of the depth from the front. */
const at = ({ pieces }: Dress, place: Point, quarters: number): Piece[] => {
  const z = MIDDLE + (2 - quarters) * QUARTER;
  return pieces.filter(({ area, back, front, twinAbout }) => {
    if (!isIn(place, area)) return false;
    const covers = (z: number) => back <= z && z <= front;
    return covers(z) || (twinAbout !== undefined && covers(2 * twinAbout - z));
  });
};
/** Whose wood is in the middle of each quarter, from the front. */
const ownersAt = (made: Dress, place: Point) =>
  [0.5, 1.5, 2.5, 3.5].map((quarters) =>
    at(made, place, quarters)
      .filter(({ surface }) => surface !== 'peg')
      .map(({ members }) => members[0]),
  );
const pegsIn = ({ pieces }: Dress) => pieces.filter(({ surface }) => surface === 'peg');

test('small wood is a pair of planks with gaps as wide as they are, and large wood is one beam', () => {
  const small = dressed([bar(p(0, 0), p(4, 0), 0.5)]);
  expect(ownersAt(small, p(2, 0))).toEqual([[0], [], [0], []]);
  expect(small.pieces.every(({ surface }) => surface === 'plank')).toBe(true);
  for (const large of [bar(p(0, 0), p(12, 0), 0.5), bar(p(0, 0), p(4, 0), 1)]) {
    const made = dressed([large]);
    expect(ownersAt(made, p(2, 0))).toEqual([[0], [0], [0], [0]]);
    expect(made.pieces.every(({ surface }) => surface === 'timber')).toBe(true);
  }
  // A road is one too.
  expect(ownersAt(dressed([bar(p(0, 0), p(4, 0), 0.5)], undefined, [0]), p(2, 0))[0]).toEqual([0]);
});

test('two that cross are offset, so that they pass each other whole, with a peg through both', () => {
  const made = dressed([bar(p(-2, 0), p(2, 0), 0.4), bar(p(0, -2), p(0, 2), 0.4)]);
  expect(ownersAt(made, p(0.1, 0.1))).toEqual([[0], [1], [0], [1]]);
  const [peg, ...more] = pegsIn(made);
  expect(more).toEqual([]);
  expect(peg && isIn(p(0, 0), peg.area)).toBe(true);
  // It sticks out on both sides.
  expect(peg?.front).toBeGreaterThan(MIDDLE + 2 * QUARTER);
  expect(peg?.back).toBeLessThan(MIDDLE - 2 * QUARTER);
  expect(made.studs).toEqual([]);
});

test('wood that ends where it meets other wood goes all the way across it', () => {
  // They only share a corner of each as designed.
  const members = [bar(p(-3, 4), p(0, 0), 0.4), bar(p(0, 0), p(3, 4), 0.4)];
  const made = dressed(members);
  const [peg] = pegsIn(made);
  if (!peg) throw new Error('No peg');
  // All of the place where the two strips cross, by how far it is from the middle of each.
  const crossing = [-0.19, 0, 0.19].flatMap((a) =>
    [-0.19, 0, 0.19].map((b) => p((a + b) / 1.6, (a - b) / 1.2)),
  );
  for (const place of crossing) {
    expect(ownersAt(made, place)).toEqual([[0], [1], [0], [1]]);
  }
  const spread = Array.from(peg.area.outline).map(Math.abs);
  expect(Math.max(...spread)).toBeLessThan(0.06);
});

test('three that all meet each other are notched to half where two have the same offset', () => {
  const corners = [p(-2, 0), p(2, 0), p(0, 3)] as const;
  const [a, b, c] = corners;
  const made = dressed([bar(a, b, 0.3), bar(b, c, 0.3), bar(c, a, 0.3)]);
  let notched = 0;
  for (const corner of corners) {
    const owners = new Set(ownersAt(made, corner).flat());
    expect(owners.size).toBe(2);
    // Whoever has it, no two are ever in the same place.
    const depths = Array.from({ length: 16 }, (_, i) => (i + 0.5) / 4);
    const found = depths.map((quarters) =>
      at(made, corner, quarters)
        .filter(({ surface }) => surface !== 'peg')
        .map(({ members }) => members[0]),
    );
    for (const one of found) expect(one.length).toBeLessThan(2);
    const front = found.slice(0, 4).flat();
    if (new Set(front).size === 2) {
      notched++;
      expect(front.filter((owner) => owner === front[0])).toHaveLength(2);
    }
  }
  const inFront = corners.filter((corner) => {
    const first = ownersAt(made, corner);
    return first.filter(({ length }) => length > 0).length < 4;
  });
  expect(inFront).toHaveLength(1);
  expect(notched).toBeLessThanOrEqual(1);
  expect(pegsIn(made)).toHaveLength(3);
});

test('a truss without odd loops needs no notches', () => {
  const zigzag = [0, 1, 2, 3, 4].map((i) =>
    bar(p(2 * i, i % 2 ? 3 : 0), p(2 * i + 2, i % 2 ? 0 : 3), 0.3),
  );
  const made = dressed(zigzag);
  for (let i = 0; i < 4; i++) {
    const owners = ownersAt(made, p(2 * i + 2, i % 2 ? 0 : 3)).map(([owner]) => owner);
    expect(owners[0]).toBe(owners[2]);
    expect(owners[1]).toBe(owners[3]);
    expect(new Set(owners)).toEqual(new Set([i, i + 1]));
  }
});

test('large wood has a chunk cut out for each plank, and none between them', () => {
  const made = dressed([bar(p(-6, 0), p(6, 0), 1), bar(p(0, 0), p(0, 4), 0.4)]);
  expect(ownersAt(made, p(0.1, 0.2))).toEqual([[1], [0], [1], [0]]);
  expect(ownersAt(made, p(0.3, 0.2))).toEqual([[0], [0], [0], [0]]);
  // It does not come out on the other side.
  for (const { area, members } of made.pieces) {
    if (members[0] !== 1) continue;
    expect(Math.min(...area.outline.filter((_, i) => i % 2 === 1))).toBeGreaterThan(-0.46);
  }
  expect(pegsIn(made)).toHaveLength(1);
});

test('planks lie on both sides of steel that they meet, which has room between them', () => {
  const made = dressed([bar(p(-2, 0), p(2, 0), 0.4), bar(p(0, -2), p(0, 2), 0.3, 'steel')]);
  expect(ownersAt(made, p(1, 0))).toEqual([[0], [], [], [0]]);
  expect(at(made, p(0, 0), 2).map(({ surface }) => surface)).toEqual(['steel']);
  // Right behind the front plank, where the steel still is.
  const { front } = made.pieces.find(({ surface }) => surface === 'steel') as Piece;
  expect(at(made, p(0.02, 0), 2 - (front - MIDDLE) / QUARTER)).not.toContainEqual(
    expect.objectContaining({ surface: 'plank' }),
  );
  expect(pegsIn(made)).toEqual([]);
  expect(made.studs.length).toBeGreaterThan(0);
});

test('what reaches past the end of a member moves along with it', () => {
  const made = dressed([bar(p(-3, 4), p(0, 0), 0.4), bar(p(0, 0), p(3, 4), 0.4)]);
  const past = made.pieces.filter(({ surface, heldAt }) => surface === 'plank' && heldAt);
  expect(new Set(past.map(({ members }) => members[0]))).toEqual(new Set([0, 1]));
  for (const { heldAt } of past) {
    expect(Math.hypot(heldAt?.x ?? 9, heldAt?.y ?? 9)).toBeLessThan(0.06);
  }
});

/** That no two pieces of wood are in the same place, looked at in small steps. */
function expectApart(made: Dress, [left, low, right, high]: readonly number[]): void {
  const wood = made.pieces.filter(({ surface }) => surface === 'plank' || surface === 'timber');
  for (const [i, a] of wood.entries()) {
    for (const b of wood.slice(i + 1)) {
      if (a.members[0] === b.members[0]) continue;
      const depth = Math.min(a.front, b.front) - Math.max(a.back, b.back);
      if (depth < 0.001 || a.twinAbout !== undefined || b.twinAbout !== undefined) continue;
      const box = boxFrom(left as number, low as number, right as number, high as number);
      const both = shared(shared([a.area], [b.area]), [box]);
      expect(sizeOf(both), `${a.members[0]} and ${b.members[0]}`).toBeLessThan(1e-3);
    }
  }
}

test('a chord of several members that end at each other does not run into itself', () => {
  const chord = [bar(p(-4, 3), p(0, 3), 0.5), bar(p(0, 3), p(4, 3), 0.5)];
  for (const web of [
    [bar(p(-3, 0), p(0, 3), 0.5), bar(p(0, 3), p(3, 0), 0.5)],
    [bar(p(0, 0), p(0, 3), 0.5)],
  ]) {
    const made = dressed([...web, ...chord]);
    expectApart(made, [-2, 1, 2, 5]);
    expect(pegsIn(made).length).toBeGreaterThan(0);
  }
});

test('the end of a plank stays out of wood nearby that it is not joined to', () => {
  const made = dressed([
    bar(p(0, 0), p(0, 3), 0.4),
    bar(p(-3, 3), p(0, 3), 0.4),
    bar(p(-3, 3.45), p(3, 3.45), 0.3),
  ]);
  expectApart(made, [-1, 2, 1, 5]);
});

test('nothing of a plank comes out on the far side of a deck or a cable', () => {
  for (const material of ['concrete', 'steel', 'cable'] as const) {
    const members = [
      bar(p(-10, 0), p(10, 0), 0.5, material),
      bar(p(-2, -4), p(0, 0), 0.5),
      bar(p(2, -4), p(0, 0), 0.5),
    ];
    const made = dressed(members, undefined, material === 'cable' ? [] : [0]);
    const wood = made.pieces.filter(({ surface }) => surface === 'plank' || surface === 'peg');
    for (const { area } of wood) {
      expect(Math.max(...area.outline.filter((_, i) => i % 2 === 1))).toBeLessThan(0.25);
    }
  }
});

test('planks that are glued to a deck end at it, and lie beside each other in line with it', () => {
  const members = [
    bar(p(-11, 0), p(11, 0), 0.5),
    bar(p(-3, 3), p(0, 0), 0.5),
    bar(p(3, 3), p(0, 0), 0.5),
  ];
  const made = dressed(members, (a) => (a === 0 ? 'glued' : 'merged'), [0]);
  expect(made.pieces.filter(({ surface, heldAt }) => surface === 'plank' && heldAt)).toEqual([]);
  expectApart(made, [-1, -1, 1, 1]);
  const glued = dressed([bar(p(-3, 0), p(3, 0), 0.4), bar(p(0, 0), p(0, 3), 0.4)], 'glued');
  expect(ownersAt(glued, p(1, 0)).map(({ length }) => length)).toEqual(
    ownersAt(glued, p(0, 1)).map(({ length }) => length),
  );
});

test('each stretch of a trimmed plank goes across what it ends at, and no further', () => {
  const chord = bar(p(-4, 0), p(4, 0), 0.4);
  // What was between the posts is cut away, up to the middle of each.
  const areas = [boxFrom(-4, -0.2, -2, 0.2), boxFrom(2, -0.2, 4, 0.2)];
  const posts = [-2, 2].map((x) => bar(p(x, -2), p(x, 2), 0.4));
  const made = dressed([{ ...chord, areas }, ...posts]);
  for (const x of [-2, 2]) {
    expect(ownersAt(made, p(0.93 * x, 0)).flat()).toContain(0);
    expect(ownersAt(made, p(0.8 * x, 0)).flat()).toEqual([]);
  }
});

test('no peg goes through steel, or through one member alone', () => {
  const made = dressed([
    bar(p(-3, 0), p(3, 0), 0.5, 'steel'),
    bar(p(-2, -2), p(2, 2), 0.5),
    bar(p(-2, 2), p(2, -2), 0.5),
  ]);
  expect(pegsIn(made)).toEqual([]);
});

test('a large beam goes on just far enough for the planks at its end', () => {
  const made = dressed([bar(p(2, 3), p(8, -1.5), 1), bar(p(0, 4), p(5, 3), 0.5)]);
  expectApart(made, [-1, 0, 6, 6]);
  const beam = made.pieces.filter(({ members }) => members[0] === 0);
  for (const { area } of beam) {
    for (let i = 0; i < area.outline.length; i += 2) {
      const [x = 0, y = 0] = [area.outline[i], area.outline[i + 1]];
      // Along it, from where it ends in the design.
      expect(((x - 2) * 6 - (y - 3) * 4.5) / 7.5).toBeGreaterThan(-0.61);
    }
  }
});

test('no peg goes through the iron plate over a pocket', () => {
  const pegsAt = (x: number) => {
    const made = dressed([
      bar(p(-4, 0), p(4, 0), 1),
      bar(p(0, -3), p(0, 3), 0.3, 'steel'),
      bar(p(x, 0), p(x + 0.5, 3), 0.3),
    ]);
    expect(made.pieces.some(({ surface }) => surface === 'iron')).toBe(true);
    return pegsIn(made).length;
  };
  expect(pegsAt(0.4)).toBe(0);
  // Beside the plate there is one.
  expect(pegsAt(2)).toBe(1);
});

test('a trimmed beam does not go on inside of a plank that it only meets elsewhere', () => {
  const beam = bar(p(0, 0), p(4, 0), 1);
  const made = dressed([
    { ...beam, areas: [boxFrom(0, -0.5, 1, 0.5), boxFrom(3.5, -0.5, 4, 0.5)] },
    bar(p(1.05, 0), p(6, 0), 0.5),
    // Which the first one goes across where it ends.
    bar(p(1, -2), p(1, 2), 0.4),
  ]);
  expectApart(made, [0.5, -1, 2, 1]);
});

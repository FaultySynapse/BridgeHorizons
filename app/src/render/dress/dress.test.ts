import { expect, test } from 'vitest';
import type { JointShape, JointType, MaterialId, MemberShape } from '../../engine';
import { layOut } from '../layout';
import { dress } from './dress';
import { cutBackIn, meetingsOf } from './meetings';
import { isIn, pointsOf } from './plane';

const ROOM = { front: 3, inner: 2, thickness: 0.6 };

function box(
  material: MaterialId,
  [left, low, right, high]: readonly [number, number, number, number],
): MemberShape {
  const isLevel = right - left > high - low;
  const [x, y] = [(left + right) / 2, (low + high) / 2];
  const ends = isLevel
    ? [
        { x: left, y },
        { x: right, y },
      ]
    : [
        { x, y: low },
        { x, y: high },
      ];
  const height = isLevel ? high - low : right - left;
  return {
    material,
    outline: new Float64Array([left, low, right, low, right, high, left, high]),
    holes: [],
    middles: [],
    axis: ends.map((position) => ({ position, height })),
  };
}

/** A beam with a post that ends in the middle of it. */
function made(beam: MaterialId, post: MaterialId, type: JointType['type'], road: number[] = []) {
  const members = [box(beam, [-5, -0.5, 5, 0.5]), box(post, [-0.3, 0, 0.3, 4])];
  const joints = [
    {
      between: [{ member: 0 }, { member: 1 }],
      joint: { type, kept: null },
      region: { outline: new Float64Array([-0.3, 0, 0.3, 0, 0.3, 0.5, -0.3, 0.5]), holes: [] },
      kept: { member: 0 },
    } as unknown as JointShape,
  ];
  const meetings = meetingsOf(members, joints);
  const materials = members.map(({ material }) => material);
  const places = layOut(materials, [], ROOM);
  return dress(members, meetings, places, new Set(road), cutBackIn(joints));
}
const count = <T>(all: readonly T[], isWanted: (one: T) => boolean) => all.filter(isWanted).length;

test('merged wood ends in a tail that gets wider, and bolted wood in a tab with pegs', () => {
  const widthsOf = (type: 'merged' | 'bolted') => {
    const { pieces } = made('timber', 'timber', type);
    // In front of everything else.
    const front = Math.max(...pieces.map((piece) => piece.front));
    const end = pieces.find((piece) => piece.front === front);
    const points = pointsOf(end?.area.outline ?? []);
    const low = Math.min(...points.map(({ y }) => y));
    const wide = (some: typeof points) =>
      Math.max(...some.map(({ x }) => x)) - Math.min(...some.map(({ x }) => x));
    return [wide(points.filter(({ y }) => y === low)), wide(points.filter(({ y }) => y > low))];
  };
  const [tail = 0, neck = 0] = widthsOf('merged');
  expect(tail).toBeGreaterThan(1.4 * neck);
  const [tab = 0, shoulder = 0] = widthsOf('bolted');
  expect(tab).toBeCloseTo(shoulder);
  expect(made('timber', 'timber', 'merged').studs).toEqual([]);
  const pegs = made('timber', 'timber', 'bolted').studs;
  expect(pegs.length).toBeGreaterThan(0);
  for (const { kind } of pegs) expect(kind).toBe('peg');
});

test('bolted steel gets a plate with bolts, and merged steel does not', () => {
  const { pieces, studs } = made('steel', 'steel', 'bolted');
  const [plate, ...more] = pieces.filter(({ surface }) => surface === 'plate');
  expect(more).toEqual([]);
  expect(studs.length).toBeGreaterThan(4);
  for (const { at, z, kind } of studs) {
    expect([kind, z]).toEqual(['bolt', plate?.front]);
    expect(plate && isIn(at, plate.area)).toBe(true);
  }
  // Mirrored, as the joint is.
  const xs = studs.map(({ at }) => at.x.toFixed(6)).sort();
  expect(studs.map(({ at }) => (0 - at.x + 0).toFixed(6)).sort()).toEqual(xs);
  const merged = made('steel', 'steel', 'merged');
  expect(merged.studs).toEqual([]);
  expect(count(merged.pieces, ({ surface }) => surface === 'plate')).toBe(0);
});

test('merged steel has flanges only around the shape as a whole', () => {
  for (const [type, isOpen] of [
    ['merged', true],
    ['bolted', false],
  ] as const) {
    const { pieces } = made('steel', 'steel', type);
    // Where the post comes in through the upper flange of the beam.
    const at = { x: 0.01, y: 0.49 };
    const deep = pieces.filter(({ area, front }) => isIn(at, area) && front > 2.8);
    const flanges = count(deep, ({ surface }) => surface === 'steel');
    expect(flanges, type).toBe(isOpen ? 0 : 1);
  }
});

test('steel goes into wood, which hides its end and shows bolts', () => {
  const { pieces, studs } = made('timber', 'steel', 'bolted');
  const [wood] = pieces.filter(({ surface }) => surface === 'timber');
  const steel = pieces.filter(({ surface }) => surface === 'steel');
  for (const { front } of steel) expect(front).toBeLessThan(wood?.front ?? 0);
  for (const { z } of studs) expect(z).toBe(wood?.front);
  expect(studs.length).toBeGreaterThan(0);
  // The other way around, a plate holds the wood.
  const { pieces: other } = made('steel', 'timber', 'bolted');
  expect(count(other, ({ surface }) => surface === 'plate')).toBe(1);
});

test('merged members also lie on the material of each other, which is there only once', () => {
  const owners = (type: 'merged' | 'bolted') =>
    new Set(made('timber', 'timber', type).pieces.map(({ members }) => members.length));
  expect(owners('merged')).toEqual(new Set([2]));
  expect(owners('bolted')).toEqual(new Set([1]));
});

test('a road reaches from side to side', () => {
  for (const material of ['steel', 'timber', 'concrete'] as const) {
    const backs = (road: number[]) =>
      made(material, 'steel', 'bolted', road).pieces.map(({ back }) => back);
    expect(Math.min(...backs([0])), material).toBe(0);
    expect(Math.min(...backs([])), material).toBeGreaterThan(ROOM.inner);
  }
});

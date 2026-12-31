import { expect, test } from 'vitest';
import type { JointShape, JointType, MaterialId, MemberShape } from '../../engine';
import { boxFrom, grown, shared, sizeOf, without } from './areas';
import type { Piece } from './pieces';
import { groundIn, groundwork } from './seats';

const FRONT = 2.9;
const box = (
  material: MaterialId,
  [left, low, right, high]: readonly [number, number, number, number],
): MemberShape => ({
  material,
  path: [],
  middles: [],
  axis: [left, right].map((x) => ({ position: { x, y: (low + high) / 2 }, height: high - low })),
  areas: [boxFrom(left, low, right, high)],
});
const BANK = box('concrete', [-14, -4, -10, 0]);
/** Two metres of it are in the bank, half a metre deep. */
const BEAM = [-12, -0.5, 0, 0.5] as const;
const REGION = boxFrom(-12, -0.5, -10, 0);
/** Down its end, and along its underside. */
const EDGE = [-12, 0, -12, -0.5, -12, -0.5, -10, -0.5];
const joint = (type: JointType, kept: JointShape['kept'] = { member: 0 }): JointShape => ({
  between: [{ member: 0 }, { anchor: 0 }],
  near: { x: -11, y: -0.25 },
  joint: type,
  region: REGION,
  kept,
  edge: type.type === 'merged' || type.type === 'separate' ? [] : EDGE,
  choices: [type],
});
const THIN = { back: 2.3, front: 2.7 };
const WHOLE = { back: 2.1, front: FRONT };

const seat = (type: JointType, material: MaterialId = 'steel', more: MemberShape[] = []) =>
  groundwork(
    [BANK],
    [box(material, BEAM), ...more],
    [material === 'concrete' ? WHOLE : THIN, ...more.map(() => THIN)],
    [joint(type)],
    FRONT,
  );
const of = (pieces: readonly Piece[], surface: Piece['surface']) =>
  pieces.filter((piece) => piece.surface === surface);
/** How much of the space of the member there is ground in, at this distance from the middle. */
const groundAt = (pieces: readonly Piece[], z: number) =>
  sizeOf(
    shared(
      of(pieces, 'ground')
        .filter(({ back, front }) => back < z && z < front)
        .map(({ area }) => area),
      [REGION],
    ),
  );
const [BEHIND, WITHIN, BEFORE] = [2, 2.5, 2.8];

test('ground without members is one block', () => {
  const [block, ...rest] = groundwork([BANK], [], [], [], FRONT);
  expect(rest).toEqual([]);
  // Not two halves, which would leave a groove between them.
  expect(block).toMatchObject({ surface: 'ground', back: 0 });
  expect(block?.twinAbout).toBeUndefined();
  // Whatever is as deep as the bridge covers it.
  expect(block?.front).toBeLessThan(FRONT);
  expect(block?.front).toBeGreaterThan(FRONT - 0.02);
  expect(sizeOf(block ? [block.area] : [])).toBeCloseTo(16);
});

test('a bolted member sits in a seat that is open to the front, on a shoe with bolts', () => {
  const pieces = seat({ type: 'bolted' });
  expect(groundAt(pieces, BEHIND)).toBeCloseTo(1);
  expect(groundAt(pieces, WITHIN)).toBe(0);
  expect(groundAt(pieces, BEFORE)).toBe(0);
  const shoe = of(pieces, 'iron');
  expect(shoe.length).toBeGreaterThan(0);
  const areas = shoe.map(({ area }) => area);
  // Around the end and below, but not across the member where it comes out.
  expect(sizeOf(shared(areas, [boxFrom(...BEAM)]))).toBeCloseTo(0);
  expect(sizeOf(shared(areas, [boxFrom(-12, -0.6, -10, -0.5)]))).toBeGreaterThan(0.05);
  expect(sizeOf(shared(areas, [boxFrom(-12.1, -0.4, -12, 0)]))).toBeGreaterThan(0.01);
  const bolts = of(pieces, 'bolt');
  expect(bolts.length).toBeGreaterThan(0);
  for (const { back, front, area } of bolts) {
    expect(back).toBeGreaterThan(THIN.front);
    expect(front).toBeLessThan(FRONT);
    // They stand in the seat, on the shoe.
    expect(sizeOf(without([area], grown([REGION], 0.01)))).toBeCloseTo(0);
  }
});

test('nothing lies on a member whose top is level with the ground', () => {
  const pieces = seat({ type: 'bolted' });
  const above = boxFrom(-13, 0, -10, 1);
  for (const { area } of pieces) expect(sizeOf(shared([area], [above]))).toBeCloseTo(0);
});

test('the shoe leaves room for another member that goes through the seat', () => {
  // Its side is where a bolt would be.
  const mast = box('timber', [-10.97, -2, -10.4, 4]);
  const pieces = seat({ type: 'bolted' }, 'steel', [mast]);
  const fixed = [...of(pieces, 'iron'), ...of(pieces, 'bolt')].map(({ area }) => area);
  // None is cut off by the other member.
  const sizes = (some: readonly Piece[]) =>
    new Set(of(some, 'bolt').map(({ area }) => sizeOf([area]).toFixed(4)));
  expect(sizes(pieces)).toEqual(sizes(seat({ type: 'bolted' })));
  expect(fixed.length).toBeGreaterThan(0);
  expect(sizeOf(shared(fixed, mast.areas))).toBeCloseTo(0);
});

test.each(['glued', 'slide'] as const)(
  'what is in the seat of a %s member hides no other',
  (type) => {
    const other = box('timber', [-11.9, -2, -11.4, 4]);
    const pieces = seat({ type, kept: null }, 'steel', [other]);
    const fixed = pieces.filter(({ surface }) => surface !== 'ground').map(({ area }) => area);
    expect(fixed.length).toBeGreaterThan(0);
    expect(sizeOf(shared(fixed, other.areas))).toBeCloseTo(0);
  },
);

test('a glued member is cast in, and shows only if it is as deep as the ground', () => {
  const thin = seat({ type: 'glued', kept: null });
  expect(groundAt(thin, WITHIN)).toBe(0);
  expect(groundAt(thin, BEFORE)).toBeCloseTo(1);
  const [grout] = of(thin, 'grout');
  expect(grout?.back).toBeLessThan(THIN.back);
  expect(grout?.front).toBeGreaterThan(THIN.front);
  const deep = seat({ type: 'glued', kept: null }, 'concrete');
  expect(groundAt(deep, BEFORE)).toBe(0);
  // It lies a little inside, so that the member stands out.
  expect(of(deep, 'grout')[0]?.front).toBeLessThan(FRONT);
});

test('a sliding member rests on bearings, with a gap everywhere else', () => {
  const pieces = seat({ type: 'slide', kept: null });
  const pads = of(pieces, 'pad');
  expect(pads).toHaveLength(2);
  for (const { area } of pads) {
    expect(sizeOf(without([area], [boxFrom(-12, -0.6, -10, -0.5)]))).toBeCloseTo(0);
  }
  expect(of(pieces, 'bolt')).toEqual([]);
  expect(sizeOf(of(pieces, 'ground').map(({ area }) => area))).toBeGreaterThan(0);
});

test('merged concrete fills the space that the ground leaves, with nothing between', () => {
  const pieces = seat({ type: 'merged' }, 'concrete');
  expect(pieces.every(({ surface }) => surface === 'ground')).toBe(true);
  expect(groundAt(pieces, WITHIN)).toBe(0);
  const layer = of(pieces, 'ground').filter(({ back, front }) => back < WITHIN && WITHIN < front);
  expect(sizeOf(layer.map(({ area }) => area))).toBeCloseTo(15);
  const [own] = groundIn([joint({ type: 'merged' })]);
  expect(own).toMatchObject({ member: 0, gone: [] });
  expect(sizeOf(own?.smooth ?? [])).toBeGreaterThan(1);
  // Nor is an edge broken off along it.
  const [inFront] = of(pieces, 'ground').filter(({ front }) => front > WITHIN);
  expect(sizeOf(shared(inFront?.smooth ?? [], grown([REGION], 0.01)))).toBeGreaterThan(1);
});

test('what passes the ground has a gap around it and nothing that holds it', () => {
  const pieces = seat({ type: 'separate' });
  expect(pieces.every(({ surface }) => surface === 'ground')).toBe(true);
  const layer = of(pieces, 'ground').filter(({ back, front }) => back < WITHIN && WITHIN < front);
  expect(sizeOf(layer.map(({ area }) => area))).toBeLessThan(14.9);
});

test('ground that keeps the space is left whole, and the member ends at its face', () => {
  const kept = { anchor: 0 };
  const own = joint({ type: 'slide', kept }, kept);
  const pieces = groundwork([BANK], [box('timber', BEAM)], [THIN], [own], FRONT);
  expect(of(pieces, 'ground')).toHaveLength(1);
  const seam = of(pieces, 'pad').map(({ area }) => area);
  expect(seam.length).toBeGreaterThan(0);
  expect(sizeOf(shared(seam, BANK.areas))).toBeCloseTo(0);
  const [{ gone } = { gone: [] }] = groundIn([own]);
  expect(sizeOf(without([REGION], gone))).toBeCloseTo(0);
});

test('a bolted cable ends in a sleeve that reaches out of the ground', () => {
  const [sleeve, ...rest] = of(seat({ type: 'bolted' }, 'cable'), 'plate');
  expect(rest).toEqual([]);
  expect(sizeOf(shared(sleeve ? [sleeve.area] : [], [boxFrom(-10, -1, -5, 1)]))).toBeGreaterThan(
    0.1,
  );
});

test('soil is drawn elsewhere, and ground inside of a member is left as it is', () => {
  const soil = { ...BANK, material: 'soil' as const };
  const own = joint({ type: 'glued', kept: null });
  expect(groundwork([soil], [box('steel', BEAM)], [THIN], [own], FRONT)).toEqual([]);
  const small = box('concrete', [-12, -0.5, -10, 0]);
  const pieces = groundwork([small], [box('steel', BEAM)], [THIN], [own], FRONT);
  expect(pieces).toHaveLength(1);
});

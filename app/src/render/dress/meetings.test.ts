import { expect, test } from 'vitest';
import type { JointShape, JointType, MaterialId, MemberShape } from '../../engine';
import { cutBackIn, meetingsOf } from './meetings';

type At = readonly [x: number, y: number];

/** A straight member. */
function bar(material: MaterialId, height: number, from: At, to: At): MemberShape {
  const axis = [from, to].map(([x, y]) => ({ position: { x, y }, height }));
  return { material, outline: new Float64Array(), holes: [], middles: [], axis };
}

function joint(a: number, b: number, [x, y]: At, type: JointType['type'] = 'bolted'): JointShape {
  const [l, r, d, u] = [x - 0.2, x + 0.2, y - 0.2, y + 0.2];
  return {
    between: [{ member: a }, { member: b }],
    near: { x, y },
    joint: { type, kept: null } as JointType,
    region: { outline: new Float64Array([l, d, r, d, r, u, l, u]), holes: [] },
    kept: { member: a },
    edge: [],
    choices: [],
  };
}
const separate = (a: number, b: number, at: At): JointShape => ({
  ...joint(a, b, at),
  joint: { type: 'separate' },
});

const deck = (material: MaterialId = 'timber') => bar(material, 0.6, [-10, 0], [10, 0]);
const post = (x: number, material: MaterialId = 'timber') => bar(material, 0.4, [x, 0], [x, 4]);
const bolted = (a: number, b: number, at: At): JointShape => ({
  ...joint(a, b, at),
  joint: { type: 'bolted' },
});
const merged = (a: number, b: number, at: At): JointShape => ({
  ...joint(a, b, at),
  joint: { type: 'merged' },
});

test('a member that ends goes into the one that runs on, whichever comes first', () => {
  for (const [members, host] of [
    [[deck(), post(0)], 0],
    [[post(0), deck()], 1],
  ] as const) {
    const [meeting] = meetingsOf(members, [bolted(0, 1, [0, 0])]);
    expect(meeting?.host.member).toBe(host);
    expect(meeting?.guest.ends).toBe(-1);
    expect(meeting?.host.ends).toBe(0);
  }
});

test('a member keeps the part it has at its other joints', () => {
  // Both the post and the slender beam end in the corner. Alone, the slender one would go in.
  const beam = bar('timber', 0.3, [0, 4], [6, 4]);
  const corner = bolted(1, 2, [0, 4]);
  const [alone] = meetingsOf([deck(), post(0), beam], [corner]);
  expect(alone?.guest.member).toBe(2);
  const all = meetingsOf([deck(), post(0), beam], [corner, bolted(0, 1, [0, 0])]);
  expect(all.map(({ guest }) => guest.member)).toEqual([1, 1]);
});

test('mirrored bridges are made in the same way', () => {
  const half = (side: number) => [
    bar('timber', 0.3, [side * 6, 0], [side * 2, 4]),
    bar('timber', 0.3, [side * 2, 4], [side * 2, 0]),
  ];
  const members = [deck(), ...half(-1), ...half(1)];
  const joints = [-1, 1].flatMap((side, i) => [
    merged(0, 1 + 2 * i, [side * 6, 0]),
    merged(0, 2 + 2 * i, [side * 2, 0]),
    merged(1 + 2 * i, 2 + 2 * i, [side * 2, 4]),
  ]);
  const guests = meetingsOf(members, joints).map(({ joint, guest }) => ({
    x: Math.abs(joint.near.x),
    y: joint.near.y,
    right: joint.near.x > 0,
    kind: guest.member === 0 ? 'deck' : (guest.member - 1) % 2,
  }));
  const on = (right: boolean) =>
    guests.filter((one) => one.right === right).map(({ x, y, kind }) => [x, y, kind]);
  expect(on(true)).toEqual(on(false));
  expect(on(true)).toHaveLength(3);
});

test('how a joint is made follows from its type and materials', () => {
  const craft = (host: MaterialId, guest: MaterialId, made: JointShape) =>
    meetingsOf([deck(host), post(0, guest)], [made])[0]?.craft;
  const at: At = [0, 0];
  expect(craft('timber', 'timber', merged(0, 1, at))).toBe('glued up');
  expect(craft('timber', 'timber', bolted(0, 1, at))).toBe('strapped');
  expect(craft('steel', 'steel', merged(0, 1, at))).toBe('welded');
  expect(craft('steel', 'steel', bolted(0, 1, at))).toBe('plated');
  expect(craft('steel', 'timber', bolted(0, 1, at))).toBe('plated');
  expect(craft('timber', 'steel', bolted(0, 1, at))).toBe('housed');
  expect(craft('concrete', 'steel', bolted(0, 1, at))).toBe('cast');
  expect(craft('timber', 'timber', joint(0, 1, at, 'glued'))).toBe('fitted');
  expect(craft('timber', 'timber', separate(0, 1, at))).toBe('passing');
});

test('the one that keeps the space is the host, and the other one is cut back', () => {
  const kept = { ...joint(0, 1, [0, 0], 'glued'), kept: { member: 1 } };
  const [meeting] = meetingsOf([deck(), post(0)], [kept]);
  expect(meeting?.host.member).toBe(1);
  expect([...cutBackIn([kept, bolted(0, 1, [5, 0])]).keys()]).toEqual([0]);
  const ground = { ...kept, between: [{ member: 1 }, { anchor: 0 }], kept: { anchor: 0 } };
  expect([...cutBackIn([ground as JointShape]).keys()]).toEqual([1]);
});

test('a circle is always the host, and joints with the ground are left out', () => {
  const circle = { ...post(0, 'steel'), axis: [{ position: { x: 0, y: 0 }, height: 0.4 }] };
  const [meeting] = meetingsOf([deck(), circle], [joint(0, 1, [0, 0], 'slide')]);
  expect([meeting?.craft, meeting?.host.member]).toEqual(['pinned', 1]);
  const ground = { ...bolted(0, 1, [0, 0]), between: [{ member: 0 }, { anchor: 0 }] };
  expect(meetingsOf([deck()], [ground as JointShape])).toEqual([]);
});

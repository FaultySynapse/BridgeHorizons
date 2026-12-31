import { expect, test } from 'vitest';
import type { JointShape, JointType, MaterialId, MemberShape, Point } from '../../engine';
import { layOut } from '../layout';
import { sizeOf } from './areas';
import { dress } from './dress';
import { cutBackIn, meetingsOf } from './meetings';
import type { Dress, Piece, Surface } from './pieces';
import { centreOf, isIn, pointsOf } from './plane';
import { trianglesOf } from './triangles';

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
    areas: [
      { outline: new Float64Array([left, low, right, low, right, high, left, high]), holes: [] },
    ],
    middles: [],
    path: [],
    axis: ends.map((position) => ({ position, height })),
  };
}

type Between = readonly [
  host: number,
  guest: number,
  region: readonly number[],
  type?: JointType['type'],
];
const POST: Between = [0, 1, [-0.3, 0, 0.3, 0, 0.3, 0.5, -0.3, 0.5]];

function dressed(
  members: MemberShape[],
  type: JointType['type'],
  between: readonly Between[],
  road: number[] = [],
) {
  const joints = between.map(
    ([a, b, outline, own = type]) =>
      ({
        between: [{ member: a }, { member: b }],
        joint: { type: own, ...((own === 'glued' || own === 'slide') && { kept: null }) },
        region: { outline: new Float64Array(outline), holes: [] },
        kept: { member: a },
      }) as unknown as JointShape,
  );
  const meetings = meetingsOf(members, joints);
  const materials = members.map(({ material }) => material);
  const passing = joints.flatMap(({ joint, between: [a, b] }) =>
    joint.type === 'separate' && 'member' in a && 'member' in b
      ? [[a.member, b.member] as const]
      : [],
  );
  const places = layOut(materials, passing, ROOM);
  return dress(members, meetings, places, new Set(road), cutBackIn(joints));
}

/** A beam with a post that ends in the middle of it. Both are too long to be planks. */
const made = (beam: MaterialId, post: MaterialId, type: JointType['type'], road?: number[]) =>
  dressed([box(beam, [-5, -0.5, 5, 0.5]), box(post, [-0.3, 0, 0.3, 9])], type, [POST], road);
const count = <T>(all: readonly T[], isWanted: (one: T) => boolean) => all.filter(isWanted).length;

const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
const pick = ({ pieces }: Dress, surface: Surface) =>
  pieces.filter((piece) => piece.surface === surface);

/** The middle of members in their layer, and half of their depth. */
const MIDDLE = 2.7;
/** What is made of a surface at this place, this far from the middle of the member on either side. */
const filled = ({ pieces }: Dress, at: Point, off: number) =>
  pieces
    .filter(({ area, back, front, twinAbout, faceOnly }) => {
      if (faceOnly || !isIn(at, area)) return false;
      const covers = (z: number) => back <= z && z <= front;
      return (
        covers(MIDDLE + off) || (twinAbout !== undefined && covers(2 * twinAbout - MIDDLE - off))
      );
    })
    .map(({ surface }) => surface);

test('merged wood is glued with fingers that are cut out of both, with a groove between them', () => {
  const found = made('timber', 'timber', 'merged');
  expect(found.studs).toEqual([]);
  const wood = pick(found, 'timber');
  const own = (member: number) => wood.filter(({ members }) => members[0] === member);
  // The post is cut to end in fingers, which reach into the beam.
  const [post] = own(1).filter(({ back }) => back === MIDDLE);
  const tips = pointsOf(post?.area.outline ?? []).filter(({ y }) => y < 0.45);
  expect(tips.length).toBeGreaterThan(3);
  expect(Math.min(...tips.map(({ y }) => y))).toBeGreaterThan(0);
  // They run with the grain of the post, which goes up.
  const [[u0 = 0] = [], [u1 = 0] = []] = [0, 1].map((y) => post?.grain({ x: 0, y }) ?? []);
  expect(Math.abs(u1 - u0)).toBeCloseTo(1);
  // Neither lies on top of the other anywhere, and only the groove is empty.
  const [groove, ...more] = pick(found, 'gap');
  expect(more).toEqual([]);
  let grooves = 0;
  for (let x = -0.29; x < 0.3; x += 0.0137) {
    for (let y = 0.2; y < 0.6; y += 0.0171) {
      expect(filled(found, { x, y }, 0.1).length).toBe(1);
      const isGroove = groove !== undefined && isIn({ x, y }, groove.area);
      if (isGroove) grooves++;
      expect(filled(found, { x, y }, 0.199).length).toBe(isGroove ? 0 : 1);
    }
  }
  expect(grooves).toBeGreaterThan(5);
});

test('bolted wood has an iron strap along each member, on both faces', () => {
  const found = made('timber', 'timber', 'bolted');
  const straps = pick(found, 'iron').map(({ area }) => pointsOf(area.outline));
  expect(straps).toHaveLength(2);
  const [level, upright] = straps;
  expect(span(level?.map(({ x }) => x) ?? [])).toBeGreaterThan(1);
  expect(span(upright?.map(({ y }) => y) ?? [])).toBeGreaterThan(0.6);
  // The upright one reaches the other, and neither goes past the wood.
  expect(Math.min(...(upright?.map(({ y }) => y) ?? []))).toBeCloseTo(0);
  expect(found.studs).toHaveLength(6);
  const [low, high] = [2.7 - 0.204, 2.7 + 0.204];
  for (const { kind, z, back } of found.studs) {
    expect(kind).toBe('lag');
    expect(z).toBeGreaterThan(high);
    expect(back).toBeLessThan(low);
  }
});

test('merged steel has a weld where it is cut, and none inside of another member', () => {
  const [weld, ...more] = pick(made('steel', 'steel', 'merged'), 'weld');
  expect(more).toEqual([]);
  const points = pointsOf(weld?.area.outline ?? []);
  for (const { y } of points) expect(Math.abs(y - 0.5)).toBeLessThan(0.05);
  expect(span(points.map(({ x }) => x))).toBeCloseTo(0.6);

  // Two posts side by side that overlap: their own seam ends at the beam.
  const members = [
    box('steel', [-5, -0.5, 5, 0.5]),
    box('steel', [-0.3, 0, 0.3, 4]),
    box('steel', [0.2, 0, 0.6, 4]),
  ];
  const all = pick(
    dressed(members, 'merged', [
      POST,
      [0, 2, [0.2, 0, 0.6, 0, 0.6, 0.5, 0.2, 0.5]],
      [1, 2, [0.2, 0, 0.3, 0, 0.3, 4, 0.2, 4]],
    ]),
    'weld',
  );
  expect(all).toHaveLength(3);
  for (const { area } of all) {
    expect(Math.min(...pointsOf(area.outline).map(({ y }) => y))).toBeGreaterThan(0.45);
  }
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

test('steel has no flange where it is joined to other steel', () => {
  for (const type of ['merged', 'bolted'] as const) {
    const found = made('steel', 'steel', type);
    const flangeAt = (x: number, y: number) =>
      count(
        pick(found, 'steel'),
        ({ area, front, members }) =>
          members[0] === 1 && front > MIDDLE + 0.05 && isIn({ x, y }, area),
      );
    // The post has one along each side, and at its free end, but not where it stands on the beam.
    expect([flangeAt(-0.29, 1), flangeAt(0.29, 1), flangeAt(0.01, 8.99)], type).toEqual([1, 1, 1]);
    expect(flangeAt(0.01, 0.51), type).toBe(0);
  }
});

test('steel sits in a pocket that is cut into the wood, under a plate that is whole', () => {
  const crossing: Between = [0, 1, [-0.3, -0.5, 0.3, -0.5, 0.3, 0.5, -0.3, 0.5]];
  const through = dressed(
    [box('timber', [-5, -0.5, 5, 0.5]), box('steel', [-0.3, -4, 0.3, 4])],
    'bolted',
    [crossing],
  );
  for (const found of [made('timber', 'steel', 'bolted'), through]) {
    // No wood where the steel is, nor right next to it.
    for (const off of [-0.1, 0, 0.1]) {
      for (const x of [-0.31, 0, 0.29, 0.31]) {
        for (const y of [0.02, 0.2, 0.49]) {
          expect(filled(found, { x, y }, off)).not.toContain('timber');
        }
      }
      expect(filled(found, { x: 0.33, y: 0.2 }, off)).toEqual(['timber']);
    }
    // In front of it is wood, and then the plate, on both faces.
    for (const side of [-1, 1]) {
      expect(filled(found, { x: 0.05, y: 0.2 }, side * 0.17)).toEqual(['timber']);
      for (const x of [-0.4, 0.05, 0.4]) {
        expect(filled(found, { x, y: 0.2 }, side * 0.195)).toEqual(['iron']);
      }
    }
  }
  // It is as deep as the steel is long.
  expect(filled(made('timber', 'steel', 'bolted'), { x: 0, y: -0.05 }, 0)).toEqual(['timber']);
});

test('one plate is let into the wood around all steel that is close', () => {
  const beam = box('timber', [-5, -0.5, 5, 0.5]);
  const post = (x: number) => box('steel', [x - 0.2, 0, x + 0.2, 4]);
  const at = (guest: number, x: number): Between => [
    0,
    guest,
    [x - 0.2, 0, x + 0.2, 0, x + 0.2, 0.5, x - 0.2, 0.5],
  ];
  const found = dressed([beam, post(0), post(0.5), post(3)], 'bolted', [
    at(1, 0),
    at(2, 0.5),
    at(3, 3),
  ]);
  const wood = Math.max(...pick(found, 'timber').map(({ front }) => front));
  const plates = pick(found, 'iron').filter(({ back, front }) => back > 2.8 && front > wood);
  expect(plates).toHaveLength(2);
  for (const { area } of plates) {
    const middle = centreOf(pointsOf(area.outline));
    for (const { x, y } of pointsOf(area.outline)) {
      // Within the wood, which leaves room for it.
      expect(Math.abs(y)).toBeLessThan(0.5);
      expect(
        filled(found, { x: x + 0.001 * Math.sign(middle.x - x), y: 0.99 * y }, 0.195),
      ).not.toContain('timber');
    }
  }
  for (const { kind, at } of found.studs) {
    expect(kind).toBe('lag');
    expect(plates.some(({ area }) => isIn(at, area))).toBe(true);
  }
});

test('openings in beams that are close to each other each have a plate of their own', () => {
  const members = [
    box('timber', [-5, -0.5, 5, 0.5]),
    box('timber', [-5, 0.7, 5, 1.7]),
    box('steel', [-0.2, -2, 0.2, 4]),
  ];
  const at = (host: number, low: number): Between => [
    host,
    2,
    [-0.2, low, 0.2, low, 0.2, low + 1, -0.2, low + 1],
  ];
  const plates = pick(dressed(members, 'bolted', [at(0, -0.5), at(1, 0.7)]), 'iron')
    .filter(({ back }) => back > 2.8)
    .map(({ members }) => members[0]);
  expect(plates.sort()).toEqual([0, 1]);
});

test('a plate holds wood that ends at steel', () => {
  const { pieces } = made('steel', 'timber', 'bolted');
  expect(count(pieces, ({ surface }) => surface === 'plate')).toBe(1);
});

test('merged members also lie on the material of each other, which is there only once', () => {
  const owners = (type: 'merged' | 'bolted') =>
    new Set(made('timber', 'timber', type).pieces.map(({ members }) => members.length));
  expect(owners('merged')).toEqual(new Set([2]));
  expect(owners('bolted')).toEqual(new Set([1]));
});

test('two of concrete are one piece, without an edge where they meet', () => {
  const found = made('concrete', 'concrete', 'merged');
  for (const y of [0.2, 0.45, 0.55, 1]) {
    expect(filled(found, { x: 0.05, y }, 0.1)).toEqual(['concrete']);
  }
  const bodies = pick(found, 'concrete');
  expect(bodies).toHaveLength(2);
  for (const body of bodies) {
    const { position } = trianglesOf(body);
    // Near the seam all of it reaches the front.
    const front = Math.max(...bodies.map((piece) => piece.front));
    const corners = Array.from({ length: position.length / 3 }, (_, i) => position.slice(3 * i));
    const isLevel = corners.some(
      ([x = 9, y = 9, z]) => Math.abs(x) < 0.29 && Math.abs(y - 0.5) < 1e-4 && z === front,
    );
    const isAtCorner = corners.some(
      ([x = 9, y = 9, z]) =>
        Math.abs(Math.abs(x) - 0.3) < 0.02 && Math.abs(y - 0.5) < 1e-4 && z === front,
    );
    expect(isLevel || isAtCorner).toBe(true);
  }
});

test('straps lie in the wood', () => {
  const found = made('timber', 'timber', 'bolted');
  for (const { area } of pick(found, 'iron')) {
    const { x, y } = centreOf(pointsOf(area.outline));
    for (const side of [-1, 1]) {
      const at = filled(found, { x, y }, side * 0.193);
      expect(at).toContain('iron');
      expect(at).not.toContain('timber');
      expect(filled(found, { x, y }, side * 0.15)).toEqual(['timber']);
    }
  }
});

test('which joints share a plate does not depend on their order', () => {
  const at = (x: number, high: number) => box('steel', [x - high / 2, 0, x + high / 2, 4]);
  const members = [box('steel', [-5, -0.5, 5, 0.5]), at(0, 1.4), at(1.4, 0.2)];
  const between = [1, 2].map((guest): Between => {
    const [left = 0, , right = 0] = members[guest]?.areas[0]?.outline ?? [];
    return [0, guest, [left, 0, right, 0, right, 0.5, left, 0.5]];
  });
  const plates = (order: Between[]) => pick(dressed(members, 'bolted', order), 'plate').length;
  expect(plates(between)).toBe(1);
  expect(plates(between.reverse())).toBe(1);
});

test('a member that is trimmed where it crosses another ends there', () => {
  const beam = box('steel', [-5, -0.5, 5, 0.5]);
  const through = box('steel', [-0.3, -4, 0.3, 4]);
  // All of it above the beam is cut away.
  const cut = { ...through, areas: box('steel', [-0.3, -4, 0.3, 0.5]).areas };
  const highest = (post: MemberShape) => {
    const between: Between[] = [[0, 1, [-0.3, -0.5, 0.3, -0.5, 0.3, 0.5, -0.3, 0.5]]];
    const { pieces, studs } = dressed([beam, post], 'bolted', between);
    return Math.max(
      ...pieces.flatMap(({ area }) => pointsOf(area.outline).map(({ y }) => y)),
      ...studs.map(({ at }) => at.y),
    );
  };
  expect(highest(through)).toBeGreaterThan(3.9);
  expect(highest(cut)).toBeLessThan(0.51);
});

test.each(['steel', 'timber'] as const)(
  '%s that ends at the far edge shows no joint there',
  (material) => {
    const members = [box(material, [-0.3, -3, 0.3, 3]), box(material, [-5, -0.5, 0.3, 0.5])];
    const { pieces } = dressed(members, 'merged', [
      [0, 1, [-0.3, -0.5, 0.3, -0.5, 0.3, 0.5, -0.3, 0.5]],
    ]);
    const reach = (shown: readonly Piece[]) =>
      Math.max(...shown.flatMap(({ area }) => pointsOf(area.outline).map(({ x }) => x)));
    expect(reach(pieces)).toBeLessThan(0.301);
    const seam = material === 'steel' ? 'weld' : 'gap';
    expect(reach(pieces.filter(({ surface }) => surface === seam))).toBeLessThan(0);
  },
);

test('a strap stays on wood that gets narrower', () => {
  const beam = box('timber', [-5, -0.5, 5, 0.5]);
  const outline = new Float64Array([-1.5, 0, 1.5, 0, 0, 2.4]);
  const triangle: MemberShape = {
    ...beam,
    areas: [{ outline, holes: [] }],
    axis: [
      { position: { x: 0, y: 0 }, height: 3 },
      { position: { x: 0, y: 2.4 }, height: 0.01 },
    ],
  };
  const between: Between = [0, 1, [-1.5, 0, 1.5, 0, 1.2, 0.5, -1.2, 0.5]];
  const [strap] = pick(dressed([beam, triangle], 'bolted', [between]), 'iron').filter(({ area }) =>
    pointsOf(area.outline).some(({ y }) => y > 0.5),
  );
  const above = pointsOf(strap?.area.outline ?? []).filter(({ y }) => y > 0.5);
  expect(above.length).toBeGreaterThan(0);
  for (const at of above) expect(isIn(at, { outline, holes: [] })).toBe(true);
});

test('a steel triangle has no plates in the air beside it', () => {
  const beam = box('steel', [-5, -0.5, 5, 0.5]);
  const post = box('steel', [-1, 0, 1, 4]);
  const triangle = {
    ...post,
    areas: [{ outline: new Float64Array([-1, 0, 1, 0, 0, 4]), holes: [] }],
  };
  const between: Between = [0, 1, [-1, 0, 1, 0, 0.9, 0.5, -0.9, 0.5]];
  // Between the plate that rounds off a corner and where the side of the triangle is.
  const beside = (guest: MemberShape) =>
    dressed([beam, guest], 'merged', [between]).pieces.filter(({ area }) =>
      pointsOf(area.outline).some(({ x, y }) => y > 0.6 && y < 1 && Math.abs(x) > 1 - y / 4 + 0.01),
    ).length;
  expect(beside(triangle)).toBe(0);
  expect(beside(post)).toBeGreaterThan(0);
});

test('steel is not rounded off on the outside of a bend', () => {
  const members = [box('steel', [-5, 2.5, 0.3, 3.5]), box('steel', [-0.3, -3, 0.3, 3.5])];
  const between: Between = [0, 1, [-0.3, 2.5, 0.3, 2.5, 0.3, 3.5, -0.3, 3.5]];
  const { pieces } = dressed(members, 'merged', [between]);
  const xs = pieces.flatMap(({ area }) => pointsOf(area.outline).map(({ x }) => x));
  expect(Math.max(...xs)).toBeLessThan(0.33);
});

test.each(['steel', 'timber'] as const)('all that is left of cut %s is shown', (material) => {
  const [one, two] = [box(material, [-5, 0, -2, 1]), box(material, [2, 0, 5, 1])];
  const cut = { ...box(material, [-5, 0, 5, 1]), areas: [...one.areas, ...two.areas] };
  const { pieces } = dressed([cut], 'merged', []);
  const bodies = pieces.filter(({ isBody }) => isBody);
  // Close to the edge, where steel has a flange in front of its web.
  for (const at of [-3.3, 3.3].map((x) => ({ x, y: 0.97 }))) {
    expect(bodies.filter(({ area }) => isIn(at, area))).toHaveLength(1);
    const shown = pieces.filter(({ area }) => isIn(at, area));
    expect(shown).toHaveLength(material === 'steel' ? 2 : 1);
  }
});

test('a pin without its middle has no nut', () => {
  const pin = box('steel', [-0.2, -0.2, 0.2, 0.2]);
  const whole = { ...pin, axis: [{ position: { x: 0, y: 0 }, height: 0.4 }] };
  const cut = { ...whole, areas: box('steel', [-0.2, -0.2, -0.1, 0.2]).areas };
  const count = (member: MemberShape) => dressed([member], 'merged', []).pieces.length;
  expect([count(whole), count(cut)]).toEqual([3, 1]);
});

test('a cable is held by a plate with bolts, but goes into wood', () => {
  for (const [beam, rope] of [
    ['steel', 'cable'],
    ['cable', 'cable'],
    ['cable', 'steel'],
    ['cable', 'timber'],
  ] as const) {
    for (const type of ['merged', 'bolted'] as const) {
      const held = made(beam, rope, type);
      expect(pick(held, 'plate'), `${beam} ${rope}`).toHaveLength(1);
      expect(held.studs.length).toBeGreaterThan(3);
    }
  }
  const inWood = made('timber', 'cable', 'bolted');
  expect(inWood.studs).toEqual([]);
  expect(new Set(inWood.pieces.map(({ surface }) => surface))).toEqual(
    new Set(['timber', 'cable']),
  );
  const [collar] = pick(made('concrete', 'cable', 'bolted'), 'plate');
  expect(collar).toBeDefined();
});

test('a plate covers the joint of two that both end there at a sharp angle', () => {
  const beam = box('steel', [-5, -0.4, 5, 0.4]);
  // A stay that comes down to the end of the beam.
  const stay: MemberShape = {
    material: 'cable',
    areas: [{ outline: new Float64Array([4.93, 0.07, 0, 5.07, 0, 4.93, 4.93, -0.07]), holes: [] }],
    middles: [],
    path: [],
    axis: [
      { position: { x: 0, y: 5 }, height: 0.2 },
      { position: { x: 5, y: 0 }, height: 0.2 },
    ],
  };
  const held = dressed([beam, stay], 'bolted', [[0, 1, [4.6, 0.4, 4.9, 0.4, 5, 0, 4.9, 0]]]);
  const [plate] = pick(held, 'plate');
  expect(plate && isIn({ x: 4.75, y: 0.25 }, plate.area)).toBe(true);
  expect(held.studs.length).toBeGreaterThan(1);
});

test('the edges of a cable that gets thinner are no rounder than its thin end allows', () => {
  const thin = { ...box('cable', [-5, -0.1, 5, 0.1]) };
  const [from, to] = thin.axis;
  if (!from || !to) throw new Error('No axis');
  const [rope] = pick(
    dressed([{ ...thin, axis: [from, { ...to, height: 0.06 }] }], 'bolted', []),
    'cable',
  );
  expect(rope?.chamfer).toBeCloseTo(0.02);
});

test('a road on cables has planks between them', () => {
  const across = made('cable', 'cable', 'bolted', [0]).pieces.filter(({ back }) => back === 0);
  expect(new Set(across.map(({ surface }) => surface))).toEqual(new Set(['timber']));
});

test('a road reaches from side to side', () => {
  for (const material of ['steel', 'timber', 'concrete'] as const) {
    const backs = (road: number[]) =>
      made(material, 'steel', 'bolted', road).pieces.map(({ back }) => back);
    expect(Math.min(...backs([0])), material).toBe(0);
    expect(Math.min(...backs([])), material).toBeGreaterThan(ROOM.inner);
    if (material === 'concrete') continue;
    // What lies between the sides does not count as the member, so a break does not show there.
    const bodies = made(material, 'steel', 'bolted', [0]).pieces.filter(({ isBody }) => isBody);
    expect(Math.min(...bodies.map(({ back }) => back)), material).toBeGreaterThan(ROOM.inner);
  }
});

test('glue fills the gap, as deep as both, and a sliding joint leaves it open', () => {
  for (const host of ['timber', 'concrete'] as const) {
    // A road of concrete reaches from side to side.
    const found = made(host, 'timber', 'glued', host === 'concrete' ? [0] : []);
    const at = { x: 0.05, y: 0.51 };
    for (const off of [-0.15, 0, 0.15]) expect(filled(found, at, off)).toEqual(['glue']);
    for (const { back, front, twinAbout = 0 } of pick(found, 'glue')) {
      expect(front).toBeGreaterThan(back);
      expect([front, 2 * twinAbout - front].map((z) => Math.abs(z - MIDDLE) < 0.3)).toEqual([
        true,
        true,
      ]);
    }
  }
  const sliding = made('timber', 'timber', 'slide');
  expect(pick(sliding, 'glue')).toEqual([]);
  expect(filled(sliding, { x: 0.05, y: 0.51 }, 0)).toEqual([]);
  expect(filled(sliding, { x: 0.05, y: 0.54 }, 0)).toEqual(['timber']);
});

test('a flange runs along the edge of steel only, also where a joint has cut into it', () => {
  // A post that goes through most of the beam leaves a deep notch in it.
  const members = [box('steel', [-5, -0.5, 5, 0.5]), box('steel', [-0.3, -0.4, 0.3, 4])];
  const region = [-0.3, -0.4, 0.3, -0.4, 0.3, 0.5, -0.3, 0.5];
  const found = dressed([members[1], members[0]] as MemberShape[], 'slide', [[0, 1, region]]);
  const flanges = pick(found, 'steel').filter(
    ({ members: [own], front, isBody }) => own === 1 && !isBody && front > MIDDLE + 0.08,
  );
  const size = flanges.reduce((sum, { area }) => sum + sizeOf([area]), 0);
  // All around it: two long sides, two ends, and the notch.
  const edge = 2 * 10 + 2 * 1 + 2 * 0.93;
  expect(size).toBeGreaterThan(0.9 * 0.055 * edge);
  expect(size).toBeLessThan(1.02 * 0.055 * edge);
  for (const x of [-3.1, -1.1, 1.1, 3.1]) {
    expect(flanges.some(({ area }) => isIn({ x, y: 0 }, area))).toBe(false);
  }
});

test('a pocket has room for steel that passes other steel in it', () => {
  const members = [
    box('timber', [-5, -0.5, 5, 0.5]),
    box('steel', [-0.3, -4, 0.3, 4]),
    box('steel', [-0.2, -4, 0.2, 4]),
  ];
  const region = [-0.2, -0.5, 0.2, -0.5, 0.2, 0.5, -0.2, 0.5];
  const found = dressed(members, 'bolted', [
    [0, 1, [-0.3, -0.5, 0.3, -0.5, 0.3, 0.5, -0.3, 0.5]],
    [0, 2, region],
    [1, 2, region, 'separate'],
  ]);
  const steel = pick(found, 'steel').filter(({ area }) => isIn({ x: 0.19, y: 0.1 }, area));
  const reach = Math.max(...steel.map(({ front }) => front - MIDDLE));
  expect(reach).toBeGreaterThan(0.07);
  expect(filled(found, { x: 0.1, y: 0.1 }, reach + 0.01)).not.toContain('timber');
  expect(filled(found, { x: 0.1, y: 0.1 }, -reach - 0.01)).not.toContain('timber');
});

test('members that are the same, or inside of another, still have pieces of their own', () => {
  const beam = box('timber', [-5, -0.5, 5, 0.5]);
  const inside = box('timber', [-4.5, -0.2, 4.5, 0.2]);
  const all = [-5, -0.5, 5, -0.5, 5, 0.5, -5, 0.5];
  const same = dressed([beam, beam], 'merged', [[0, 1, all]]);
  const within = dressed([beam, inside], 'merged', [
    [0, 1, [-4.5, -0.2, 4.5, -0.2, 4.5, 0.2, -4.5, 0.2]],
  ]);
  for (const { pieces } of [same, within]) {
    expect(new Set(pieces.map(({ members }) => members[0]))).toEqual(new Set([0, 1]));
  }
  expect(filled(within, { x: 0, y: 0 }, 0)).toEqual(['timber']);
});

test('fingers stay out of what belongs to a third member', () => {
  const members = [
    box('timber', [-6, -0.35, 6, 0.35]),
    box('timber', [-0.3, 0, 0.3, 9]),
    box('timber', [0.1, 0, 0.7, 9]),
  ];
  const found = dressed(members, 'merged', [
    [0, 1, [-0.3, 0, 0.3, 0, 0.3, 0.35, -0.3, 0.35]],
    [0, 2, [0.1, 0, 0.7, 0, 0.7, 0.35, 0.1, 0.35]],
    [1, 2, [0.1, 0, 0.3, 0, 0.3, 9, 0.1, 9]],
  ]);
  for (let x = -0.35; x < 0.75; x += 0.0173) {
    for (let y = 0.05; y < 0.6; y += 0.0191) {
      const isWood = members.some(({ areas }) => areas.some((area) => isIn({ x, y }, area)));
      expect(filled(found, { x, y }, 0.1).length).toBe(isWood ? 1 : 0);
    }
  }
});

test('a small steel shape is open inside of its flange', () => {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (i * Math.PI) / 6);
  const outline = new Float64Array(corners.flatMap((a) => [0.25 * Math.cos(a), 1.5 * Math.sin(a)]));
  // A preset shape can be very low at its ends.
  const oval = { ...box('steel', [-0.25, -1.5, 0.25, 1.5]), areas: [{ outline, holes: [] }] };
  const axis = [-1.5, 0, 1.5].map((y) => ({ position: { x: 0, y }, height: y ? 0.05 : 0.5 }));
  const found = dressed([{ ...oval, axis }], 'bolted', []);
  const flanges = pick(found, 'steel').filter(({ isBody }) => !isBody);
  const front = Math.max(...flanges.map((piece) => piece.front));
  let size = 0;
  for (const flange of flanges) {
    const { position: at } = trianglesOf(flange);
    for (let i = 0; i < at.length; i += 9) {
      const [ax = 0, ay = 0, az, bx = 0, by = 0, bz, cx = 0, cy = 0, cz] = at.slice(i, i + 9);
      if (az !== front || bz !== front || cz !== front) continue;
      size += ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
    }
  }
  expect(size).toBeGreaterThan(0.02);
  expect(size).toBeLessThan(0.07);
});

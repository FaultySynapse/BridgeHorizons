import { describe, expect, test } from 'vitest';
import { SETTINGS } from '../backdrop';
import type {
  Achievement,
  CurveType,
  GoalPart,
  JointSetting,
  JointType,
  MaterialId,
  Member,
  Placement,
  Structure,
  Supply,
} from '../engine';
import { costInPlace, testInPlace } from '../engine/run-in-place';
import { heightsOf, STRUCTURE_WIDTH } from '../placeholders';
import { EVERYTHING } from '../skill';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { MUD_FLATS } from './mud-flats';
import { PLANK } from './plank';
import { PROP_IT_UP } from './prop-it-up';
import { ROCKY_GORGE } from './rocky-gorge';
import { ROLLING_VALLEY } from './rolling-valley';
import { challengeOf, clearancesOf, type Scenario } from './scenario';
import { SOFT_BANKS } from './soft-banks';
import { STIFFER_PLANK } from './stiffer-plank';
import { type Stage, TREE } from './tree';
import { CAR } from './vehicles';

/** A member as a player could draw it: points on the grid, with their heights. */
function member(
  material: MaterialId,
  curve: CurveType,
  ...points: [x: number, y: number, height: number][]
): Member {
  const stations = points.map(([x, y, height]) => ({ position: { x, y }, height }));
  return { material, curve, stations };
}

/** A member that lies to one side of its points. */
const beside = (placement: Placement, member: Member): Member => ({ ...member, placement });

/** These members, with these settings for joints between a member and an anchor. */
function joined(
  members: Member[],
  ...joints: [
    member: number,
    anchor: number,
    near: [x: number, y: number],
    type: JointType['type'],
  ][]
): Structure {
  return {
    members,
    joints: joints.map(([index, anchor, [x, y], type]): JointSetting => {
      const between: JointSetting['between'] = [{ member: index }, { anchor }];
      const joint = type === 'glued' || type === 'slide' ? { type, kept: null } : { type };
      return { between, near: { x, y }, joint };
    }),
  };
}

/**
 * For each scenario, designs that pass it and between them earn every achievement. The cheapest are
 * from the optimizer, see docs/tech/optimizer.md.
 */
const DESIGNS: Record<string, (Member[] | Structure)[]> = {
  'first-crossing': [
    joined(
      [beside('left', member('concrete', 'smooth', [-10, -1, 0.2], [0, 2, 0.2], [10, -1, 0.2]))],
      [0, 0, [-10.5, -0.7], 'merged'],
      [0, 1, [10.9, 0], 'merged'],
    ),
    [member('timber', 'straight', [-11, 0, 0.3], [11, 0, 0.3])],
  ],
  'heavy-load': [
    joined(
      [beside('right', member('concrete', 'smooth', [-16, -2, 1.1], [0, 4, 1.1], [16, -2, 1.1]))],
      [0, 0, [-15.2, -2.5], 'glued'],
      [0, 1, [15.5, -1.7], 'bolted'],
    ),
    [member('timber', 'smooth', [-16, -2, 0.7], [0, 1, 0.7], [16, -2, 0.7])],
  ],
  'middle-pier': [
    joined(
      [
        beside('right', member('concrete', 'smooth', [-26, 0, 0.9], [-11, 1, 1.1], [0, -3, 1.5])),
        member('concrete', 'smooth', [0, -4, 0.9], [11, 1, 1.1], [26, 0, 1]),
      ],
      [1, 1, [0.5, -3.6], 'slide'],
    ),
    joined(
      [
        member('concrete', 'smooth', [-26, -2, 1.3], [-12, 1, 1.6], [0, -3, 2]),
        member('concrete', 'smooth', [0, -3, 1.4], [12, 1, 1.6], [26, -2, 1.4]),
      ],
      [0, 1, [-0.6, -3.4], 'glued'],
      [1, 1, [0.5, -3.3], 'glued'],
    ),
    [member('timber', 'smooth', [-26, -2, 0.9], [-2, 5, 0.7], [26, -2, 0.8])],
  ],
  'long-gap': [
    joined(
      [member('concrete', 'smooth', [-26, -2, 1.8], [0, 3, 1.1], [26, -2, 1.9])],
      [0, 0, [-25.5, -1.7], 'slide'],
      [0, 1, [25.5, -1.7], 'slide'],
    ),
    joined(
      [member('concrete', 'smooth', [-26, -3, 1.5], [1, 5, 1.8], [26, -3, 1.4])],
      [0, 0, [-25.6, -2.4], 'merged'],
      [0, 1, [25.6, -2.4], 'merged'],
    ),
    [member('timber', 'smooth', [-26, -2, 1.1], [0, 3, 0.7], [26, -2, 1.1])],
  ],
  'step-up': [
    joined(
      [member('concrete', 'smooth', [-13, -1, 0.7], [-1, 5, 0.7], [13, 2, 0.8])],
      [0, 0, [-12.5, -1.6], 'merged'],
    ),
    // Bolts are dear here.
    joined(
      [member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, 1, 0.4])],
      [0, 0, [-12.5, -0.8], 'glued'],
      [0, 1, [12.5, 1.1], 'glued'],
    ),
  ],
  'soft-banks': [
    joined(
      [
        member(
          'timber',
          'straight',
          [-11, -1, 0.2],
          [-7, 1, 0.2],
          [0, 1, 0.2],
          [7, 1, 0.2],
          [11, -1, 0.2],
        ),
      ],
      [0, 0, [-10.5, -0.8], 'glued'],
      [0, 1, [10.5, -0.8], 'glued'],
    ),
    [member('timber', 'straight', [-12, 0, 0.3], [12, 0, 0.3])],
    [
      beside(
        'right',
        member(
          'steel',
          'straight',
          [-11, -1, 0.15],
          [-6, 0, 0.15],
          [0, 1, 0.15],
          [6, 0, 0.15],
          [11, -1, 0.15],
        ),
      ),
    ],
  ],
};

const structureOf = (design: Member[] | Structure): Structure =>
  Array.isArray(design) ? { members: design, joints: [] } : design;

/** These take long, so they have test files of their own. */
const TRIED_ELSEWHERE = [ROLLING_VALLEY, MUD_FLATS, ROCKY_GORGE];
const TRIED_HERE = TREE.filter(
  ({ scenario }) => !scenario.lesson && !TRIED_ELSEWHERE.includes(scenario),
);

describe.each(TRIED_HERE.map(({ scenario }) => scenario))('$name', (scenario) => {
  test('can be passed, and every achievement earned, but not all by one of these', {
    timeout: 120_000,
  }, async () => {
    const keys = Object.keys(scenario.achievements);
    const setting = {
      site: scenario.site,
      width: STRUCTURE_WIDTH,
      challenge: challengeOf(scenario),
    };
    const earned: string[][] = [];
    for (const design of DESIGNS[scenario.id] ?? []) {
      const structure = structureOf(design);
      for (const { material } of structure.members) expect(scenario.materials).toContain(material);
      const { report } = await testInPlace(structure, setting);
      expect(report.verdict).toBe('passed');
      earned.push(keys.filter((_, i) => report.achievements[i]?.standing === 'earned'));
    }
    expect(new Set(earned.flat())).toEqual(new Set(keys));
    for (const some of earned) expect(some.length).toBeLessThan(keys.length);
  });
});

/** The first thing that anyone would try: a beam from bank to bank, as thick as it comes. */
async function tryBeam(
  { scenario }: Stage,
  material: MaterialId,
  height = heightsOf(material).usual,
) {
  const { from, to } = scenario.task.route;
  // The banks are 4 m wide.
  const [a, b] = [from.x + 2, to.x - 2];
  const members = [
    member(
      material,
      'straight',
      [a, from.y, height],
      [a + 2, from.y, height],
      [b - 2, to.y, height],
      [b, to.y, height],
    ),
  ];
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge: challengeOf(scenario) };
  return (await testInPlace({ members, joints: [] }, setting)).report;
}

test.each(['timber', 'steel'] as const)(
  'a plain beam of %s carries the car',
  { timeout: 60_000 },
  async (material) => {
    const stage = { scenario: FIRST_CROSSING, after: null, price: 0 };
    expect((await tryBeam(stage, material)).verdict).toBe('passed');
  },
);

// On soft banks it is the ground that fails.
const HARDER = TRIED_HERE.slice(1).filter(({ scenario }) => scenario !== SOFT_BANKS);

async function verdictOf(scenario: Scenario, members: Member[]): Promise<string> {
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge: challengeOf(scenario) };
  return (await testInPlace({ members, joints: [] }, setting)).report.verdict;
}

test('any plank from bank to bank passes the first lesson', async () => {
  const { usual } = heightsOf('timber');
  expect(
    await verdictOf(PLANK, [member('timber', 'straight', [-4, 0, usual], [4, 0, usual])]),
  ).toBe('passed');
});

test('a stiffer plank is all that the second lesson takes', { timeout: 60_000 }, async () => {
  const start = STIFFER_PLANK.lesson?.start ?? [];
  expect(await verdictOf(STIFFER_PLANK, [...start])).toBe('failed');
  const withHeight = (height: number) =>
    start.map((each) => ({
      ...each,
      stations: each.stations.map((station) => ({ ...station, height })),
    }));
  for (const height of [0.6, 1]) {
    expect(await verdictOf(STIFFER_PLANK, withHeight(height))).toBe('passed');
  }
});

test('the third lesson takes something under the deck', { timeout: 120_000 }, async () => {
  const start = PROP_IT_UP.lesson?.start ?? [];
  expect(await verdictOf(PROP_IT_UP, [...start])).toBe('failed');
  const { usual } = heightsOf('timber');
  // Neither is a new deck, as thick as it comes, nor one along the old one, a way around it.
  const beam = member('timber', 'straight', [-13, 0, usual], [13, 0, usual]);
  expect(await verdictOf(PROP_IT_UP, [beam])).toBe('failed');
  expect(await verdictOf(PROP_IT_UP, [...start, beam])).toBe('failed');
  const arch = member('timber', 'smooth', [-13, -3, usual], [0, 0, usual], [13, -3, usual]);
  expect(await verdictOf(PROP_IT_UP, [...start, arch])).toBe('passed');
  const props = [-1, 1].map((side) =>
    member('timber', 'straight', [13 * side, -3, usual], [4 * side, 0, usual]),
  );
  expect(await verdictOf(PROP_IT_UP, [...start, ...props])).toBe('passed');
});

test('the lessons teach everything between them, and offer a material to build with', () => {
  const taught = TREE.flatMap(({ scenario, brings = [] }) => [
    ...(scenario.lesson?.offers ?? []),
    ...brings,
  ]);
  expect(new Set(taught)).toEqual(EVERYTHING);
  for (const { scenario } of TREE) {
    const { lesson, materials } = scenario;
    if (lesson)
      expect(materials.some((material) => lesson.offers.includes(material as 'timber'))).toBe(true);
  }
});

test.each(HARDER)('a plain beam fails in $scenario.name', { timeout: 60_000 }, async (stage) => {
  for (const material of ['timber', 'concrete'] as const) {
    expect((await tryBeam(stage, material)).goal[0]?.type).toBe('notMet');
  }
});

test('a plain beam of steel does not carry the heavy truck', { timeout: 60_000 }, async () => {
  const stage = TREE.find(({ scenario }) => scenario === HEAVY_LOAD) ?? TREE[0];
  expect((await tryBeam(stage, 'steel')).goal[0]?.type).toBe('notMet');
});

test.each([
  ['heavy-load', 1],
  ['step-up', 0.7],
  ['long-gap', 2.2],
])('a plain beam thick enough for %s is over its budget', async (id, height) => {
  const stage = TREE.find(({ scenario }) => scenario.id === id) ?? TREE[0];
  const { verdict, goal } = await tryBeam(stage, 'timber', height);
  expect(goal[0]?.type).toBe('met');
  expect(goal[1]).toMatchObject({ type: 'notMet', reason: { type: 'overBudget' } });
  expect(verdict).toBe('failed');
});

test.each([
  // The thinnest that hold, and as short as the banks allow.
  ['first-crossing', 11, 0.2],
  ['soft-banks', 11, 0.3],
])(
  'a plain beam is not cheap enough for a cost target in %s',
  { timeout: 60_000 },
  async (id, end, height) => {
    const { scenario } = TREE.find((stage) => stage.scenario.id === id) ?? TREE[0];
    const members = [member('timber', 'straight', [-end, 0, height], [end, 0, height])];
    const setting = {
      site: scenario.site,
      width: STRUCTURE_WIDTH,
      challenge: challengeOf(scenario),
    };
    const { report } = await testInPlace({ members, joints: [] }, setting);
    expect(report.verdict).toBe('passed');
    const thrifty = Object.keys(scenario.achievements).indexOf('thrifty');
    expect(report.achievements[thrifty]?.standing).toBe('missed');
  },
);

test('cheap steel does not make a plain beam enough over the middle pier', {
  timeout: 60_000,
}, async () => {
  const stage = TREE.find(({ scenario }) => scenario.id === 'middle-pier') ?? TREE[0];
  expect((await tryBeam(stage, 'steel', 0.35)).goal[0]?.type).toBe('notMet');
  // The next step up is over budget.
  const members = [member('steel', 'straight', [-27, 0, 0.4], [27, 0, 0.4])];
  const cost = await costInPlace({ members, joints: [] }, stage.scenario.site, STRUCTURE_WIDTH);
  expect(cost).toBeGreaterThan(10_500);
});

const LIMITED = TREE.filter(({ scenario }) => clearancesOf(scenario.task.goal).length > 0);

test.each(LIMITED)(
  '$scenario.name does not pass with something in the way',
  {
    timeout: 60_000,
  },
  async ({ scenario }) => {
    const setting = {
      site: scenario.site,
      width: STRUCTURE_WIDTH,
      challenge: challengeOf(scenario),
    };
    const [design = []] = DESIGNS[scenario.id] ?? [];
    const working = structureOf(design);
    for (const { of, area } of clearancesOf(scenario.task.goal)) {
      const x = (area.left + area.right) / 2;
      // Loose beside the bridge, so that it holds as before.
      const post = member(
        'timber',
        'straight',
        [x, area.bottom + 1, 0.2],
        [x, area.bottom + 2, 0.2],
      );
      const members = [...working.members, post];
      const { report } = await testInPlace({ ...working, members }, setting);
      expect(report.goal).toContainEqual({
        type: 'notMet',
        time: 0,
        reason: { type: 'inTheWay', of },
      });
      expect(report.verdict).toBe('failed');
    }
  },
);

test.each(LIMITED)('$scenario.name keeps clear of its own ground', async ({ scenario }) => {
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge: challengeOf(scenario) };
  const ground = scenario.site.anchors.map(({ body }) => body);
  const { report } = await testInPlace({ members: ground, joints: [] }, setting);
  // Ships and boats need water in it.
  const lowest = Math.min(
    ...ground.flatMap(({ stations }) =>
      stations.map(({ position, height }) => position.y - height / 2),
    ),
  );
  for (const { of, area } of clearancesOf(scenario.task.goal)) {
    const { floor, below } = SETTINGS[scenario.backdrop];
    if (of !== 'ships' && of !== 'boats') continue;
    expect(floor).toBe('water');
    expect(area.top).toBeGreaterThan(lowest - below + 3);
  }
  const reasons = report.goal.flatMap((part) => (part.type === 'notMet' ? [part.reason.type] : []));
  expect(reasons).not.toContain('inTheWay');
});

test.each(TREE)('$scenario.name has a budget above its cost targets', ({ scenario }) => {
  const costs = ({ type, ...rest }: GoalPart | Achievement) =>
    type === 'costsAtMost' && 'cost' in rest ? [rest.cost] : [];
  const [budget = 0, ...others] = scenario.task.goal.flatMap(costs);
  expect(budget).toBeGreaterThan(0);
  expect(others).toEqual([]);
  for (const target of Object.values(scenario.achievements).flatMap(costs)) {
    expect(target).toBeLessThan(budget);
  }
});

test.each(TREE)('$scenario.name asks for nothing that its supply decides', ({ scenario }) => {
  const { materials: offered, site, achievements } = scenario;
  const { materials = {}, joints = {}, withoutJoints = [] } = site.supply ?? {};
  for (const id of Object.keys(materials)) expect(offered).toContain(id);
  for (const type of withoutJoints) expect(joints).not.toHaveProperty(type);
  for (const share of [...Object.values(materials), ...Object.values(joints)]) {
    expect(share).toBeGreaterThan(0);
  }
  for (const what of Object.values(achievements)) {
    if (what.type === 'madeOnlyOf') expect(offered).toEqual(expect.arrayContaining(what.materials));
    if (what.type === 'withoutJoints') expect(withoutJoints).not.toContain(what.joint.type);
  }
});

test('a level can change what the same bridge costs', async () => {
  const members = [member('timber', 'straight', [-11, 0, 0.3], [11, 0, 0.3])];
  const cost = (supply: Supply) =>
    costInPlace({ members, joints: [] }, { ...FIRST_CROSSING.site, supply }, STRUCTURE_WIDTH);
  const usual = await cost({});
  expect(await cost({ materials: { timber: 0.5 } })).toBeCloseTo(usual - 100 * 22 * 0.3);
  // It lies on a metre of each bank, half above them.
  const bolts = 125 * 2 * 0.15;
  expect(await cost({ joints: { bolted: 3 } })).toBeCloseTo(usual + 2 * bolts);
});

test.each(TREE)('$scenario.name shows the kind of vehicle that it has', ({ scenario }) => {
  expect(scenario.vehicleLook).toBe(scenario.task.vehicle === CAR ? 'car' : 'truck');
});

test('each scenario comes after one that is listed before it, and has an id of its own', () => {
  const before = new Set<string | null>([null]);
  for (const { scenario, after } of TREE) {
    expect(before).toContain(after);
    expect(before).not.toContain(scenario.id);
    before.add(scenario.id);
  }
});

test('nobody gets stuck: whatever was bought first, the rest can still be earned', () => {
  const priced = TREE.filter(({ price }) => price > 0);
  for (let choice = 0; choice < 2 ** priced.length; choice++) {
    const bought = priced.filter((_, i) => choice & (1 << i));
    const reached = new Set<string | null>([null]);
    let points = 0;
    for (const stage of TREE) {
      if (!reached.has(stage.after) || (stage.price > 0 && !bought.includes(stage))) continue;
      reached.add(stage.scenario.id);
      points += Object.keys(stage.scenario.achievements).length - stage.price;
    }
    // Nobody can have bought what they could not reach.
    if (bought.some(({ scenario }) => !reached.has(scenario.id))) continue;
    for (const { scenario, after, price } of priced) {
      if (reached.has(after) && !reached.has(scenario.id)) {
        expect(points).toBeGreaterThanOrEqual(price);
      }
    }
  }
});

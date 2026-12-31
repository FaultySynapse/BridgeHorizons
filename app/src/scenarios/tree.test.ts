import { describe, expect, test } from 'vitest';
import type { Achievement, CurveType, GoalPart, MaterialId, Member } from '../engine';
import { testInPlace } from '../engine/run-in-place';
import { heightsOf, STRUCTURE_WIDTH } from '../placeholders';
import { EVERYTHING } from '../skill';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { PLANK } from './plank';
import { PROP_IT_UP } from './prop-it-up';
import { challengeOf, type Scenario } from './scenario';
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

/** For each scenario, designs that pass it and between them earn every achievement. */
const DESIGNS: Record<string, Member[][]> = {
  'first-crossing': [
    [member('concrete', 'smooth', [-11, -1, 0.2], [0, 1, 0.2], [11, -1, 0.2])],
    [member('timber', 'straight', [-11, 0, 0.3], [11, 0, 0.3])],
  ],
  'heavy-load': [
    [member('concrete', 'smooth', [-16, -2, 1.2], [0, 1, 1.2], [16, -2, 1.2])],
    [member('timber', 'smooth', [-16, -2, 0.9], [0, 1, 0.9], [16, -2, 0.9])],
  ],
  'middle-pier': [
    [
      member('concrete', 'smooth', [-26, -2, 1.2], [-13, 0, 1.2], [0, -3, 1.2]),
      member('concrete', 'smooth', [0, -3, 1.2], [13, 0, 1.2], [26, -2, 1.2]),
    ],
    [
      member('timber', 'straight', [-27, 0, 0.7], [27, 0, 0.7]),
      member('timber', 'straight', [-0.5, -4, 0.6], [-6, 0, 0.6]),
      member('timber', 'straight', [0.5, -4, 0.6], [6, 0, 0.6]),
    ],
  ],
  'long-gap': [
    [member('concrete', 'smooth', [-26, -2, 1.6], [0, 3, 1.6], [26, -2, 1.6])],
    [member('timber', 'smooth', [-26, -2, 1.8], [0, 3, 1], [26, -2, 1.8])],
  ],
  'step-up': [
    [member('concrete', 'smooth', [-13, -1, 1.2], [0, 2, 1.2], [13, 1, 1.2])],
    [member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, 1, 0.4])],
  ],
  'soft-banks': [
    [member('timber', 'straight', [-12, 0, 0.5], [12, 0, 0.5])],
    [
      member('timber', 'straight', [-12, 0, 0.5], [12, 0, 0.5]),
      member('timber', 'straight', [-11, 0, 0.5], [-11, -3, 0.5]),
      member('timber', 'straight', [11, 0, 0.5], [11, -3, 0.5]),
    ],
    [member('steel', 'straight', [-12, 0, 0.2], [12, 0, 0.2])],
  ],
};

const CHALLENGES = TREE.filter(({ scenario }) => !scenario.lesson);

describe.each(CHALLENGES.map(({ scenario }) => scenario))('$name', (scenario) => {
  test('can be passed, and every achievement earned, but not all by one of these', {
    timeout: 60_000,
  }, async () => {
    const keys = Object.keys(scenario.achievements);
    const setting = {
      site: scenario.site,
      width: STRUCTURE_WIDTH,
      challenge: challengeOf(scenario),
    };
    const earned: string[][] = [];
    for (const members of DESIGNS[scenario.id] ?? []) {
      for (const { material } of members) expect(scenario.materials).toContain(material);
      const { report } = await testInPlace({ members, joints: [] }, setting);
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

test.each(['timber', 'steel'] as const)('a plain beam of %s carries the car', async (material) => {
  const stage = { scenario: FIRST_CROSSING, after: null, price: 0 };
  expect((await tryBeam(stage, material)).verdict).toBe('passed');
});

// On soft banks it is the ground that fails.
const HARDER = CHALLENGES.slice(1).filter(({ scenario }) => scenario !== SOFT_BANKS);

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

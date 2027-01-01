import { describe, expect, test } from 'vitest';
import { SETTINGS } from '../backdrop';
import { offerIn } from '../campaign';
import type { Achievement, GoalPart, MaterialId, Member, Structure, Supply } from '../engine';
import { costInPlace, testInPlace } from '../engine/run-in-place';
import { heightsOf, STRUCTURE_WIDTH } from '../placeholders';
import { EVERYTHING, type Offer, type Skill } from '../skill';
import { examplesOf } from './examples';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { deck, member } from './members';
import { MUD_FLATS } from './mud-flats';
import { PLANK } from './plank';
import { PROP_IT_UP } from './prop-it-up';
import { ROCKY_GORGE } from './rocky-gorge';
import { ROLLING_VALLEY } from './rolling-valley';
import { challengeOf, clearancesOf, type Scenario } from './scenario';
import { SOFT_BANKS } from './soft-banks';
import { type Stage, TREE } from './tree';
import { reportOf, testExamples } from './try-designs';
import { CAR, VAN } from './vehicles';

/** These take long, so they have test files of their own. */
const TRIED_ELSEWHERE = [ROLLING_VALLEY, MUD_FLATS, ROCKY_GORGE];
const CHALLENGES = TREE.filter(({ scenario }) => !scenario.lesson);
const TRIED_HERE = TREE.filter(({ scenario }) => !TRIED_ELSEWHERE.includes(scenario));

describe.each(TRIED_HERE.map(({ scenario }) => scenario))('$name', testExamples);

test.each(TREE)('$scenario.name has examples of what it offers', ({ scenario }) => {
  const examples = examplesOf(scenario);
  expect(examples.length).toBeGreaterThan(0);
  expect(new Set(examples.map(({ name }) => name)).size).toBe(examples.length);
  for (const { material } of examples.flatMap(({ structure }) => structure.members)) {
    expect(scenario.materials).toContain(material);
  }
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

test('in First crossing, thickness has to go where the stress is', {
  timeout: 60_000,
}, async () => {
  const shaped = (ends: number, middle: number) => [
    member('timber', 'straight', [-11, 0, ends], [0, 0, middle], [11, 0, ends]),
  ];
  const partsOf = async (members: Member[]) =>
    (await reportOf(FIRST_CROSSING, { members, joints: [] })).goal.map(({ type }) => type);
  // The same all along, it breaks or costs too much.
  expect(await partsOf([deck(-11, 11, 0.2)])).toEqual(['notMet', 'met']);
  expect(await partsOf([deck(-11, 11, 0.3)])).toEqual(['met', 'notMet']);
  // Thin in the middle it holds, and thick in the middle it does not.
  expect(await partsOf(shaped(0.3, 0.2))).toEqual(['met', 'met']);
  expect(await partsOf(shaped(0.2, 0.3))).toEqual(['notMet', 'met']);
});

test('on soft banks, a beam that lies on them slides off or is over the budget', {
  timeout: 60_000,
}, async () => {
  const partsOf = async (height: number, material: MaterialId = 'timber') => {
    const members = [{ ...deck(-11, 11, height), material }];
    return (await reportOf(SOFT_BANKS, { members, joints: [] })).goal.map(({ type }) => type);
  };
  expect((await partsOf(0.3)).slice(0, 2)).toEqual(['notMet', 'met']);
  expect((await partsOf(0.4)).slice(0, 2)).toEqual(['met', 'notMet']);
  // Steel is stronger, but dear.
  expect((await partsOf(0.1, 'steel')).slice(0, 2)).toEqual(['notMet', 'met']);
  expect((await partsOf(0.15, 'steel')).slice(0, 2)).toEqual(['met', 'notMet']);
});

// On soft banks it is the ground that fails.
const HARDER = TRIED_HERE.filter(
  ({ scenario }) => !scenario.lesson && scenario !== FIRST_CROSSING && scenario !== SOFT_BANKS,
);

async function verdictOf(scenario: Scenario, members: Member[]): Promise<string> {
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge: challengeOf(scenario) };
  return (await testInPlace({ members, joints: [] }, setting)).report.verdict;
}

test('the first lesson takes a plank, thicker than it comes', { timeout: 60_000 }, async () => {
  const { usual } = heightsOf('timber');
  expect(await verdictOf(PLANK, [deck(-12, 12, usual)])).toBe('failed');
  for (const height of [0.6, 1]) {
    expect(await verdictOf(PLANK, [deck(-12, 12, height)])).toBe('passed');
  }
});

test('the second lesson takes something under the deck', { timeout: 120_000 }, async () => {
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

/** Whether it has no points but those that a height profile makes by itself. */
const isLevel = (stations: Member['stations']) =>
  stations.length <= 3 && stations.every(({ position }) => position.y === stations[0]?.position.y);

/** What it takes to build this. The rest of the tools only make it easier. */
function skillsFor({ members, joints, trims = [] }: Structure): Set<Skill> {
  const skills = new Set<Skill>(['build']);
  for (const { material, curve, stations, placement = 'centred', road } of members) {
    const heights = stations.map(({ height }) => height);
    skills.add(material as Skill);
    if (curve !== 'straight' && curve !== 'smooth') skills.add('shape');
    else if (curve === 'smooth' || !isLevel(stations)) skills.add('bend');
    if (road) skills.add('road');
    if (heights.some((height) => height !== heightsOf(material).usual)) skills.add('height');
    if (new Set(heights).size > 1) skills.add('profile');
    if (placement !== 'centred') skills.add('side');
  }
  if (joints.length > 0) skills.add('joint');
  if (trims.length > 0) skills.add('trim');
  return skills;
}

/** What the player can have in a scenario who has only passed what leads to it. */
function leastOffer({ scenario, after }: Stage) {
  const passed: Record<string, { achievements: string[] }> = {};
  for (let id = after; id; id = TREE.find((stage) => stage.scenario.id === id)?.after ?? null) {
    passed[id] = { achievements: [] };
  }
  return offerIn(scenario, TREE, { passed, bought: {} });
}

/** The examples of a scenario that take nothing else. */
const within = (scenario: Scenario, offer: Offer) =>
  examplesOf(scenario).filter(({ structure }) =>
    [...skillsFor(structure)].every((skill) => offer.has(skill)),
  );

test.each(CHALLENGES)('$scenario.name can be passed with what the way to it brings', (stage) => {
  expect(within(stage.scenario, leastOffer(stage))).not.toEqual([]);
});

test('First crossing comes before bending, which is a way around its idea', () => {
  const stage = TREE.find(({ scenario }) => scenario === FIRST_CROSSING) ?? TREE[0];
  expect(leastOffer(stage)).not.toContain('bend');
});

test('no level brings much at once', () => {
  for (const { scenario, brings = [] } of TREE) {
    expect(brings.length, scenario.name).toBeLessThanOrEqual(3);
    if (scenario.lesson) expect(brings).toEqual([]);
  }
});

test('the levels teach everything between them, and offer a material to build with', () => {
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
    const [example] = examplesOf(scenario);
    const working = example?.structure ?? { members: [], joints: [] };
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
  expect(scenario.vehicleLook).toBe([CAR, VAN].includes(scenario.task.vehicle) ? 'car' : 'truck');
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
    for (const stage of TREE) {
      if (!reached.has(stage.after) || (stage.price > 0 && !bought.includes(stage))) continue;
      reached.add(stage.scenario.id);
    }
    const visited = TREE.filter(({ scenario }) => reached.has(scenario.id));
    const passed = Object.fromEntries(
      visited.map(({ scenario }) => [scenario.id, { achievements: [] }]),
    );
    // Going back with the tools that came later counts, but not what takes tools from further on.
    const points = visited.reduce((sum, { scenario, price }) => {
      const offer = offerIn(scenario, TREE, { passed, bought: {} });
      return sum + new Set(within(scenario, offer).flatMap(({ earns }) => earns)).size - price;
    }, 0);
    // Nobody can have bought what they could not reach.
    if (bought.some(({ scenario }) => !reached.has(scenario.id))) continue;
    for (const { scenario, after, price } of priced) {
      if (reached.has(after) && !reached.has(scenario.id)) {
        expect(points).toBeGreaterThanOrEqual(price);
      }
    }
  }
});

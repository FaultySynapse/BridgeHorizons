import { describe, expect, test } from 'vitest';
import { SETTINGS } from '../backdrop';
import { scenarioAt } from '../campaign';
import type { Achievement, GoalPart, MaterialId, Member, Structure, Supply } from '../engine';
import { costInPlace, testInPlace } from '../engine/run-in-place';
import { heightsOf, STRUCTURE_WIDTH } from '../placeholders';
import { DEEP_STRAIT } from './deep-strait';
import { examplesOf } from './examples';
import { FIRST_CROSSING } from './first-crossing';
import { HEAVY_LOAD } from './heavy-load';
import { deck, joined, member } from './members';
import { MIDDLE_PIER } from './middle-pier';
import { MUD_FLATS } from './mud-flats';
import { ROCKY_GORGE } from './rocky-gorge';
import { ROLLING_VALLEY } from './rolling-valley';
import { challengeOf, clearancesOf, testSiteOf } from './scenario';
import { SHIPPING_LANES } from './shipping-lanes';
import { SOFT_BANKS } from './soft-banks';
import { STEP_UP } from './step-up';
import { type Stage, TREE } from './tree';
import { reportOf, testClearances, testExamples } from './try-designs';
import { CAR, VAN } from './vehicles';

/** These take long, so they have test files of their own, as the lessons do. */
const TRIED_ELSEWHERE = [ROLLING_VALLEY, MUD_FLATS, ROCKY_GORGE, SHIPPING_LANES, DEEP_STRAIT];
const TRIED_HERE = TREE.filter(
  ({ scenario }) => !scenario.lesson && !TRIED_ELSEWHERE.includes(scenario),
);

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
  const setting = {
    site: testSiteOf(scenario),
    width: STRUCTURE_WIDTH,
    challenge: challengeOf(scenario),
  };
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
  timeout: 120_000,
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
  ({ scenario }) => scenario !== FIRST_CROSSING && scenario !== SOFT_BANKS,
);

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
  const members = [member('steel', 'straight', [-31, 0, 0.4], [31, 0, 0.4])];
  const cost = await costInPlace({ members, joints: [] }, stage.scenario.site, STRUCTURE_WIDTH);
  expect(cost).toBeGreaterThan(9900);
});

test('in Step up an arch has to be joined with something else than bolts', {
  timeout: 60_000,
}, async () => {
  const partsOf = async (structure: Structure) =>
    (await reportOf(STEP_UP, structure)).goal.map(({ type }) => type);
  const arch = member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, 1, 0.4]);
  const on = (type: 'glued' | 'slide') =>
    joined([arch], [0, 0, [-12.5, -0.8], type], [0, 1, [12.5, 1.1], type]);
  expect(await partsOf(joined([arch]))).toEqual(['met', 'notMet']);
  // These leave the banks steeply or are thin there, so they have little to bolt.
  for (const [left, x, middle, right] of [
    [0.4, 0, 0.4, 0.4],
    [0.4, 4, 0.4, 0.3],
    [0.3, 0, 0.5, 0.3],
  ] as const) {
    const steep = member('timber', 'smooth', [-13, 0, left], [x, 3, middle], [13, 2, right]);
    expect(await partsOf(joined([steep]))).toEqual(['met', 'notMet']);
  }
  expect(await partsOf(on('glued'))).toEqual(['met', 'met']);
  // One that slides has nothing to push against.
  expect(await partsOf(on('slide'))).toEqual(['notMet', 'met']);
});

test('one arch over the middle pier breaks or is over the budget', {
  timeout: 120_000,
}, async () => {
  const partsOf = async (material: MaterialId, banks: number, crown: number, rise: number) => {
    const arch = member(material, 'smooth', [-31, -2, banks], [0, rise, crown], [31, -2, banks]);
    const { goal } = await reportOf(MIDDLE_PIER, { members: [arch], joints: [] });
    return goal.slice(0, 2).map(({ type }) => type);
  };
  expect(await partsOf('concrete', 1.6, 1.2, 3)).toEqual(['notMet', 'met']);
  expect(await partsOf('concrete', 1.8, 1.4, 3)).toEqual(['met', 'notMet']);
  expect(await partsOf('timber', 0.8, 0.6, 4)).toEqual(['notMet', 'met']);
  expect(await partsOf('timber', 1, 0.8, 4)).toEqual(['met', 'notMet']);
});

const LIMITED = TREE.filter(({ scenario }) => clearancesOf(scenario.task.goal).length > 0);

describe.each(
  LIMITED.filter((stage) => TRIED_HERE.includes(stage)).map(({ scenario }) => scenario),
)('$name', (scenario) => testClearances(scenario));

test.each(LIMITED)(
  '$scenario.name keeps clear of its own ground',
  { timeout: 60_000 },
  async ({ scenario }) => {
    // Further down, deep water gets narrower than the room that ships need.
    const goal = scenario.task.goal.map((part) =>
      part.type === 'keepsClear' && part.of === 'ships'
        ? {
            ...part,
            area: { ...part.area, bottom: Math.max(part.area.bottom, part.area.top - 10) },
          }
        : part,
    );
    const challenge = challengeOf({ ...scenario, task: { ...scenario.task, goal } });
    // Without a floor, or so much ground takes minutes to land.
    const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge };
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
    const reasons = report.goal.flatMap((part) =>
      part.type === 'notMet' ? [part.reason.type] : [],
    );
    expect(reasons).not.toContain('inTheWay');
  },
);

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
    const points = TREE.filter(({ scenario }) => reached.has(scenario.id)).reduce(
      (sum, { scenario, price }) =>
        sum + new Set(examplesOf(scenario).flatMap(({ earns }) => earns)).size - price,
      0,
    );
    // Nobody can have bought what they could not reach.
    if (bought.some(({ scenario }) => !reached.has(scenario.id))) continue;
    for (const { scenario, after, price } of priced) {
      if (reached.has(after) && !reached.has(scenario.id)) {
        expect(points).toBeGreaterThanOrEqual(price);
      }
    }
  }
});

test('those who played an earlier version go on at a level that is left', () => {
  const at = (last: string, ...passed: string[]) =>
    scenarioAt('', last, TREE, {
      passed: Object.fromEntries(passed.map((id) => [id, { achievements: [] }])),
      bought: {},
    }).id;
  // A lesson that is gone.
  expect(at('prop-it-up', 'plank')).toBe('arch');
  expect(at('prop-it-up', 'plank', 'first-crossing')).toBe('heavy-load');
  // It came after the valley then, and is now on the other branch.
  const passed = ['first-crossing', 'heavy-load', 'step-up', 'soft-banks', 'rolling-valley'];
  expect(at('mud-flats', ...passed)).toBe('rocky-gorge');
  expect(at('rocky-gorge', ...passed)).toBe('rocky-gorge');
});

test('each branch keeps to places of its own, and the lessons share one', () => {
  const branchOf = new Map<string, string>();
  for (const { scenario, branch } of TREE) {
    expect(scenario.lesson !== undefined).toBe(branch === 'tutorial');
    expect(branchOf.get(scenario.backdrop) ?? branch).toBe(branch);
    branchOf.set(scenario.backdrop, branch);
  }
  expect([...branchOf.values()].filter((branch) => branch === 'tutorial')).toHaveLength(1);
});

test('a branch goes on in one piece from where it starts', () => {
  const started = new Set<string>();
  for (const { scenario, branch, after } of TREE) {
    const from = TREE.find(({ scenario: { id } }) => id === after);
    if (scenario.lesson || from?.branch === branch) continue;
    expect(started).not.toContain(branch);
    started.add(branch);
  }
  expect(started).toEqual(new Set(['town', 'waterways', 'highlands']));
});

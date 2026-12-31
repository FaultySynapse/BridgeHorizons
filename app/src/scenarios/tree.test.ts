import { describe, expect, test } from 'vitest';
import type { CurveType, MaterialId, Member } from '../engine';
import { testInPlace } from '../engine/run-in-place';
import { STRUCTURE_WIDTH } from '../placeholders';
import { challengeOf } from './scenario';
import { TREE } from './tree';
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
    [member('concrete', 'smooth', [-11, -1, 0.375], [0, 1, 0.375], [11, -1, 0.375])],
    [member('timber', 'straight', [-13, 0, 0.5], [13, 0, 0.5])],
  ],
  'heavy-load': [
    [member('concrete', 'smooth', [-11, -2, 0.75], [0, 1, 0.75], [11, -2, 0.75])],
    [member('timber', 'straight', [-11, 0, 0.5], [11, 0, 0.5])],
  ],
  'middle-pier': [
    [
      member('concrete', 'smooth', [-19, -1, 0.5], [-9, 0, 0.5], [0, -3, 0.5]),
      member('concrete', 'smooth', [0, -3, 0.5], [9, 0, 0.5], [19, -1, 0.5]),
    ],
    [
      member('timber', 'straight', [-19, 0, 0.5], [19, 0, 0.5]),
      member('timber', 'straight', [0, -4, 0.5], [0, 0, 0.5]),
    ],
  ],
  'step-up': [
    [member('concrete', 'smooth', [-11, -1, 0.5], [0, 2, 0.5], [11, 1, 0.5])],
    [member('timber', 'straight', [-11, 0, 0.5], [-10, 0, 0.5], [10, 2, 0.5], [11, 2, 0.5])],
  ],
  'soft-banks': [
    [member('timber', 'straight', [-12, 0, 0.4], [12, 0, 0.4])],
    [
      member('timber', 'straight', [-12, 0, 0.5], [12, 0, 0.5]),
      member('timber', 'straight', [-11, 0, 0.5], [-11, -3, 0.5]),
      member('timber', 'straight', [11, 0, 0.5], [11, -3, 0.5]),
    ],
    [member('steel', 'straight', [-11, 0, 0.2], [11, 0, 0.2])],
  ],
};

describe.each(TREE.map(({ scenario }) => scenario))('$name', (scenario) => {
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

import { expect, test } from 'vitest';
import type { Member, Structure } from '../engine';
import { testInPlace } from '../engine/run-in-place';
import { STRUCTURE_WIDTH } from '../placeholders';
import { examplesOf } from './examples';
import { challengeOf, type Scenario } from './scenario';

// Helpers for the unit tests of levels that take long to try, which have a file each so that they run
// side by side.

const TIME = { timeout: 240_000 };

export async function reportOf(scenario: Scenario, structure: Structure) {
  const challenge = challengeOf(scenario);
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge };
  return (await testInPlace(structure, setting)).report;
}

/** Tests that each example passes, and that together they earn all achievements, but none by itself. */
export function testExamples(scenario: Scenario): void {
  const keys = Object.keys(scenario.achievements);
  const examples = examplesOf(scenario);

  test.each(examples)('it can be passed with: $name', TIME, async ({ structure, earns }) => {
    const { verdict, achievements } = await reportOf(scenario, structure);
    expect(verdict).toBe('passed');
    expect(keys.filter((_, i) => achievements[i]?.standing === 'earned')).toEqual(earns);
  });

  test('every achievement can be earned, but not all by one of these', () => {
    expect(new Set(examples.flatMap(({ earns }) => earns))).toEqual(new Set(keys));
    if (keys.length === 0) return;
    for (const { earns } of examples) expect(earns.length).toBeLessThan(keys.length);
  });
}

/** Tests that the vehicle does not get across on this. */
export function testFails(scenario: Scenario, name: string, members: Member[]): void {
  test(`it is not enough to build ${name}`, TIME, async () => {
    expect((await reportOf(scenario, { members, joints: [] })).goal[0]?.type).toBe('notMet');
  });
}

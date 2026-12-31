import { expect, test } from 'vitest';
import type { MaterialId, Member } from '../engine';
import { testInPlace } from '../engine/run-in-place';
import { STRUCTURE_WIDTH } from '../placeholders';
import { challengeOf, type Scenario } from './scenario';

// Helpers for the unit tests of levels that take long to try, which have a file each so that they run
// side by side.

type At = readonly [x: number, y: number];

/** A straight member of the same height all along. */
export function beam(height: number, ends: readonly [At, At], material: MaterialId = 'timber') {
  const stations = ends.map(([x, y]) => ({ position: { x, y }, height }));
  return { material, curve: 'straight', stations } satisfies Member;
}

export const deck = (from: number, to: number, height: number) =>
  beam(height, [
    [from, 0],
    [to, 0],
  ]);

/** Straight down from the deck to this height. */
export const post = (x: number, foot: number, height: number) =>
  beam(height, [
    [x, 0],
    [x, foot],
  ]);

/** From one foot up to several places along the deck. */
export const props = (foot: At, height: number, tops: readonly number[]) =>
  tops.map((x) => beam(height, [foot, [x, 0]]));

/** Each has a name that says what it is, and the achievements that it earns. */
export type Design = readonly [name: string, members: Member[], earns: string[]];

const TIME = { timeout: 240_000 };

async function reportOf(scenario: Scenario, members: Member[]) {
  const challenge = challengeOf(scenario);
  const setting = { site: scenario.site, width: STRUCTURE_WIDTH, challenge };
  return (await testInPlace({ members, joints: [] }, setting)).report;
}

/** Tests that each design passes, and that together they earn all achievements, but none by itself. */
export function testPasses(scenario: Scenario, designs: readonly Design[]): void {
  const keys = Object.keys(scenario.achievements);

  test.each(designs)('it can be passed with %s', TIME, async (_, members, earns) => {
    const { verdict, achievements } = await reportOf(scenario, members);
    expect(verdict).toBe('passed');
    expect(keys.filter((_, i) => achievements[i]?.standing === 'earned')).toEqual(earns);
  });

  test('every achievement can be earned, but not all by one of these', () => {
    expect(new Set(designs.flatMap(([, , earns]) => earns))).toEqual(new Set(keys));
    for (const [, , earns] of designs) expect(earns.length).toBeLessThan(keys.length);
  });
}

/** Tests that the vehicle does not get across on this. */
export function testFails(scenario: Scenario, name: string, members: Member[]): void {
  test(`it is not enough to build ${name}`, TIME, async () => {
    expect((await reportOf(scenario, members)).goal[0]?.type).toBe('notMet');
  });
}

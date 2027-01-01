import { describe, expect, test } from 'vitest';
import type { MaterialId, Member, Structure } from '../engine';
import { costInPlace } from '../engine/run-in-place';
import { heightsOf, STRUCTURE_WIDTH } from '../placeholders';
import { ALWAYS, EVERYTHING } from '../skill';
import { deck, joined, member } from './members';
import { reportOf, testExamples } from './try-designs';
import { TUTORIAL } from './tutorial';

const TIME = { timeout: 120_000 };

/** A lesson by its id, and what it starts with. */
function lessonOf(id: string) {
  const lesson = TUTORIAL.find((each) => each.id === id) ?? TUTORIAL[0];
  const start: Structure = lesson.lesson?.start ?? joined([]);
  return { lesson, start };
}

/** Whether the vehicle crosses, the budget holds and nothing is in the way, in that order. */
async function partsOf(id: string, structure: Structure): Promise<string[]> {
  return (await reportOf(lessonOf(id).lesson, structure)).goal.map(({ type }) => type);
}

const adding = ({ members, joints }: Structure, ...more: Member[]): Structure => ({
  members: [...members, ...more],
  joints,
});

describe.each(TUTORIAL)('$name', testExamples);

test('there are ten, which teach everything between them and never more than a few things at once', () => {
  expect(TUTORIAL).toHaveLength(10);
  const taught = TUTORIAL.flatMap(({ lesson }) => lesson?.offers ?? []);
  expect(new Set([...ALWAYS, ...taught])).toEqual(EVERYTHING);
  const known = new Set<string>([...ALWAYS, 'timber', 'concrete', 'steel', 'cable']);
  for (const { name, lesson } of TUTORIAL) {
    const fresh = (lesson?.offers ?? []).filter((skill) => !known.has(skill));
    expect(fresh.length, name).toBeGreaterThanOrEqual(name === 'Hang it' ? 0 : 1);
    expect(fresh.length, name).toBeLessThanOrEqual(2);
    for (const skill of fresh) known.add(skill);
  }
});

test.each(TUTORIAL)('$name has no achievements, and offers nothing that is not there', (each) => {
  expect(each.achievements).toEqual({});
  const offered = (each.lesson?.offers ?? []).filter((skill) =>
    ['timber', 'concrete', 'steel', 'cable'].includes(skill),
  );
  expect(offered.length).toBe(1);
  expect(each.materials).toEqual(expect.arrayContaining(offered));
});

test.each(TUTORIAL.filter(({ lesson }) => lesson?.start))(
  '$name does not pass as it starts',
  TIME,
  async ({ id }) => {
    expect(await partsOf(id, lessonOf(id).start)).toContain('notMet');
  },
);

test('Plank takes one thicker than it comes', TIME, async () => {
  const { usual } = heightsOf('timber');
  expect(await partsOf('plank', joined([deck(-12, 12, usual)]))).toEqual(['notMet', 'met']);
  expect(await partsOf('plank', joined([deck(-12, 12, 1)]))).toEqual(['met', 'met']);
});

test('Arch takes one that is bent enough, but not one exact bend', TIME, async () => {
  const bent = (rise: number) =>
    joined([member('concrete', 'smooth', [-13, 0, 0.8], [0, rise, 0.8], [13, 0, 0.8])]);
  expect(await partsOf('arch', bent(1))).toEqual(['notMet', 'met']);
  for (const rise of [2, 5]) expect(await partsOf('arch', bent(rise))).toEqual(['met', 'met']);
});

test('Weak link takes a thicker middle, and no other piece', TIME, async () => {
  const { lesson, start } = lessonOf('weak-link');
  const thicker = (...which: number[]): Structure => ({
    ...start,
    members: start.members.map((each, i) => ({
      ...each,
      stations: each.stations.map((at) => ({ ...at, height: which.includes(i) ? 0.5 : at.height })),
    })),
  });
  expect(await partsOf('weak-link', thicker(0, 2))).toEqual(['notMet', 'met']);
  expect(await partsOf('weak-link', thicker(1))).toEqual(['met', 'met']);
  const budget = lesson.task.goal.find((part) => part.type === 'costsAtMost');
  expect(await costInPlace(thicker(0, 1, 2), lesson.site, STRUCTURE_WIDTH)).toBeGreaterThan(
    budget?.cost ?? Number.POSITIVE_INFINITY,
  );
});

test('Hang it takes a cable on both sides, and above the deck', TIME, async () => {
  const { start } = lessonOf('hang-it');
  const { usual } = heightsOf('cable');
  const cable = (from: [number, number], to: [number, number]) =>
    member('cable', 'straight', [...from, usual], [...to, usual]);
  const [left, middle] = [cable([-4, 0], [-4, 4]), cable([0, 0], [0, 5])];
  const below = [-1, 1].map((side) => cable([4 * side, 0], [13 * side, -3]));
  for (const few of [[left], [middle], below]) {
    expect(await partsOf('hang-it', adding(start, ...few))).toEqual(['notMet', 'met']);
  }
});

test('Which road takes the arch for the road, and needs the tie', TIME, async () => {
  const { start } = lessonOf('which-road');
  const over = (road: number): Structure => ({
    ...start,
    members: start.members.map((each, i) => (i === road ? { ...each, road: true } : each)),
  });
  expect((await partsOf('which-road', over(0)))[0]).toBe('notMet');
  const [, arch] = start.members;
  // The arch is now the first, and still slides on both banks.
  const alone = joined(
    arch ? [{ ...arch, road: true }] : [],
    [0, 0, [-12.5, -0.8], 'slide'],
    [0, 1, [12.5, -0.8], 'slide'],
  );
  expect((await partsOf('which-road', alone))[0]).toBe('notMet');
});

test('Slipping takes both ends held, with bolts or glue', TIME, async () => {
  const { start } = lessonOf('slipping');
  const [left, right] = start.joints;
  const glued = start.joints.map((each) => ({
    ...each,
    joint: { type: 'glued', kept: null } as const,
  }));
  if (!left || !right) throw new Error('It starts with two joints');
  expect((await partsOf('slipping', { ...start, joints: [left] }))[0]).toBe('notMet');
  expect(await partsOf('slipping', { ...start, joints: glued })).toEqual(['met', 'met']);
});

test('Stepping stone takes a block that fills the space over the pier', TIME, async () => {
  const { start } = lessonOf('stepping-stone');
  const small: Member = {
    material: 'concrete',
    curve: 'circle',
    stations: [{ position: { x: 0, y: -2 }, height: 3 }],
  };
  expect((await partsOf('stepping-stone', adding(start, small)))[0]).toBe('notMet');
  // A thicker deck is no way around it.
  const deckOf = (height: number) => partsOf('stepping-stone', joined([deck(-13, 13, height)]));
  expect(await deckOf(0.7)).toEqual(['notMet', 'met']);
  expect(await deckOf(0.8)).toEqual(['met', 'notMet']);
});

test('Loose ends needs its hangers, and only their ends are in the way', TIME, async () => {
  const { start } = lessonOf('loose-ends');
  const without = { ...start, members: start.members.slice(0, 2) };
  expect(await partsOf('loose-ends', start)).toEqual(['met', 'met', 'notMet']);
  expect(await partsOf('loose-ends', without)).toEqual(['notMet', 'met', 'met']);
});

test('Thick and thin takes no other thickness that is the same all along', TIME, async () => {
  const even = (height: number, material: MaterialId = 'timber') =>
    partsOf('thick-and-thin', joined([{ ...deck(-11, 11, height), material }]));
  expect(await even(0.2)).toEqual(['notMet', 'met']);
  expect(await even(0.3)).toEqual(['met', 'notMet']);
});

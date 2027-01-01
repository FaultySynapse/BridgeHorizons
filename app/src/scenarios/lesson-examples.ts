import type { Member, Structure } from '../engine';
import type { Example } from './examples';
import { beam, deck, joined, member } from './members';
import { TUTORIAL } from './tutorial';

/** What a lesson starts with, changed by `change`. */
function from(id: string, change: (start: Structure) => Structure): Structure {
  const start = TUTORIAL.find((lesson) => lesson.id === id)?.lesson?.start;
  if (!start) throw new Error(`${id} starts with nothing`);
  return change(start);
}

const adding =
  (...more: Member[]) =>
  (start: Structure): Structure => ({ ...start, members: [...start.members, ...more] });

/** Changes only the member at this index. */
const changing =
  (index: number, change: Partial<Member>) =>
  (start: Structure): Structure => ({
    ...start,
    members: start.members.map((each, i) => (i === index ? { ...each, ...change } : each)),
  });

const at = (height: number, x: number) => ({ position: { x, y: 0 }, height });

const example = (name: string, structure: Structure): readonly Example[] => [
  { name, structure, earns: [] },
];

/** For each lesson, by its id, a bridge that passes it with what it teaches. */
export const LESSON_EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  plank: example('Thick plank', joined([deck(-12, 12, 0.6)])),
  arch: example(
    'Bent up',
    joined([member('concrete', 'smooth', [-13, 0, 0.8], [0, 3, 0.8], [13, 0, 0.8])]),
  ),
  'weak-link': example(
    'Thicker in the middle',
    from('weak-link', changing(1, { stations: [at(0.5, -6), at(0.5, 6)] })),
  ),
  'thick-and-thin': example(
    'Thick at the banks',
    from('thick-and-thin', changing(0, { stations: [at(0.4, -11), at(0.2, 0), at(0.4, 11)] })),
  ),
  'hang-it': example(
    'Two cables from the arch',
    from(
      'hang-it',
      adding(
        ...[-4, 4].map((x) =>
          beam(
            0.2,
            [
              [x, 0],
              [x, 4],
            ],
            'cable',
          ),
        ),
      ),
    ),
  ),
  'which-road': example('Over the arch', from('which-road', changing(1, { road: true }))),
  slipping: example(
    'Bolted to both banks',
    from('slipping', (start) => ({ ...start, joints: [] })),
  ),
  'stepping-stone': example('On a round block', from('stepping-stone', adding(circle(4, [0, -2])))),
  truss: example(
    'Filled with a zigzag',
    from(
      'truss',
      adding(
        ...[-9, -3, 3].flatMap((x) => [
          member('steel', 'straight', [x, -3, 0.1], [x + 3, 0, 0.1]),
          member('steel', 'straight', [x + 3, 0, 0.1], [x + 6, -3, 0.1]),
        ]),
      ),
    ),
  ),
  'loose-ends': example(
    'Cut off below the deck',
    from('loose-ends', (start) => ({
      ...start,
      // The part of each hanger below the deck, which is the second of two that end at it.
      trims: [2, 3].map((hanger) => ({
        member: hanger,
        inside: [],
        beside: [{ member: 0 }],
        nth: 1,
        of: 2,
      })),
    })),
  ),
};

/** A round block of concrete. */
function circle(diameter: number, [x, y]: readonly [number, number]): Member {
  return {
    material: 'concrete',
    curve: 'circle',
    stations: [{ position: { x, y }, height: diameter }],
  };
}

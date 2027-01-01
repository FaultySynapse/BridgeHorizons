import type { MaterialId, Member, Structure } from '../engine';
import { beam, beside, deck, joined, member, post, props } from './members';
import type { Scenario } from './scenario';

/** A bridge that passes a scenario. */
export interface Example {
  /** Says what kind of bridge it is. */
  readonly name: string;
  readonly structure: Structure;
  /** The keys of the achievements that it earns, in the order of the scenario. */
  readonly earns: readonly string[];
}

/**
 * For each scenario, by its id, bridges that pass it and between them earn every achievement. The
 * tests try them all. The cheapest are from the optimizer, see docs/tech/optimizer.md.
 */
const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  plank: [{ name: 'Thick plank', structure: joined([deck(-12, 12, 0.6)]), earns: [] }],
  'prop-it-up': [
    {
      name: 'Arch under the deck',
      structure: joined([
        deck(-13, 13, 0.3),
        member('timber', 'smooth', [-13, -3, 0.5], [0, 0, 0.5], [13, -3, 0.5]),
      ]),
      earns: [],
    },
    {
      name: 'Props from both banks',
      structure: joined([
        deck(-13, 13, 0.3),
        ...[-1, 1].map((side) =>
          beam(0.5, [
            [13 * side, -3],
            [4 * side, 0],
          ]),
        ),
      ]),
      earns: [],
    },
  ],
  'first-crossing': [
    {
      name: 'Timber, thick at the banks',
      structure: joined([member('timber', 'straight', [-11, 0, 0.4], [0, 0, 0.2], [11, 0, 0.4])]),
      earns: ['sturdy', 'timber'],
    },
    {
      name: 'Thin concrete arch',
      structure: joined(
        [member('concrete', 'smooth', [-11, 0, 0.3], [-2, 2, 0.3], [11, 0, 0.3])],
        [0, 0, [-10.5, -1.6], 'merged'],
        [0, 1, [10.8, 0], 'merged'],
      ),
      earns: ['thrifty', 'sturdy', 'boltless', 'shoestring'],
    },
  ],
  'heavy-load': [
    {
      name: 'Concrete arch',
      structure: joined(
        [beside('right', member('concrete', 'smooth', [-16, -2, 1.1], [0, 4, 1.1], [16, -2, 1.1]))],
        [0, 0, [-15.2, -2.5], 'glued'],
        [0, 1, [15.5, -1.7], 'bolted'],
      ),
      earns: ['thrifty', 'sturdy', 'concrete', 'shoestring'],
    },
    {
      name: 'Timber arch',
      structure: joined([member('timber', 'smooth', [-16, -2, 0.7], [0, 1, 0.7], [16, -2, 0.7])]),
      earns: ['thrifty', 'timber'],
    },
  ],
  'which-road': [
    {
      name: 'Over the arch',
      structure: joined([
        deck(-13, 13, 0.2),
        {
          ...member('timber', 'smooth', [-13, -1, 0.5], [0, 2, 0.5], [13, -1, 0.5]),
          road: true,
        },
      ]),
      earns: [],
    },
  ],
  'hang-it': [
    {
      name: 'Two cables from the arch',
      structure: joined([
        { ...deck(-13, 13, 0.3), road: true },
        member('concrete', 'smooth', [-13, -1, 1.2], [0, 5, 1.2], [13, -1, 1.2]),
        ...[-1, 1].map((side) =>
          beam(
            0.1,
            [
              [4 * side, 0],
              [4 * side, 4.4],
            ],
            'cable',
          ),
        ),
      ]),
      earns: [],
    },
  ],
  'middle-pier': [
    {
      name: 'Two thin concrete arches',
      structure: joined(overPier('concrete', [1, 1.1, 1], 1)),
      earns: ['thrifty', 'boltless', 'shoestring'],
    },
    {
      name: 'Two thick concrete arches',
      structure: joined(overPier('concrete', [1.4, 1.4, 1.6])),
      earns: ['sturdy', 'boltless'],
    },
    {
      name: 'Two timber arches',
      structure: joined(overPier('timber', [0.9, 0.7, 0.9], 1)),
      earns: ['timber'],
    },
  ],
  'step-up': [
    {
      name: 'Thin glued arch',
      structure: joined(
        [member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, 1, 0.4])],
        [0, 0, [-12.5, -0.8], 'glued'],
        [0, 1, [12.5, 1.1], 'glued'],
      ),
      earns: ['thrifty', 'shoestring'],
    },
    {
      name: 'Thick glued arch',
      structure: joined(
        [member('timber', 'smooth', [-13, 0, 0.5], [0, 2, 0.5], [13, 2, 0.5])],
        [0, 0, [-12.7, 0.1], 'glued'],
        [0, 1, [12.7, 2], 'glued'],
      ),
      earns: ['sturdy'],
    },
  ],
  'soft-banks': [
    {
      name: 'Thin timber, bent into the ground',
      structure: joined([member('timber', 'smooth', [-11, -1, 0.2], [0, 1, 0.2], [11, -1, 0.2])]),
      earns: ['thrifty', 'sturdy', 'timber', 'shoestring'],
    },
    {
      name: 'Bent steel',
      structure: joined(
        [beside('right', member('steel', 'straight', [-11, -1, 0.1], [0, 2, 0.1], [11, -1, 0.1]))],
        [0, 0, [-10.5, -0.9], 'glued'],
      ),
      earns: ['steel'],
    },
  ],
  'rolling-valley': [
    {
      name: 'Props from the knoll',
      structure: joined(onKnoll(0.35, 0.2)),
      earns: ['thrifty', 'sturdy', 'timber'],
    },
    {
      name: 'A deck as thin as can be',
      structure: joined(onKnoll(0.3, 0.25)),
      earns: ['thrifty', 'timber', 'shoestring'],
    },
  ],
  'mud-flats': [
    {
      name: 'Piles down to the rock',
      structure: joined([
        deck(-38, 38, 0.45),
        ...[-24, -12, 0, 12, 24].map((x) => post(x, x === 0 || x === 12 ? -14 : -11, 0.3)),
      ]),
      earns: ['thrifty', 'sturdy', 'timber'],
    },
    {
      name: 'A thin deck on piles',
      structure: joined([
        deck(-37.5, 37, 0.35),
        post(-25, -11, 0.3),
        post(-12.5, -12, 0.3),
        post(0, -14, 0.3),
        post(12.5, -14, 0.3),
        post(25, -11, 0.3),
      ]),
      earns: ['thrifty', 'timber', 'shoestring'],
    },
    {
      name: 'Wide slabs on the mud',
      structure: joined([
        deck(-38, 38, 0.45),
        ...[-24, -12, 0, 12].flatMap((x) => [
          post(x, -5.8, 0.4),
          beam(
            0.9,
            [
              [x - 2.5, -6],
              [x + 2.5, -6],
            ],
            'concrete',
          ),
        ]),
        post(24, -11, 0.3),
      ]),
      earns: ['thrifty', 'sturdy'],
    },
  ],
  'rocky-gorge': [
    {
      name: 'Timber trestles',
      structure: joined([
        deck(-48, 47, 0.4),
        ...props([-32, -19], 0.35, [-37, -26]),
        ...props([-14, -34.5], 0.45, [-17, -6]),
        ...props([14, -34.5], 0.45, [4, 15]),
        ...props([32, -18], 0.35, [25, 36]),
      ]),
      earns: ['sturdy', 'timber'],
    },
    {
      name: 'One concrete arch',
      structure: joined([
        member('concrete', 'smooth', [-46.5, -2, 1.7], [0, 4, 1.2], [45.5, -2, 1.7]),
      ]),
      earns: ['thrifty', 'concrete', 'shoestring'],
    },
  ],
  'shipping-lanes': [
    {
      name: 'Thin legs with braces',
      structure: joined([
        ...onLegs(46, 0.6, 0.2, 0.2),
        beam(0.2, [
          [-4, -26],
          [4, -18],
        ]),
        beam(0.2, [
          [4, -18],
          [-4, -10],
        ]),
      ]),
      earns: ['thrifty', 'timber', 'shoestring'],
    },
    {
      name: 'Thick legs without',
      structure: joined(onLegs(47, 0.7, 0.4, 0.3)),
      earns: ['sturdy', 'timber'],
    },
  ],
  'deep-strait': [
    {
      name: 'Tall frame above the deck',
      structure: joined([deck(-48, 48, 0.5), ...onLedges(0.4), ...frameAbove(10, 0.5, 0.2)]),
      earns: ['thrifty', 'timber', 'shoestring'],
    },
    {
      name: 'Low, thick frame above the deck',
      structure: joined([deck(-48, 48, 0.6), ...onLedges(0.5), ...frameAbove(8, 0.7, 0.3)]),
      earns: ['sturdy', 'timber'],
    },
    {
      name: 'Arch above the deck, with cables',
      structure: joined([
        deck(-48, 48, 0.5),
        ...onLedges(0.5),
        member('timber', 'smooth', [-28, 0, 0.8], [0, 11, 0.7], [28, 0, 0.8]),
        ...[
          [-20, 5],
          [-12, 9],
          [-4, 11],
          [4, 11],
          [12, 9],
          [20, 5],
        ].map(([x = 0, y = 0]) =>
          beam(
            0.1,
            [
              [x, y],
              [x, 0],
            ],
            'cable',
          ),
        ),
      ]),
      earns: [],
    },
  ],
};

export function examplesOf({ id }: Scenario): readonly Example[] {
  return EXAMPLES[id] ?? [];
}

/** An arch from each bank to the middle pier, this thick at the bank, in the middle and on the pier. */
function overPier(
  material: MaterialId,
  [bank, middle, pier]: [number, number, number],
  crown = 2,
): Member[] {
  return [
    member(material, 'smooth', [-31, -2, bank], [-16, crown, middle], [-1, -3, pier]),
    member(material, 'smooth', [1, -3, pier], [16, crown, middle], [31, -2, bank]),
  ];
}

/** A deck of this thickness over the rolling valley, on props from its knoll. */
function onKnoll(thickness: number, prop: number) {
  return [
    deck(-32, 32, thickness),
    ...props([-3, -5.5], prop, [-15, -7, 3, 11]),
    post(-23, -8, 0.2),
    post(20, -12, 0.25),
  ];
}

/** A deck on two legs between the shipping lanes, and on a prop from each shore. */
function onLegs(end: number, thickness: number, leg: number, prop: number) {
  return [
    deck(-end, end, thickness),
    ...[-1, 1].flatMap((side) => [
      post(4 * side, -39, leg),
      beam(prop, [
        [33 * side, -12],
        [30.5 * side, 0],
      ]),
    ]),
  ];
}

/** A post on the ledge at each side of the strait. */
function onLedges(height: number) {
  return [-28, 28].map((x) => post(x, -14, height));
}

/** Three members that carry the middle of a deck from above, as high as this over it. */
function frameAbove(high: number, height: number, hanger: number) {
  return [
    beam(height, [
      [-28, 0],
      [-14, high],
    ]),
    beam(height, [
      [-14, high],
      [14, high],
    ]),
    beam(height, [
      [14, high],
      [28, 0],
    ]),
    ...[-14, 14].flatMap((x) =>
      [0, x].map((to) =>
        beam(hanger, [
          [x, high],
          [to, 0],
        ]),
      ),
    ),
  ];
}

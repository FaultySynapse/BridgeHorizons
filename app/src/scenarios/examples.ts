import type { Structure } from '../engine';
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
  plank: [{ name: 'Timber plank', structure: joined([deck(-4, 4, 0.3)]), earns: [] }],
  'stiffer-plank': [
    { name: 'The plank, twice as thick', structure: joined([deck(-9, 9, 0.6)]), earns: [] },
  ],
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
      name: 'Thin concrete arch',
      structure: joined(
        [beside('left', member('concrete', 'smooth', [-10, -1, 0.2], [0, 2, 0.2], [10, -1, 0.2]))],
        [0, 0, [-10.5, -0.7], 'merged'],
        [0, 1, [10.9, 0], 'merged'],
      ),
      earns: ['thrifty', 'sturdy', 'boltless', 'shoestring'],
    },
    { name: 'Timber beam', structure: joined([deck(-11, 11, 0.3)]), earns: ['sturdy', 'timber'] },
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
  'middle-pier': [
    {
      name: 'Two thin concrete arches',
      structure: joined(
        [
          beside('right', member('concrete', 'smooth', [-26, 0, 0.9], [-11, 1, 1.1], [0, -3, 1.5])),
          member('concrete', 'smooth', [0, -4, 0.9], [11, 1, 1.1], [26, 0, 1]),
        ],
        [1, 1, [0.5, -3.6], 'slide'],
      ),
      earns: ['thrifty', 'boltless', 'shoestring'],
    },
    {
      name: 'Two thick concrete arches',
      structure: joined(
        [
          member('concrete', 'smooth', [-26, -2, 1.3], [-12, 1, 1.6], [0, -3, 2]),
          member('concrete', 'smooth', [0, -3, 1.4], [12, 1, 1.6], [26, -2, 1.4]),
        ],
        [0, 1, [-0.6, -3.4], 'glued'],
        [1, 1, [0.5, -3.3], 'glued'],
      ),
      earns: ['sturdy', 'boltless'],
    },
    {
      name: 'One timber arch',
      structure: joined([member('timber', 'smooth', [-26, -2, 0.9], [-2, 5, 0.7], [26, -2, 0.8])]),
      earns: ['thrifty', 'timber'],
    },
  ],
  'long-gap': [
    {
      name: 'Thin concrete arch',
      structure: joined(
        [member('concrete', 'smooth', [-26, -2, 1.8], [0, 3, 1.1], [26, -2, 1.9])],
        [0, 0, [-25.5, -1.7], 'slide'],
        [0, 1, [25.5, -1.7], 'slide'],
      ),
      earns: ['thrifty', 'concrete', 'shoestring'],
    },
    {
      name: 'Thick concrete arch',
      structure: joined(
        [member('concrete', 'smooth', [-26, -3, 1.5], [1, 5, 1.8], [26, -3, 1.4])],
        [0, 0, [-25.6, -2.4], 'merged'],
        [0, 1, [25.6, -2.4], 'merged'],
      ),
      earns: ['thrifty', 'sturdy', 'concrete'],
    },
    {
      name: 'Timber arch',
      structure: joined([member('timber', 'smooth', [-26, -2, 1.1], [0, 3, 0.7], [26, -2, 1.1])]),
      earns: ['thrifty', 'timber'],
    },
  ],
  'step-up': [
    {
      name: 'Concrete arch',
      structure: joined(
        [member('concrete', 'smooth', [-13, -1, 0.7], [-1, 5, 0.7], [13, 2, 0.8])],
        [0, 0, [-12.5, -1.6], 'merged'],
      ),
      earns: ['thrifty', 'sturdy', 'boltless', 'shoestring'],
    },
    {
      // Bolts are dear here.
      name: 'Glued timber arch',
      structure: joined(
        [member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, 1, 0.4])],
        [0, 0, [-12.5, -0.8], 'glued'],
        [0, 1, [12.5, 1.1], 'glued'],
      ),
      earns: ['thrifty', 'timber', 'boltless', 'shoestring'],
    },
  ],
  'soft-banks': [
    {
      name: 'Thin timber, bent over the gap',
      structure: joined(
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
      earns: ['thrifty', 'sturdy', 'timber', 'shoestring'],
    },
    { name: 'Timber beam', structure: joined([deck(-12, 12, 0.3)]), earns: ['timber'] },
    {
      name: 'Bent steel',
      structure: joined([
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
      ]),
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
        deck(-48, 48, 0.6),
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

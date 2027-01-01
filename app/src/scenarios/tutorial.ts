import type { GoalPart, Member, Site } from '../engine';
import { deck, joined, member, post } from './members';
import { block, keepClear, type Lesson, type Scenario } from './scenario';
import { TRUCK, VAN } from './vehicles';

type Parts = Pick<Scenario, 'id' | 'name' | 'materials'> & {
  /** What it teaches. */
  lesson: Lesson;
  budget: number;
  backdrop?: Scenario['backdrop'];
  /** Half the width of the gap between the banks, which are 4 m wide. */
  half?: number;
  /** What stands in the gap. */
  between?: Site['anchors'];
  isLight?: boolean;
  /** Where nothing may be built. */
  clear?: GoalPart[];
};

/** A lesson in which a truck, or something lighter, goes over a gap between two banks. */
function lesson({
  budget,
  backdrop = 'forestRiver',
  half = 12,
  between = [],
  isLight = false,
  clear = [],
  ...rest
}: Parts): Scenario {
  const end = half + 4;
  return {
    ...rest,
    site: { anchors: [block(-end, -half), block(half, end), ...between] },
    backdrop,
    task: {
      vehicle: isLight ? VAN : TRUCK,
      route: { from: { x: -end, y: 0 }, to: { x: end, y: 0 } },
      goal: [
        { type: 'vehiclesCross', within: 60 },
        { type: 'costsAtMost', cost: budget },
        ...clear,
      ],
    },
    vehicleLook: isLight ? 'car' : 'truck',
    achievements: {},
  };
}

/** A member that starts out as the road, so that the game does not pick another. */
const road = (each: Member) => ({ ...each, road: true });

/** Goes from bank to bank above the deck. */
const ARCH_ABOVE = member('concrete', 'smooth', [-13, -1, 1.2], [0, 5, 1.2], [13, -1, 1.2]);

/** Draw a member from bank to bank. As thick as it comes it breaks, and thicker it holds. */
const PLANK = lesson({
  id: 'plank',
  name: 'Plank',
  half: 11,
  materials: ['timber'],
  budget: 6000,
  lesson: { offers: ['build', 'height', 'timber'] },
});

/** A level beam of concrete breaks, and bent up into an arch it holds. */
const ARCH = lesson({
  id: 'arch',
  name: 'Arch',
  backdrop: 'canyon',
  materials: ['concrete'],
  budget: 4000,
  lesson: {
    offers: ['bend', 'concrete'],
    start: joined([member('concrete', 'smooth', [-13, 0, 0.8], [13, 0, 0.8])]),
    selected: 0,
  },
});

/**
 * Three pieces of deck look the same, but the longest breaks. Stress shows which one it is, and the budget
 * is too small to make all of them thicker.
 */
const WEAK_LINK = lesson({
  id: 'weak-link',
  name: 'Weak link',
  between: [block(-7, -5, -6), block(5, 7, -6)],
  backdrop: 'cityRiver',
  materials: ['timber'],
  budget: 3300,
  lesson: {
    offers: ['load', 'layers', 'height', 'timber'],
    start: joined([
      deck(-13, -6, 0.3),
      deck(-6, 6, 0.3),
      deck(6, 13, 0.3),
      post(-6, -7, 0.3),
      post(6, -7, 0.3),
    ]),
  },
});

/** The beam holds, but is over the budget. It only has to be this thick at the banks. */
const THICK_AND_THIN = lesson({
  id: 'thick-and-thin',
  name: 'Thick and thin',
  half: 10,
  isLight: true,
  materials: ['timber'],
  budget: 1300,
  lesson: {
    offers: ['profile', 'side', 'timber'],
    start: joined([deck(-11, 11, 0.3)]),
    selected: 0,
  },
});

/**
 * The deck breaks, and there is only cable, which cannot push from below. Hung from the arch above it, the
 * deck holds. One cable is not enough. The arch is so thick that a cable on the grid does not end just
 * short of it.
 */
const HANG_IT = lesson({
  id: 'hang-it',
  name: 'Hang it',
  backdrop: 'shippingChannel',
  materials: ['cable', 'timber', 'concrete'],
  budget: 8000,
  lesson: {
    offers: ['build', 'cable'],
    start: joined([road(deck(-13, 13, 0.3)), ARCH_ABOVE]),
  },
});

/**
 * The game takes the thin tie for the road, which breaks. The arch above it holds once the player makes it
 * the road. It rests loosely on the banks, so it needs the tie to hold its ends together.
 */
const WHICH_ROAD = lesson({
  id: 'which-road',
  name: 'Which road',
  materials: ['timber'],
  budget: 6000,
  lesson: {
    offers: ['road', 'timber'],
    start: joined(
      [deck(-13, 13, 0.2), member('timber', 'smooth', [-13, -1, 0.5], [0, 2, 0.5], [13, -1, 0.5])],
      [1, 0, [-12.5, -0.8], 'slide'],
      [1, 1, [12.5, -0.8], 'slide'],
    ),
    selected: 0,
  },
});

/** The arch slides off the banks. It holds once both of its ends are joined to them. */
const SLIPPING = lesson({
  id: 'slipping',
  name: 'Slipping',
  backdrop: 'canyon',
  materials: ['timber'],
  budget: 4000,
  lesson: {
    offers: ['joint', 'timber'],
    start: joined(
      [member('timber', 'smooth', [-13, -1, 0.4], [0, 2, 0.4], [13, -1, 0.4])],
      [0, 0, [-12.5, -0.8], 'slide'],
      [0, 1, [12.5, -0.8], 'slide'],
    ),
  },
});

/** The deck breaks, and a round block between it and the pier below holds it up. */
const STEPPING_STONE = lesson({
  id: 'stepping-stone',
  name: 'Stepping stone',
  between: [block(-3, 3, -3.5)],
  materials: ['concrete', 'timber'],
  // Just too little for a deck so thick that it needs no block.
  budget: 4200,
  lesson: {
    offers: ['shape', 'height', 'concrete'],
    start: joined([deck(-13, 13, 0.4)]),
  },
});

/** Two thin members break. With a pattern in the space between them they are a truss, which holds. */
const TRUSS = lesson({
  id: 'truss',
  name: 'Truss',
  backdrop: 'cityRoad',
  half: 10,
  materials: ['steel'],
  budget: 12_000,
  lesson: {
    offers: ['pattern', 'steel'],
    start: joined([
      road(member('steel', 'straight', [-11, 0, 0.1], [11, 0, 0.1])),
      member('steel', 'straight', [-11, -3, 0.1], [11, -3, 0.1]),
    ]),
  },
});

/** The bridge holds, but its hangers go on below the deck, where ships pass. */
const LOOSE_ENDS = lesson({
  id: 'loose-ends',
  name: 'Loose ends',
  backdrop: 'shippingChannel',
  materials: ['timber', 'concrete'],
  budget: 8000,
  clear: [keepClear('ships', { left: -9, right: 9, bottom: -12, top: -2 })],
  lesson: {
    offers: ['trim', 'timber'],
    start: joined([
      road(deck(-13, 13, 0.3)),
      ARCH_ABOVE,
      ...[-4, 4].map((x) => member('timber', 'straight', [x, 4.4, 0.2], [x, -4, 0.2])),
    ]),
  },
});

/**
 * Lessons that teach every tool between them, one or two in each, in the order to play them. All of them
 * are open from the start, and none has to be played.
 *
 * PLACEHOLDER: their number, order and numbers are only for trying it out (#132, #265).
 */
export const TUTORIAL: readonly [Scenario, ...Scenario[]] = [
  PLANK,
  ARCH,
  WEAK_LINK,
  THICK_AND_THIN,
  HANG_IT,
  WHICH_ROAD,
  SLIPPING,
  STEPPING_STONE,
  TRUSS,
  LOOSE_ENDS,
];

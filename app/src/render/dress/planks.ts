import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Place } from '../layout';
import { boxFrom, boxOf, grown, shared, without } from './areas';
import type { Meeting, Role } from './meetings';
import { type Box, grouped, type Piece } from './pieces';
import {
  add,
  areaOf,
  axisOf,
  centreOf,
  cross,
  disc,
  dot,
  isIn,
  left,
  length,
  minus,
  pointsOf,
} from './plane';
import type { Workpiece } from './workpiece';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
/** Wood at most this high and this long is sawn from one tree, and comes as a pair of planks. */
const SMALL = { height: 0.75, length: 8 };
/** Around what is let into something else. */
const ROOM = 0.004;
/** Planks reach at most this far past where they end in the design, as a share of their height. */
const REACH = 1;
/** The same for a large beam, in metres. */
const LARGE_REACH = 0.6;
/** What is this close to a joint is part of it, which has to be more than both of these. */
const AROUND_JOINT = 1.2;
/** Between the end of a plank and the edge of a larger beam that it ends in. */
const EDGE = 0.05;
/** Pegs: their radius as a share of the height of the wood, and at most, and how far they stick out. */
const PEG = { share: 0.13, most: 0.055, out: 0.016 };
/** Closer than this, two crossings share a peg. */
const NEAR = 0.45;

/** Which quarters of the depth its planks fill, counted from the front. */
type Pair = readonly [number, number];
const OFFSETS: readonly Pair[] = [
  [0, 2],
  [1, 3],
];
/** On both sides of steel, or of a cable. */
const AROUND: Pair = [0, 3];

const isSmall = ({ material, axis }: MemberShape) =>
  material === 'timber' &&
  axis.length === 2 &&
  Math.max(...axis.map(({ height }) => height)) <= SMALL.height &&
  axisOf(axis).length <= SMALL.length;

/** Whether two meet by crossing each other, which only wood does with planks. */
const isCrossing = ({ craft }: Pick<Meeting, 'craft'>) =>
  craft === 'glued up' || craft === 'strapped';

/**
 * Makes pairs of planks of all small wood. Those that meet are offset by a quarter of the depth, so
 * that they pass each other. Where that is not possible, as in a triangle, each is notched to half of
 * its thickness. Larger wood has a chunk cut out for them. Returns the pegs that hold them together.
 * Comes after all that cuts a member short, and stays clear of `plates`.
 */
export function plank(
  workpieces: readonly Workpiece[],
  meetings: readonly Meeting[],
  roads: ReadonlySet<number>,
  plates: readonly Piece[],
): Piece[] {
  const small = workpieces.flatMap(({ shape }, i) => (isSmall(shape) && !roads.has(i) ? [i] : []));
  const crossings = meetings
    .filter((meeting) => isPlanked(meeting, workpieces, roads))
    .map(({ host, guest, joint }) => ({ members: [host.member, guest.member], at: joint.region }));
  const links: Link[] = [...crossings, ...endToEnd(small, workpieces, meetings)];
  for (const [i, pair] of pairsFor(small, workpieces, meetings, links)) {
    const own = workpieces[i];
    if (own) own.planks = pair.map((quarter) => quarterOf(own.place, quarter));
  }
  workpieces.forEach((own, i) => {
    if (roads.has(i) || !links.some(({ members }) => members.includes(i))) return;
    own.overhangs.push(...overhangsOf(i, meetings, links, workpieces));
  });
  const places: Crossing[] = [];
  for (const { members, at } of links) {
    const [a, b] = members.map((i) => workpieces[i]);
    if (!a || !b) continue;
    const areas = shared(near(a, at), near(b, at));
    if (areas.length === 0) continue;
    interlock(a, b, grown(areas, ROOM));
    places.push({ members, areas });
  }
  return pegsAt(places, workpieces, plates);
}

/** Whether small wood is part of it, so that `plank` makes the joint. */
export const isPlanked = (
  meeting: Meeting,
  workpieces: readonly Workpiece[],
  roads: ReadonlySet<number>,
) =>
  isCrossing(meeting) &&
  [meeting.host, meeting.guest].some(({ member }) => {
    const shape = workpieces[member]?.shape;
    return shape !== undefined && isSmall(shape) && !roads.has(member);
  });

/** Two that cross, and around where. */
interface Link {
  readonly members: readonly number[];
  readonly at: MemberArea;
}

/** What a member does in a meeting, and what it meets. */
const partOf = (member: number, { host, guest }: Meeting) =>
  host.member === member
    ? { role: host, other: guest }
    : guest.member === member
      ? { role: guest, other: host }
      : null;

/**
 * Planks that end at the same place, but only touch, as in a chord of several members. There is no
 * joint between them, but they would run into each other once they go across what else is there.
 */
function endToEnd(
  small: readonly number[],
  workpieces: readonly Workpiece[],
  meetings: readonly Meeting[],
): Link[] {
  const met = new Set(meetings.map(({ host, guest }) => keyOf(host.member, guest.member)));
  const ends = small.flatMap((member) =>
    (workpieces[member]?.shape.axis ?? []).map(({ position, height }) => ({
      member,
      position,
      height,
    })),
  );
  return ends.flatMap((one, i) =>
    ends.slice(i + 1).flatMap((other) => {
      const isNear =
        length(minus(one.position, other.position)) < 0.3 * Math.min(one.height, other.height);
      if (!isNear || one.member === other.member) return [];
      if (met.has(keyOf(one.member, other.member))) return [];
      const { x, y } = one.position;
      return [{ members: [one.member, other.member], at: boxFrom(x, y, x, y) }];
    }),
  );
}

const keyOf = (a: number, b: number) => `${Math.min(a, b)} ${Math.max(a, b)}`;

const quarterOf = ({ back, front }: Place, i: number): Place => {
  const size = (front - back) / 4;
  return { back: front - (i + 1) * size, front: front - i * size };
};

/**
 * Chooses which quarters each takes, so that as few as possible of those that cross have the same,
 * and those that only touch have.
 */
function pairsFor(
  small: readonly number[],
  workpieces: readonly Workpiece[],
  meetings: readonly Meeting[],
  links: readonly Link[],
): Map<number, Pair> {
  const pairs = new Map<number, Pair>();
  const next = new Map(small.map((i) => [i, { across: [] as number[], beside: [] as number[] }]));
  const both = ([a, b]: readonly number[], put: (one: number, other: number) => void) => {
    if (a === undefined || b === undefined) return;
    put(a, b);
    put(b, a);
  };
  for (const { members } of links) {
    both(members, (one, other) => next.has(other) && next.get(one)?.across.push(other));
  }
  for (const { craft, host, guest } of meetings) {
    both([host.member, guest.member], (one, other) => {
      const material = workpieces[other]?.shape.material;
      const isAround = craft !== 'passing' && (material === 'steel' || material === 'cable');
      if (isAround && next.has(one)) pairs.set(one, AROUND);
      if (craft === 'fitted' && next.has(other)) next.get(one)?.beside.push(other);
    });
  }
  const free = small.filter((i) => !pairs.has(i));
  /** How many planks of its neighbours are where they should not be. */
  const clashes = (i: number, pair: Pair) => {
    const { across = [], beside = [] } = next.get(i) ?? {};
    const same = (other: number) =>
      (pairs.get(other) ?? []).filter((quarter) => pair.includes(quarter)).length;
    return (
      across.reduce((sum, other) => sum + same(other), 0) +
      beside.reduce((sum, other) => sum + (pairs.has(other) ? 2 - same(other) : 0), 0)
    );
  };
  const better = (i: number) => {
    const [one, other] = OFFSETS as [Pair, Pair];
    return clashes(i, one) > clashes(i, other) ? other : one;
  };
  for (const first of free) {
    const queue = [first];
    for (const i of queue) {
      if (pairs.has(i)) continue;
      pairs.set(i, better(i));
      const { across = [], beside = [] } = next.get(i) ?? {};
      queue.push(...across, ...beside);
    }
  }
  // Each change takes away a clash, so this comes to an end.
  for (let isDone = false; !isDone; ) {
    isDone = true;
    for (const i of free) {
      const [own, best] = [pairs.get(i), better(i)];
      if (!own || clashes(i, best) >= clashes(i, own)) continue;
      pairs.set(i, best);
      isDone = false;
    }
  }
  return pairs;
}

/** What it takes for a member to cross all others completely where it ends. */
function overhangsOf(
  member: number,
  meetings: readonly Meeting[],
  links: readonly Link[],
  workpieces: readonly Workpiece[],
): Workpiece['overhangs'] {
  const own = workpieces[member];
  if (!own) return [];
  const parts = meetings.flatMap((meeting) => {
    const part = partOf(member, meeting);
    return part ? [{ ...part, craft: meeting.craft }] : [];
  });
  // A member that is trimmed has several stretches, with two ends each.
  const stretches = grouped(
    parts.filter(({ role }) => role.ends !== 0),
    ({ role }) => role.axis,
  );
  return [...stretches].flatMap(([axis, all]) =>
    ([1, -1] as const).flatMap((end) => {
      const here = all.filter(({ role }) => role.ends === end);
      // Glue and what slides cut it short.
      if (here.some(({ craft }) => craft === 'fitted')) return [];
      const { at, way, height } = axis.at(end === 1 ? axis.length : 0);
      const out = { x: end * way.x, y: end * way.y };
      const across = here.filter(
        ({ craft, other }) => isCrossing({ craft }) && workpieces[other.member]?.planks,
      );
      // A large beam only goes on to where the middle of it is under them.
      const wide = own.planks ? height : 0;
      const most = own.planks ? REACH * height : LARGE_REACH;
      const reach = Math.min(
        most,
        Math.max(0, ...across.map(({ other }) => reachOver(other, at, out, wide, most))),
      );
      if (reach <= 0) return [];
      const side = (along: number, over: number) =>
        add(add(at, out, along), left(out), (over * height) / 2);
      const whole = areaOf([side(0, -1), side(reach, -1), side(reach, 1), side(0, 1)]);
      // It stays inside of larger wood that it ends in, and out of all that it does not cross.
      const larger = here.flatMap(({ craft, other }) => {
        const beam = workpieces[other.member];
        const isIn = own.planks && beam && !beam.planks && isCrossing({ craft });
        return isIn ? grown(beam.areas, -EDGE) : [];
      });
      const linked = new Set(
        links.flatMap(({ members, at: around }) =>
          members.includes(member) && isWithin(at, around, AROUND_JOINT - reach) ? members : [],
        ),
      );
      const bounds = boxOf(whole);
      const others = workpieces.flatMap(({ shape, areas, overhangs }, i) => {
        if (linked.has(i) && shape.material === 'timber') return [];
        const near = [...areas, ...overhangs.map(({ area }) => area)].filter((area) =>
          isTouching(boxOf(area), bounds),
        );
        return grown(near, ROOM);
      });
      const areas = without(larger.length > 0 ? shared([whole], larger) : [whole], [
        ...others,
        ...own.areas,
      ]).filter((area) =>
        // Not what is left on the far side of something.
        [-0.9, -0.5, 0, 0.5, 0.9].some((over) => isIn(side(0.003, over), area)),
      );
      if (areas.length === 0) return [];
      const heldAt = add(at, out, -Math.min(0.05, axis.length / 2));
      // No slope where it goes on from the member.
      own.smooth.push(areaOf([side(-0.03, -1), side(0.001, -1), side(0.001, 1), side(-0.03, 1)]));
      return areas.map((area) => ({ area, heldAt }));
    }),
  );
}

const isTouching = (a: Box, b: Box) =>
  a[0] < b[2] + ROOM && b[0] < a[2] + ROOM && a[1] < b[3] + ROOM && b[1] < a[3] + ROOM;

/** Whether a place is at most this far from an area, in either direction. */
function isWithin({ x, y }: Point, area: MemberArea, by: number): boolean {
  const [left, low, right, high] = boxOf(area);
  return x > left - by && x < right + by && y > low - by && y < high + by;
}

/** How far past a place it has to go, for this much of it to be all the way across another. */
function reachOver({ on }: Role, at: Point, out: Point, wide: number, most: number): number {
  const sine = cross(out, on.way);
  // Along each other, they lie side by side for a while.
  if (Math.abs(sine) < 0.1) return most;
  // To where the middles of both cross.
  const apart = minus(on.at, at);
  const past = dot(add(apart, on.way, -cross(out, apart) / sine), out);
  return past + (on.height + Math.abs(dot(out, on.way)) * wide) / 2 / Math.abs(sine);
}

/** What there is of a member around a place. */
function near({ areas, overhangs }: Workpiece, at: MemberArea): MemberArea[] {
  const [left, low, right, high] = boxOf(at);
  const box = boxFrom(
    left - AROUND_JOINT,
    low - AROUND_JOINT,
    right + AROUND_JOINT,
    high + AROUND_JOINT,
  );
  return shared([...areas, ...overhangs.map(({ area }) => area)], [box]);
}

/** Cuts two that cross where they would be in each other's way. */
function interlock(a: Workpiece, b: Workpiece, areas: readonly MemberArea[]): void {
  for (const one of a.planks ?? [a.place]) {
    for (const other of b.planks ?? [b.place]) {
      const back = Math.max(one.back, other.back);
      const front = Math.min(one.front, other.front);
      if (front - back < 1e-4) continue;
      if (a.planks && b.planks) {
        const middle = (back + front) / 2;
        a.holes.push({ areas, back: middle, front });
        b.holes.push({ areas, back, front: middle });
      } else (a.planks ? b : a).holes.push({ areas, back: back - ROOM, front: front + ROOM });
    }
  }
}

interface Crossing {
  readonly members: readonly number[];
  readonly areas: readonly MemberArea[];
}

/** A peg through all that cross in one place. */
function pegsAt(
  crossings: readonly Crossing[],
  workpieces: readonly Workpiece[],
  plates: readonly Piece[],
): Piece[] {
  const groups: { at: Point; all: Crossing[] }[] = [];
  for (const crossing of crossings) {
    const at = centreOf(pointsOf(crossing.areas[0]?.outline ?? []));
    const group = groups.find((other) => length(minus(other.at, at)) < NEAR);
    if (group) group.all.push(crossing);
    else groups.push({ at, all: [crossing] });
  }
  const solids = [
    ...workpieces.flatMap(({ shape }) => (shape.material === 'timber' ? [] : shape.areas)),
    ...plates.map(({ area }) => area),
  ];
  return groups.flatMap(({ all }) => {
    // Where as many as possible are.
    const [area] = all.slice(1).reduce((areas, crossing) => {
      const both = shared(areas, crossing.areas);
      return both.length > 0 ? both : areas;
    }, all[0]?.areas ?? []);
    if (!area) return [];
    const at = centreOf(pointsOf(area.outline));
    const through = [...new Set(all.flatMap(({ members }) => members))].flatMap((member) => {
      const own = workpieces[member];
      const all = own ? [...own.areas, ...own.overhangs.map(({ area }) => area)] : [];
      return own && all.some((area) => isIn(at, area)) ? [own] : [];
    });
    const [holder] = through;
    if (!holder || through.length < 2) return [];
    const heights = through.flatMap(({ shape }) => shape.axis.map(({ height }) => height));
    const radius = Math.min(PEG.most, PEG.share * Math.min(...heights));
    const outline = disc(at, radius, 14);
    // Steel and plates are not drilled for it, and hold the wood already.
    if (shared([{ outline, holes: [] }], solids).length > 0) return [];
    const parts = through.flatMap(({ planks, place }) => planks ?? [place]);
    // On one that is there as designed, if there is any.
    const held = through.find(({ areas }) => areas.some((area) => isIn(at, area)));
    const { grain, members, overhangs } = held ?? holder;
    const heldAt = held ? at : overhangs.find(({ area }) => isIn(at, area))?.heldAt;
    return [
      {
        surface: 'peg',
        area: { outline, holes: [] },
        back: Math.min(...parts.map(({ back }) => back)) - PEG.out,
        front: Math.max(...parts.map(({ front }) => front)) + PEG.out,
        chamfer: 0.2 * radius,
        grain,
        members,
        heldAt: heldAt ?? at,
      },
    ];
  });
}

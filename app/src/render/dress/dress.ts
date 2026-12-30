import type { MemberArea, MemberShape, Point } from '../../engine';
import { deckBetween } from '../deck';
import { grainOf } from '../grain';
import type { Place } from '../layout';
import { type Built, solid, steelwork, webOf } from './build-up';
import type { Meeting, Role } from './meetings';
import type { Dress, Piece, Stud } from './pieces';
import {
  add,
  areaOf,
  centreOf,
  cutUp,
  disc,
  inwards,
  isIn,
  left,
  pointsOf,
  type Stretch,
  stretches,
  strip,
  tidy,
} from './plane';
import { boltsOn, boltsThrough, clusters, collarAt, plateOver, strapsOver } from './plates';
import { cornersAt, fingersAlong, lineAlong, seamsIn } from './seams';
import { STYLE } from './style';
import { PEG_RADIUS, pegsIn, tailOf } from './woodwork';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
const PLATE = { thickness: 0.025, chamfer: 0.007, bolt: 0.034 };
const WOOD_BOLT = 0.042;
/** Of the dark line between two pieces of wood, of glue, and of the gap where parts slide. */
const LINE = { cut: 0.009, glue: 0.02, slide: 0.03 };
/** How far a face that lies on another is in front of it. */
const STEP = 0.003;
/** The ring of plate around a pin, as a share of its radius. */
const EYE = 1.6;
const COLLAR = 0.05;
const WELD = { wide: 0.045, high: 0.014 };
const STRAP = 0.016;
const OPENING = { arm: 0.3 };

/**
 * What members and joints are made of, from their type, shape and material. For looks only: the
 * simulation knows nothing of it. All members lie in one layer, so where two overlap, the one that
 * the other goes into is drawn over it.
 */
export function dress(
  members: readonly MemberShape[],
  meetings: readonly Meeting[],
  places: readonly Place[],
  roads: ReadonlySet<number>,
  cutBack: Dress['cutBack'],
): Dress {
  const pieces: Piece[] = [];
  const studs: Stud[] = [];
  const built = members.map((shape, i): Built => {
    const place = places[i] ?? { back: 0, front: 0 };
    return { shape, place, grain: grainOf(shape.axis), members: [i, ...mergedWith(i, meetings)] };
  });
  /** Those that lie over a member where they meet, which it goes into. */
  const over = members.map((_, i) =>
    meetings.flatMap(({ craft, host, guest }) =>
      guest.member === i && craft !== 'passing' ? [host.member] : [],
    ),
  );
  /** The more is in front of a member, the further back its faces are, so that none coincide. */
  const levels = over.map((_, i) => levelOf(i, over));
  const deepest = Math.max(1, ...levels);
  built.forEach((one, i) => {
    if (roads.has(i)) pieces.push(...deck(one));
    const { shape } = one;
    if (shape.material !== 'steel' || shape.axis.length === 1) {
      const isWhole = roads.has(i) && shape.material === 'concrete';
      pieces.push(...solid(isWhole ? { ...one, place: { ...one.place, back: 0 } } : one));
      return;
    }
    const rank = 2 * (deepest - (levels[i] ?? 0)) + i / 100;
    pieces.push(...steelwork(one, coversOf(i, members, meetings), rank));
  });

  const shapesOf = (indices: readonly number[]) =>
    indices.flatMap((i) => (members[i] ? [members[i]] : []));

  const plated: Meeting[] = [];
  const strapped: Meeting[] = [];
  const opened: Meeting[] = [];
  const tails: Point[][] = [];
  for (const meeting of meetings) {
    const { craft, host, guest, joint } = meeting;
    const [a, b] = [built[host.member], built[guest.member]];
    if (!a || !b) continue;
    const seams = () => {
      const covers = (over[host.member] ?? []).filter((i) => i !== guest.member);
      return seamsIn(a.shape, b.shape, joint.region, shapesOf(covers));
    };
    // Where several overlap, their faces must not be in the same place.
    const level = 1 + deepest - (levels[host.member] ?? 0);
    const top = Math.max(a.place.front, b.place.front) + (STEP * (4 * level)) / (deepest + 1);
    const face = faceOf(a, joint.region, top);
    const isWithin = a.place.gap !== undefined && b.place.front <= a.place.gap.front;

    if (craft === 'dovetail' || (craft === 'pegged' && !isWithin)) {
      pieces.push(face);
      for (const seam of seams()) {
        // Between two that both end there is no room for more than a cut.
        const looks = craft === 'dovetail' && !host.ends ? STYLE.woodMerged : 'cut';
        const tail = looks === 'dovetail' ? tailOf(guest, seam, a.shape) : null;
        const isFree = tail && !tails.some((other) => touches(other, tail.area));
        const fingers = looks === 'fingers' ? fingersAlong(seam, guest) : null;
        const end = isFree ? { area: areaOf(tail.area), edge: openLine(tail) } : fingers;
        if (end) {
          const front = top + STEP;
          pieces.push({ ...face, area: end.area, front, grain: b.grain, bends: false });
        }
        const edge = end?.edge ?? seam;
        const free = tails.length > 0 ? cutUp(edge, tails.map(areaOf), 'outside') : [edge];
        const on = { ...face, front: top + STEP };
        pieces.push(...free.map((part) => line(part, LINE.cut, on, 'gap')));
        if (isFree) tails.push(tail.area);
      }
    }
    if (craft === 'pegged') {
      if (STYLE.woodBolted === 'straps') strapped.push(meeting);
      else {
        const middle = centreOf(pointsOf(joint.region.outline));
        const shared = (over[host.member] ?? []).filter((i) => over[guest.member]?.includes(i));
        // Where both go into a third, that one holds them.
        if (shapesOf(shared).some((shape) => isIn(middle, shape))) continue;
        const { place } = isWithin
          ? a
          : { place: { back: 2 * middleOf(a.place) - top, front: top } };
        for (const at of pegsIn(guest, host, joint.region)) {
          const [z, back] = [place.front, place.back];
          studs.push({ kind: 'peg', members: a.members, at, z, back, radius: PEG_RADIUS });
        }
      }
    }
    if (craft === 'welded') {
      const z = Math.max(webOf(a.place), webOf(b.place)) + 0.006;
      const twinAbout = middleOf(a.place);
      const common = { back: z - 0.03, grain: a.grain, members: a.members, twinAbout };
      for (const seam of seams()) {
        const area = lineAlong(seam, WELD.wide);
        const chamfer = 0.4 * WELD.high;
        pieces.push({ ...common, surface: 'weld', area, front: z + WELD.high, chamfer });
        if (STYLE.steelMerged !== 'corners') continue;
        const others = shapesOf([...members.keys()]);
        for (const area of cornersAt(seam, guest, others)) {
          pieces.push({ ...common, surface: 'steel', area, front: z });
        }
      }
    }
    if (craft === 'fitted') {
      // Where both are of steel, their flanges already show which one is cut back.
      if (a.shape.material !== 'steel' || b.shape.material !== 'steel') pieces.push(face);
      const isGlue = joint.joint.type === 'glued';
      const [wide, surface] = isGlue
        ? ([LINE.glue, 'glue'] as const)
        : ([LINE.slide, 'gap'] as const);
      pieces.push(...seams().map((edge) => line(edge, wide, face, surface)));
    }
    if (craft === 'housed') {
      const [role, wood] = a.shape.material === 'timber' ? [host, a] : [guest, b];
      if (STYLE.steelInWood === 'opening') opened.push(meeting);
      else {
        if (!wood.place.gap && a === wood) pieces.push(face);
        for (const at of a === wood
          ? pegsIn(guest, host, joint.region)
          : boltsThrough(role, joint.region)) {
          const { members, place } = wood;
          const [z, back] = [place.front, place.back];
          studs.push({ kind: 'lag', members, at, z, back, radius: WOOD_BOLT });
        }
      }
    }
    if (craft === 'cast') {
      const [role, one, concrete] = a.shape.material === 'concrete' ? [guest, b, a] : [host, a, b];
      const area = one.shape.material === 'concrete' ? null : collarAt(role, concrete.shape);
      const [back, front] = [one.place.back - COLLAR, one.place.front + COLLAR];
      if (area)
        pieces.push({
          surface: 'plate',
          area,
          back,
          front,
          grain: one.grain,
          members: one.members,
        });
    }
    if (craft === 'pinned' && b.shape.material === 'steel') {
      const [pin] = a.shape.axis;
      const radius = Math.min(guest.on.height / 2 - 0.02, (EYE * (pin?.height ?? 0)) / 2);
      if (pin && radius > 0.6 * pin.height) {
        const area = { outline: disc(pin.position, radius), holes: [a.shape.outline] };
        const { back, front } = b.place;
        pieces.push({
          surface: 'plate',
          area,
          back: (back + front) / 2,
          front: front + PLATE.thickness / 2,
          chamfer: PLATE.chamfer,
          grain: b.grain,
          members: b.members,
        });
      }
    }
    if (craft === 'plated') {
      const middle = centreOf(pointsOf(joint.region.outline));
      // Inside wood or concrete there is nothing to see of it.
      const isHidden = members.some(
        ({ material }, i) =>
          material !== 'steel' && i !== guest.member && isIn(middle, members[i] as MemberShape),
      );
      if (!isHidden) plated.push(meeting);
    }
  }

  const depthOf = (roles: readonly Role[]) => {
    const places = roles.flatMap(({ member }) => built[member]?.place ?? []);
    const back = Math.min(...places.map((place) => place.back));
    return { back, front: Math.max(...places.map((place) => place.front)) };
  };
  for (const cluster of clusters(plated)) {
    const [first] = cluster;
    const owner = first && built[first.host.member];
    if (!owner) continue;
    const roles = cluster.flatMap(({ host, guest }) => [host, guest]);
    const under = depthOf(roles);
    const [area, front] = [areaOf(plateOver(roles)), under.front + PLATE.thickness];
    const { members, grain } = owner;
    const heldAt = centreOf(pointsOf(first.joint.region.outline));
    const twinAbout = middleOf(under);
    const { chamfer } = PLATE;
    const back = under.front - PLATE.thickness;
    pieces.push({
      surface: 'plate',
      area,
      back,
      front,
      chamfer,
      grain,
      members,
      heldAt,
      twinAbout,
    });
    // Whatever else would be there is under the plate.
    const covered = studs.filter(({ at, z }) => z < front && isIn(at, area));
    for (const stud of covered) studs.splice(studs.indexOf(stud), 1);
    for (const at of boltsOn(area, roles)) {
      const on = { z: front, back: 2 * twinAbout - front, radius: PLATE.bolt, heldAt };
      studs.push({ kind: 'bolt', members, at, ...on });
    }
  }
  for (const cluster of clusters(strapped)) {
    const [first] = cluster;
    const owner = first && built[first.host.member];
    if (!owner) continue;
    const roles = cluster.flatMap(({ host, guest }) => [host, guest]);
    const under = depthOf(roles);
    const twinAbout = middleOf(under);
    const heldAt = centreOf(pointsOf(first.joint.region.outline));
    const { members, grain } = owner;
    for (const [i, { area, bolts }] of strapsOver(roles).entries()) {
      // Each crosses the others, so none may be as far out as another.
      const front = under.front + STRAP + 0.004 * i;
      const on = { grain, members, heldAt, twinAbout, chamfer: 0.004 };
      pieces.push({ ...on, surface: 'iron', area, back: under.front - 0.01, front });
      for (const at of bolts) {
        const [z, back] = [front, 2 * twinAbout - front];
        studs.push({ kind: 'lag', members, at, z, back, radius: boltFor(owner), heldAt });
      }
    }
  }
  for (const cluster of clusters(opened)) pieces.push(...openingsIn(cluster, built, studs));
  // Inside of something thicker there is nothing to see of them.
  const seen = studs.filter(
    ({ at, z, members: [own] }) =>
      !members.some((shape, i) => {
        const { front, gap } = places[i] ?? { front: 0 };
        return i !== own && (gap?.front ?? front) + 0.05 > z && front > z + 0.05 && isIn(at, shape);
      }),
  );
  return { pieces, studs: seen, cutBack };
}

/** Smaller on slender wood. */
const boltFor = ({ shape: { axis } }: Built) =>
  Math.min(0.036, 0.09 * Math.min(...axis.map(({ height }) => height)));

const middleOf = ({ back, front }: { back: number; front: number }) => (back + front) / 2;

function levelOf(member: number, over: readonly number[][], seen: readonly number[] = []): number {
  if (seen.includes(member) || seen.length > 6) return 0;
  const above = over[member] ?? [];
  return Math.max(0, ...above.map((other) => 1 + levelOf(other, over, [...seen, member])));
}

const openLine = ({ area, edge }: { area: Point[]; edge: Point[] }): Stretch => {
  const ring = [...edge, ...area.slice(-1), ...area.slice(0, 1)];
  return { points: edge, inwards: inwards(ring).slice(0, edge.length), closed: false };
};

const touches = (one: readonly Point[], two: readonly Point[]) =>
  one.some((at) => isIn(at, areaOf(two))) || two.some((at) => isIn(at, areaOf(one)));

/**
 * Steel that shows in openings of a wooden beam, and one plate on the wood around all that are
 * close to each other.
 */
function openingsIn(cluster: readonly Meeting[], built: readonly Built[], studs: Stud[]): Piece[] {
  const [first] = cluster;
  if (!first) return [];
  const isWood = ({ member }: Role) => built[member]?.shape.material === 'timber';
  const wood = isWood(first.host) ? first.host : first.guest;
  const beam = built[wood.member];
  if (!beam) return [];
  const { on, axis } = wood;
  const { place, grain, members } = beam;
  const twinAbout = middleOf(place);
  const heldAt = on.at;
  const common = { back: place.front - 0.02, grain, members, twinAbout, heldAt } as const;
  const slots = cluster.map(({ host, guest, joint }) => {
    const steel = isWood(host) ? guest : host;
    const spots = pointsOf(joint.region.outline).map((at) => axis.nearest(at).s);
    return { steel, area: joint.region, low: Math.min(...spots), high: Math.max(...spots) };
  });
  const [low, high] = [
    Math.max(0, Math.min(...slots.map((slot) => slot.low)) - OPENING.arm),
    Math.min(axis.length, Math.max(...slots.map((slot) => slot.high)) + OPENING.arm),
  ];
  const spotAt = (s: number, row: number) => {
    const { at, way, height } = axis.at(s);
    return add(at, left(way), row * height);
  };
  const steps = Array.from({ length: 7 }, (_, i) => low + (i * (high - low)) / 6);
  const plate = [
    ...steps.map((s) => spotAt(s, -0.46)),
    ...steps.reverse().map((s) => spotAt(s, 0.46)),
  ];
  const front = place.front + PLATE.thickness;
  const found: Piece[] = [
    { ...common, surface: 'iron', area: areaOf(plate), front, chamfer: PLATE.chamfer },
  ];
  const rows = on.height < 0.5 ? [-0.24, 0.24] : [-0.3, 0, 0.3];
  for (const s of [low + 0.12, high - 0.12]) {
    for (const row of rows) {
      const [at, back] = [spotAt(s, row), 2 * twinAbout - front];
      studs.push({ kind: 'lag', members, at, z: front, back, radius: boltFor(beam), heldAt });
    }
  }
  slots.forEach(({ steel, area }, i) => {
    const bar = built[steel.member];
    if (!bar) return;
    // Each ends where it meets one before it.
    const before = slots.slice(0, i).map((slot) => slot.area);
    const z = front + STEP * (slots.length - i);
    const own = { ...common, grain: bar.grain, faceOnly: true };
    const edges = stretches(
      tidy(pointsOf(bar.shape.outline)),
      [area, beam.shape],
      'inside',
    ).flatMap((edge) => (i > 0 ? cutUp(edge, before, 'outside') : [edge]));
    found.push({ ...own, surface: 'steel', area, front: z });
    for (const edge of edges) {
      found.push(
        { ...own, surface: 'gap', area: areaOf(strip(edge, -0.02, 0.01)), front: z + 0.001 },
        {
          ...common,
          surface: 'steel',
          area: areaOf(strip(edge, 0, 0.05)),
          front: z + 0.02,
          chamfer: 0.006,
        },
      );
    }
  });
  return found;
}

/** Those that are one solid with a member somewhere, so that it may be made of their material there. */
function mergedWith(member: number, meetings: readonly Meeting[]): number[] {
  const others = meetings
    .filter(({ joint }) => joint.joint.type === 'merged')
    .flatMap(({ host: a, guest: b }) =>
      a.member === member ? [b.member] : b.member === member ? [a.member] : [],
    );
  return [...new Set(others)];
}

/** The steel that a steel member goes into, or that it is one with. */
function coversOf(
  member: number,
  members: readonly MemberShape[],
  meetings: readonly Meeting[],
): MemberShape[] {
  return meetings.flatMap(({ craft, host, guest }) => {
    const isInto = (craft === 'plated' || craft === 'fitted') && guest.member === member;
    const isOne = craft === 'welded' && (guest.member === member || host.member === member);
    const other = members[host.member === member ? guest.member : host.member];
    return (isInto || isOne) && other?.material === 'steel' ? [other] : [];
  });
}

/** The face of the host where a joint is. It covers the guest there. */
function faceOf({ shape, place, grain, members }: Built, area: MemberArea, front: number): Piece {
  const back = (place.back + place.front) / 2;
  const bends = shape.axis.length > 2;
  return {
    surface: shape.material,
    area,
    back,
    front,
    grain,
    bends,
    faceOnly: true,
    members,
    twinAbout: middleOf(place),
  };
}

function line(edge: Stretch, width: number, face: Piece, surface: 'gap' | 'glue'): Piece {
  const area = lineAlong(edge, width);
  return { ...face, surface, area, front: face.front + STEP, bends: false };
}

/** What lies between the two sides under a road. Each side has one half of it. */
function deck({ shape, place, grain, members }: Built): Piece[] {
  if (shape.material === 'concrete') return [];
  const { plates, beams } = deckBetween(shape);
  const common = { surface: shape.material, back: 0, front: place.back + 0.02, grain, members };
  return [...plates, ...beams].map((area) => ({ ...common, area }));
}

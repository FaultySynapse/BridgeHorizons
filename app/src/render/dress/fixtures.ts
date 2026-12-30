import type { Place } from '../layout';
import type { Built } from './build-up';
import type { Meeting, Role } from './meetings';
import { grouped, type Piece, type Stud } from './pieces';
import { add, areaOf, centreOf, left, pointsOf, strip } from './plane';
import { boltsOn, clusters, plateOver, strapsOver } from './plates';
import { seamsIn } from './seams';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
export const PLATE = { thickness: 0.025, chamfer: 0.007, bolt: 0.034 };
const STRAP = { thickness: 0.016, chamfer: 0.004, step: 0.004 };
/** Of the plate around an opening: how far it reaches past it, and where its bolts are. */
const OPENING = { arm: 0.3, bolts: 0.12, high: 0.46 };
/** The dark edge of an opening, and the flanges of the steel in it. */
const EDGE = { gap: 0.02, flange: 0.05, high: 0.02 };
/** The plate where steel comes out of wood, seen from its edge. */
const CAP = { high: 0.03, reach: 0.06 };
const STEP = 0.003;

/** What lies on both faces of members where they meet. */
interface Fixture {
  readonly pieces: Piece[];
  readonly studs: Stud[];
}

export const middleOf = ({ back, front }: Pick<Place, 'back' | 'front'>) => (back + front) / 2;

/** One plate over all steel joints that are close to each other. Nothing else shows under it. */
export function platesOn(meetings: readonly Meeting[], built: readonly Built[]): Fixture[] {
  return clusters(meetings).flatMap((cluster) => {
    const base = baseOf(cluster, built);
    if (!base) return [];
    const { roles, on, under } = base;
    const area = areaOf(plateOver(roles));
    const front = under + PLATE.thickness;
    const { chamfer } = PLATE;
    const plate = { ...on, surface: 'plate', area, back: under - 0.01, front, chamfer } as const;
    const studs = boltsOn(area, roles).map((at) => boltAt(at, front, PLATE.bolt, 'bolt', on));
    return [{ pieces: [plate], studs }];
  });
}

/** Iron straps along all wood that meets in one place. */
export function strapsOn(meetings: readonly Meeting[], built: readonly Built[]): Fixture[] {
  return clusters(meetings).flatMap((cluster) => {
    const base = baseOf(cluster, built);
    if (!base) return [];
    return strapsOver(base.roles).flatMap(({ member, area, bolts }, i) => {
      const own = built[member];
      if (!own) return [];
      // On its own member, which may be thinner than what that goes into.
      const { front: under } = own.place;
      const on = { ...base.on, twinAbout: middleOf(own.place) };
      // Each crosses the others, so none may be as far out as another.
      const front = under + STRAP.thickness + STRAP.step * i;
      const { chamfer } = STRAP;
      const strap = { ...on, surface: 'iron', area, back: under - 0.01, front, chamfer } as const;
      const studs = bolts.map((at) => boltAt(at, front, boltFor(own), 'lag', on));
      return [{ pieces: [strap], studs }];
    });
  });
}

/** What a group of joints is held by, and how far out the front of their members is. */
function baseOf(cluster: readonly Meeting[], built: readonly Built[]) {
  const [first] = cluster;
  const owner = first && built[first.host.member];
  if (!owner) return null;
  const roles = cluster.flatMap(({ host, guest }) => [host, guest]);
  const places = roles.flatMap(({ member }) => built[member]?.place ?? []);
  const under = Math.max(...places.map(({ front }) => front));
  const back = Math.min(...places.map((place) => place.back));
  const { members, grain } = owner;
  const heldAt = centreOf(pointsOf(first.joint.region.outline));
  const twinAbout = middleOf({ back, front: under });
  return { roles, under, on: { members, grain, heldAt, twinAbout } };
}

function boltAt(
  at: Stud['at'],
  z: number,
  radius: number,
  kind: Stud['kind'],
  { members, heldAt, twinAbout }: Required<Pick<Piece, 'members' | 'heldAt' | 'twinAbout'>>,
): Stud {
  return { kind, members, at, z, back: 2 * twinAbout - z, radius, heldAt };
}

/** Smaller on slender wood. */
const boltFor = ({ shape: { axis } }: Built) =>
  Math.min(0.036, 0.09 * Math.min(...axis.map(({ height }) => height)));

/** Openings in wooden beams where steel goes through or ends. */
export function openingsIn(meetings: readonly Meeting[], built: readonly Built[]): Fixture[] {
  const woodOf = ({ host, guest }: Meeting) =>
    built[host.member]?.shape.material === 'timber' ? host : guest;
  const beams = grouped(meetings, (meeting) => woodOf(meeting).member);
  return [...beams].flatMap(([member, own]) => {
    const beam = built[member];
    return beam ? clusters(own).map((cluster) => openingIn(cluster, beam, woodOf, built)) : [];
  });
}

/**
 * One plate on a beam around all steel that meets it in one place. The steel shows in it, as if it
 * went through.
 */
function openingIn(
  cluster: readonly Meeting[],
  beam: Built,
  woodOf: (meeting: Meeting) => Role,
  built: readonly Built[],
): Fixture {
  const [first] = cluster;
  if (!first) return { pieces: [], studs: [] };
  const { on, axis } = woodOf(first);
  const { place, grain, members } = beam;
  const held = { members, twinAbout: middleOf(place), heldAt: on.at };
  const common = { ...held, grain, back: place.front - 0.02 };
  const slots = cluster.map((meeting) => {
    const steel = woodOf(meeting) === meeting.host ? meeting.guest : meeting.host;
    const area = meeting.joint.region;
    const spots = pointsOf(area.outline).map((at) => axis.nearest(at).s);
    return { bar: built[steel.member], area, spots };
  });
  const spots = slots.flatMap((slot) => slot.spots);
  const low = Math.max(0, Math.min(...spots) - OPENING.arm);
  const high = Math.min(axis.length, Math.max(...spots) + OPENING.arm);
  const spotAt = (s: number, row: number) => {
    const { at, way, height } = axis.at(s);
    return add(at, left(way), row * height);
  };
  // Follows a beam that bends.
  const steps = Array.from({ length: 7 }, (_, i) => low + (i * (high - low)) / 6);
  const area = areaOf([
    ...steps.map((s) => spotAt(s, -OPENING.high)),
    ...steps.reverse().map((s) => spotAt(s, OPENING.high)),
  ]);
  const front = place.front + PLATE.thickness;
  const pieces: Piece[] = [{ ...common, surface: 'iron', area, front, chamfer: PLATE.chamfer }];
  const rows = on.height < 0.5 ? [-0.24, 0.24] : [-0.3, 0, 0.3];
  const studs = [low + OPENING.bolts, high - OPENING.bolts].flatMap((s) =>
    rows.map((row) => boltAt(spotAt(s, row), front, boltFor(beam), 'lag', held)),
  );
  slots.forEach(({ bar, area }, i) => {
    if (!bar) return;
    // Each ends where it meets one before it.
    const before = slots.slice(0, i).map((slot) => slot.area);
    const z = front + STEP * (slots.length - i);
    const face = { ...common, grain: bar.grain, faceOnly: true };
    pieces.push({ ...face, surface: 'steel', area, front: z });
    // Covers the top of the wood in front of a bar that is thinner.
    for (const edge of seamsIn(beam.shape, bar.shape, area, before)) {
      const cap = areaOf(strip(edge, -CAP.high, 0.01, CAP.reach));
      const back = 2 * held.twinAbout - front;
      const { heldAt } = held;
      pieces.push({ surface: 'iron', area: cap, back, front, grain, members, heldAt });
    }
    for (const edge of seamsIn(bar.shape, beam.shape, area, before)) {
      const dark = areaOf(strip(edge, -EDGE.gap, EDGE.gap / 2));
      const flange = areaOf(strip(edge, 0, EDGE.flange));
      pieces.push(
        { ...face, surface: 'gap', area: dark, front: z + 0.001 },
        { ...common, surface: 'steel', area: flange, front: z + EDGE.high, chamfer: 0.006 },
      );
    }
  });
  return { pieces, studs };
}

import type { MemberArea } from '../../engine';
import { grown, joined, shared, without } from './areas';
import type { Meeting, Role } from './meetings';
import { grouped, type Piece, type Stud } from './pieces';
import { add, areaOf, centreOf, left, pointsOf, strip } from './plane';
import { boltsOn, clusters, plateOver, strapsOver } from './plates';
import { seamsIn } from './seams';
import { depthOf, middleOf, type Workpiece } from './workpiece';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
export const PLATE = { thickness: 0.025, chamfer: 0.007, bolt: 0.034 };
const STRAP = { chamfer: 0.004, step: 0.004 };
/** Of the plate around a pocket: how far it reaches past it, and where its bolts are. */
const OPENING = { arm: 0.3, bolts: 0.12, edge: 0.05 };
/** Room around steel in a pocket, the iron that lines it, and how far that sticks out: less than the room. */
const POCKET = { room: 0.012, lining: 0.022, lip: 0.006 };
/** Where steel comes out of the side of wood, seen from its edge. */
const CAP = { high: 0.03, reach: 0.06 };
/** How deep iron lies in wood, and how far it sticks out. */
const INLAY = { deep: 0.014, out: 0.005 };

/** What holds members together where they meet. */
interface Fixture {
  readonly pieces: Piece[];
  readonly studs: Stud[];
}

/** One plate over all steel joints that are close to each other. Nothing else shows under it. */
export function platesOn(
  meetings: readonly Meeting[],
  workpieces: readonly Workpiece[],
): Fixture[] {
  return clusters(meetings).flatMap((cluster) => {
    const base = baseOf(cluster, workpieces);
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

/** Iron straps along all wood that meets in one place, let into its faces. */
export function strapsOn(
  meetings: readonly Meeting[],
  workpieces: readonly Workpiece[],
): Fixture[] {
  return clusters(meetings).flatMap((cluster) => {
    const base = baseOf(cluster, workpieces);
    if (!base) return [];
    return strapsOver(base.roles).flatMap(({ member, area, bolts }, i) => {
      const own = workpieces[member];
      if (!own) return [];
      // On its own member, which may be thinner than what that goes into.
      const { front: under } = own.place;
      const on = { ...base.on, twinAbout: middleOf(own.place) };
      // Each crosses the others, so none may be as far out as another.
      const front = under + INLAY.out + STRAP.step * i;
      const { chamfer } = STRAP;
      const back = under - INLAY.deep;
      const strap = { ...on, surface: 'iron', area, back, front, chamfer } as const;
      for (const { member: other } of base.roles) inlay(workpieces[other], [area], under);
      const studs = bolts.map((at) => boltAt(at, front, boltFor(own), 'lag', on));
      return [{ pieces: [strap], studs }];
    });
  });
}

/** What a group of joints is held by, and how far out the front of their members is. */
function baseOf(cluster: readonly Meeting[], workpieces: readonly Workpiece[]) {
  const [first] = cluster;
  const owner = first && workpieces[first.host.member];
  if (!owner) return null;
  const roles = cluster.flatMap(({ host, guest }) => [host, guest]);
  const places = roles.flatMap(({ member }) => workpieces[member]?.place ?? []);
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
const boltFor = ({ shape: { axis } }: Workpiece) =>
  Math.min(0.036, 0.09 * Math.min(...axis.map(({ height }) => height)));

/** Takes out of the faces of wood what lies in them. */
function inlay(wood: Workpiece | undefined, areas: readonly MemberArea[], under: number): void {
  if (wood?.shape.material !== 'timber' || Math.abs(wood.place.front - under) > 1e-6) return;
  const half = depthOf(wood.place);
  wood.cuts.push({ areas, from: half - INLAY.deep, to: half });
}

/** Pockets in wooden beams where steel goes through or ends. */
export function pocketsIn(
  meetings: readonly Meeting[],
  workpieces: readonly Workpiece[],
): Fixture[] {
  const woodOf = ({ host, guest }: Meeting) =>
    workpieces[host.member]?.shape.material === 'timber' ? host : guest;
  const beams = grouped(meetings, (meeting) => woodOf(meeting).member);
  return [...beams].flatMap(([member, own]) => {
    const beam = workpieces[member];
    return beam ? clusters(own).map((cluster) => pocketIn(cluster, beam, woodOf, workpieces)) : [];
  });
}

/**
 * Cuts a pocket for all steel that meets a beam in one place. Where steel ends in the beam, the
 * pocket is open to the front and lined with iron. Where it goes through, there is wood on both sides
 * of it. A plate that is let into the wood holds the steel.
 */
function pocketIn(
  cluster: readonly Meeting[],
  beam: Workpiece,
  woodOf: (meeting: Meeting) => Role,
  workpieces: readonly Workpiece[],
): Fixture {
  const [first] = cluster;
  if (!first) return { pieces: [], studs: [] };
  const { on, axis } = woodOf(first);
  const { place, grain, members, shape } = beam;
  const half = depthOf(place);
  const middle = middleOf(place);
  const held = { members, twinAbout: middle, heldAt: on.at };
  const common = { ...held, grain };
  const slots = cluster.flatMap(({ joint, host, guest }) => {
    const wood = woodOf({ host, guest } as Meeting);
    const role = wood === host ? guest : host;
    const bar = workpieces[role.member];
    return bar ? [{ bar, area: joint.region, isOpen: role.ends !== 0 && wood.ends === 0 }] : [];
  });
  const pieces: Piece[] = [];
  const linings: MemberArea[] = [];
  const openings: MemberArea[] = [];
  for (const { bar, area, isOpen } of slots) {
    const room = grown([area], POCKET.room);
    if (!isOpen) {
      beam.cuts.push({ areas: room, from: 0, to: depthOf(bar.place) + POCKET.room });
      for (const edge of seamsIn(shape, bar.shape, area, [])) {
        const cap = areaOf(strip(edge, -CAP.high, 0.01, CAP.reach));
        pieces.push({
          ...common,
          surface: 'iron',
          area: cap,
          back: middle,
          front: middle + depthOf(bar.place) + CAP.reach,
        });
      }
      continue;
    }
    const outer = grown([area], POCKET.room + POCKET.lining);
    beam.cuts.push({ areas: outer, from: 0, to: half });
    openings.push(...room);
    linings.push(...outer);
  }
  if (linings.length > 0) {
    const inBeam = shared(joined(linings), grown(beam.areas, POCKET.lip));
    for (const area of without(inBeam, openings)) {
      const front = place.front + POCKET.lip;
      pieces.push({ ...common, surface: 'iron', area, back: middle, front, chamfer: 0.004 });
    }
  }
  const spots = slots.flatMap(({ area }) => pointsOf(area.outline).map((at) => axis.nearest(at).s));
  const low = Math.max(0, Math.min(...spots) - OPENING.arm);
  const high = Math.min(axis.length, Math.max(...spots) + OPENING.arm);
  const spotAt = (s: number, row: number, more = 0) => {
    const { at, way, height } = axis.at(s);
    return add(at, left(way), row * height + more);
  };
  // Follows a beam that bends.
  const steps = Array.from({ length: 7 }, (_, i) => low + (i * (high - low)) / 6);
  const whole = areaOf([
    ...steps.map((s) => spotAt(s, -0.5, OPENING.edge)),
    ...steps.reverse().map((s) => spotAt(s, 0.5, -OPENING.edge)),
  ]);
  const plates = without([whole], linings);
  inlay(beam, plates, place.front);
  const front = place.front + INLAY.out;
  const back = place.front - INLAY.deep;
  for (const area of plates) {
    pieces.push({ ...common, surface: 'iron', area, back, front, chamfer: STRAP.chamfer });
  }
  const rows = on.height < 0.5 ? [-0.24, 0.24] : [-0.3, 0, 0.3];
  const studs = [low + OPENING.bolts, high - OPENING.bolts].flatMap((s) =>
    rows.map((row) => boltAt(spotAt(s, row), front, boltFor(beam), 'lag', held)),
  );
  return { pieces, studs };
}

import type { MemberArea, MemberShape, Point } from '../../engine';
import { deckBetween } from '../deck';
import { grainOf } from '../grain';
import type { Place } from '../layout';
import { type Built, solid, steelwork } from './build-up';
import type { Meeting } from './meetings';
import type { Dress, Piece, Stud } from './pieces';
import {
  add,
  areaOf,
  centreOf,
  disc,
  isIn,
  minus,
  pointsOf,
  type Stretch,
  stretches,
  strip,
  tidy,
  unit,
} from './plane';
import { boltsOn, boltsThrough, clusters, collarAt, plateOver } from './plates';
import { endOf, PEG_RADIUS, pegsIn } from './woodwork';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
const PLATE = { thickness: 0.025, chamfer: 0.007, bolt: 0.034 };
const WOOD_BOLT = 0.042;
/** Of the dark line between two pieces of wood, of glue, and of the gap where parts slide. */
const LINE = { cut: 0.012, glue: 0.02, slide: 0.03 };
/** How far a face that lies on another is in front of it. */
const STEP = 0.003;
/** The ring of plate around a pin, as a share of its radius. */
const EYE = 1.6;
const COLLAR = 0.05;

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
  built.forEach((one, i) => {
    if (roads.has(i)) pieces.push(...deck(one));
    const { shape } = one;
    if (shape.material !== 'steel' || shape.axis.length === 1) {
      const isWhole = roads.has(i) && shape.material === 'concrete';
      pieces.push(...solid(isWhole ? { ...one, place: { ...one.place, back: 0 } } : one));
      return;
    }
    const rank = meetings.filter(({ host }) => host.member === i).length % 8;
    pieces.push(...steelwork(one, coversOf(i, members, meetings), rank + i / 100));
  });

  const plated: Meeting[] = [];
  meetings.forEach((meeting, order) => {
    const { craft, host, guest, joint } = meeting;
    const [a, b] = [built[host.member], built[guest.member]];
    if (!a || !b) return;
    // Where several overlap, their faces must not be in the same place.
    const top = Math.max(a.place.front, b.place.front) + STEP * (1 + (order % 4));
    const face = faceOf(a, joint.region, top);
    if (craft === 'dovetail' || craft === 'pegged') {
      const edges = edgesIn(a.shape, b.shape, joint.region);
      pieces.push(face, ...edges.map((edge) => line(edge, LINE.cut, face, 'gap')));
      const end = endOf(guest, edges, a.shape, craft === 'dovetail' ? 'tail' : 'tab');
      if (end) {
        pieces.push({
          ...face,
          surface: 'gap',
          area: areaOf(grown(end, LINE.cut)),
          front: top + STEP,
        });
        const front = top + 2 * STEP;
        pieces.push({ ...face, area: areaOf(end), front, grain: b.grain, bends: false });
      }
      if (craft === 'pegged') {
        for (const at of pegsIn(guest, host, joint.region)) {
          studs.push({
            kind: 'peg',
            members: a.members,
            at,
            z: top + 2 * STEP,
            radius: PEG_RADIUS,
          });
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
      const edges = edgesIn(a.shape, b.shape, joint.region);
      pieces.push(...edges.map((edge) => line(edge, wide, face, surface)));
    }
    if (craft === 'housed') {
      const [role, wood] = a.shape.material === 'timber' ? [host, a] : [guest, b];
      for (const at of boltsThrough(role, joint.region)) {
        const { members, place } = wood;
        studs.push({ kind: 'bolt', members, at, z: place.front, radius: WOOD_BOLT });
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
  });

  for (const cluster of clusters(plated)) {
    const [first] = cluster;
    const owner = first && built[first.host.member];
    if (!owner) continue;
    const roles = cluster.flatMap(({ host, guest }) => [host, guest]);
    const under = Math.max(...roles.map(({ member }) => built[member]?.place.front ?? 0));
    const [area, front] = [areaOf(plateOver(roles)), under + PLATE.thickness];
    const { members, grain, place } = owner;
    const heldAt = centreOf(pointsOf(first.joint.region.outline));
    const back = Math.min(place.front, under) - PLATE.thickness;
    const { chamfer } = PLATE;
    pieces.push({ surface: 'plate', area, back, front, chamfer, grain, members, heldAt });
    // Whatever else would be there is under the plate.
    const covered = studs.filter(({ at, z }) => z < front && isIn(at, area));
    for (const stud of covered) studs.splice(studs.indexOf(stud), 1);
    for (const at of boltsOn(area, roles)) {
      studs.push({ kind: 'bolt', members, at, z: front, radius: PLATE.bolt, heldAt });
    }
  }
  return { pieces, studs, cutBack };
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
  return { surface: shape.material, area, back, front, grain, bends, faceOnly: true, members };
}

function line(edge: Stretch, width: number, face: Piece, surface: 'gap' | 'glue'): Piece {
  const area = areaOf(strip(edge, -width / 2, width / 2));
  return { ...face, surface, area, front: face.front + STEP, bends: false };
}

/** The edges of the host that the guest reaches in a joint. */
function edgesIn(host: MemberShape, guest: MemberShape, { outline }: MemberArea): Stretch[] {
  const ring = pointsOf(outline);
  const isNear = (axis: 'x' | 'y', at: Point) => {
    const values = ring.map((point) => point[axis]);
    return at[axis] > Math.min(...values) - 0.01 && at[axis] < Math.max(...values) + 0.01;
  };
  return [host.outline, ...host.holes]
    .flatMap((edge) => stretches(tidy(pointsOf(edge)), [guest], 'inside'))
    .filter(({ points }) => {
      const middle = points[Math.floor(points.length / 2)];
      return middle && isNear('x', middle) && isNear('y', middle);
    });
}

function grown(shape: readonly Point[], by: number): Point[] {
  const middle = centreOf(shape);
  return shape.map((at) => add(at, unit(minus(at, middle)), 1.3 * by));
}

/** What lies between the two sides under a road. Each side has one half of it. */
function deck({ shape, place, grain, members }: Built): Piece[] {
  if (shape.material === 'concrete') return [];
  const { plates, beams } = deckBetween(shape);
  const common = { surface: shape.material, back: 0, front: place.back + 0.02, grain, members };
  return [...plates, ...beams].map((area) => ({ ...common, area }));
}

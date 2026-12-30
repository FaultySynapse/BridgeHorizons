import type { MemberArea, MemberShape } from '../../engine';
import { deckBetween } from '../deck';
import { grainOf } from '../grain';
import type { Place } from '../layout';
import { type Built, solid, steelwork, webOf } from './build-up';
import { middleOf, openingsIn, PLATE, platesOn, strapsOn } from './fixtures';
import type { Meeting } from './meetings';
import type { Dress, Piece, Stud } from './pieces';
import { centreOf, disc, isOn, pointsOf, type Stretch } from './plane';
import { collarAt } from './plates';
import { cornersAt, fingersAlong, lineAlong, seamsIn } from './seams';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
/** Of the dark line between two pieces of wood, of glue, and of the gap where parts slide. */
const LINE = { cut: 0.009, glue: 0.02, slide: 0.03 };
/** How far a face that lies on another is in front of it. */
const STEP = 0.003;
/** The ring of plate around a pin, as a share of its radius. */
const EYE = 1.6;
const COLLAR = 0.05;
const WELD = { wide: 0.045, high: 0.014 };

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

  const shapesOf = (indices: readonly number[]) => indices.flatMap((i) => members[i]?.areas ?? []);

  const plated: Meeting[] = [];
  const strapped: Meeting[] = [];
  const opened: Meeting[] = [];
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

    if (craft === 'glued up' || craft === 'strapped') {
      pieces.push(face);
      for (const seam of seams()) {
        // Between two that both end there is only room for a cut.
        const fingers = craft === 'glued up' && !host.ends ? fingersAlong(seam, guest) : null;
        const on = { ...face, front: top + STEP };
        if (fingers) pieces.push({ ...on, area: fingers.area, grain: b.grain, bends: false });
        pieces.push(line(fingers?.edge ?? seam, LINE.cut, on, 'gap'));
      }
    }
    if (craft === 'strapped') strapped.push(meeting);
    if (craft === 'welded') {
      const z = Math.max(webOf(a.place), webOf(b.place)) + 0.006;
      const twinAbout = middleOf(a.place);
      const common = { back: z - 0.03, grain: a.grain, members: a.members, twinAbout };
      for (const seam of seams()) {
        const area = lineAlong(seam, WELD.wide);
        const chamfer = 0.4 * WELD.high;
        pieces.push({ ...common, surface: 'weld', area, front: z + WELD.high, chamfer });
        for (const area of cornersAt(seam, guest, a.shape, members)) {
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
    if (craft === 'housed') opened.push(meeting);
    if (craft === 'cast') {
      // Two of concrete are one piece, and would otherwise lie in the same place.
      if (a.shape.material === b.shape.material) pieces.push(face);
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
        const area = {
          outline: disc(pin.position, radius),
          holes: a.shape.areas.map(({ outline }) => outline),
        };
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
        (shape, i) => !isMetal(shape) && i !== guest.member && isOn(middle, shape),
      );
      if (!isHidden) plated.push(meeting);
    }
  }

  for (const fixture of [
    ...platesOn(plated, built),
    ...strapsOn(strapped, built),
    ...openingsIn(opened, built),
  ]) {
    pieces.push(...fixture.pieces);
    studs.push(...fixture.studs);
  }
  // Inside of something thicker there is nothing to see of them.
  const seen = studs.filter(
    ({ at, z, members: [own] }) =>
      !members.some((shape, i) => i !== own && (places[i]?.front ?? 0) > z && isOn(at, shape)),
  );
  return { pieces, studs: seen, cutBack };
}

const isMetal = ({ material }: MemberShape) => material === 'steel' || material === 'cable';

function levelOf(member: number, over: readonly number[][], seen: readonly number[] = []): number {
  if (seen.includes(member) || seen.length > 6) return 0;
  const above = over[member] ?? [];
  return Math.max(0, ...above.map((other) => 1 + levelOf(other, over, [...seen, member])));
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
): MemberArea[] {
  return meetings.flatMap(({ craft, host, guest }) => {
    const isInto = (craft === 'plated' || craft === 'fitted') && guest.member === member;
    const isOne = craft === 'welded' && (guest.member === member || host.member === member);
    const other = members[host.member === member ? guest.member : host.member];
    return (isInto || isOne) && other?.material === 'steel' ? other.areas : [];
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
  // A road on ropes has planks between them.
  const surface = shape.material === 'cable' ? 'timber' : shape.material;
  const common = { surface, back: 0, front: place.back + 0.02, grain, members } as const;
  return [...plates, ...beams].map((area) => ({ ...common, area }));
}

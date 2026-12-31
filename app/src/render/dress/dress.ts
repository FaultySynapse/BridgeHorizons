import type { MemberArea, MemberShape } from '../../engine';
import { deckBetween } from '../deck';
import { grainOf } from '../grain';
import type { Place } from '../layout';
import { grown, joined, shared, sizeOf, without } from './areas';
import { solid, steelwork, webOf } from './build-up';
import { PLATE, platesOn, pocketsIn, strapsOn } from './fixtures';
import type { Meeting } from './meetings';
import { type Dress, grouped, type Piece } from './pieces';
import { areaOf, centreOf, disc, isOn, pointsOf, type Stretch, strip } from './plane';
import { cornersAt, fingersAlong, lineAlong, seamsIn } from './seams';
import { depthOf, middleOf, type Workpiece } from './workpiece';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. */
/** Of the dark line between fingers, of glue, and of the gap where parts slide. */
const LINE = { cut: 0.009, deep: 0.01, glue: 0.02, slide: 0.03 };
/** The ring of plate around a pin, as a share of its radius. */
const EYE = 1.6;
/** The plate where something comes out of concrete. */
const COLLAR = { high: 0.03, reach: 0.07 };
const WELD = { wide: 0.045, high: 0.014 };

/**
 * What members and joints are made of, from their type, shape and material. For looks only: the
 * simulation knows nothing of it. All members lie in one layer, so where two overlap, one is cut to
 * fit the other.
 */
export function dress(
  members: readonly MemberShape[],
  meetings: readonly Meeting[],
  places: readonly Place[],
  roads: ReadonlySet<number>,
  cutBack: Dress['cutBack'],
): Dress {
  const workpieces = members.map((shape, i): Workpiece => {
    const { back, front } = places[i] ?? { back: 0, front: 0 };
    const isWhole = roads.has(i) && shape.material === 'concrete';
    return {
      shape,
      place: { back: isWhole ? -front : back, front },
      grain: grainOf(shape.axis),
      members: [i, ...mergedWith(i, meetings)],
      areas: shape.areas,
      cuts: [],
      smooth: [],
    };
  });
  /** Those that a member goes into where they meet. */
  const over = members.map((_, i) =>
    meetings.flatMap(({ craft, host, guest }) =>
      guest.member === i && craft !== 'passing' ? [host.member] : [],
    ),
  );
  const pieces: Piece[] = [];
  const by = grouped(meetings, ({ craft }) => craft);
  for (const meeting of meetings) {
    const [host, guest] = [workpieces[meeting.host.member], workpieces[meeting.guest.member]];
    if (!host || !guest) continue;
    const covers = (over[meeting.host.member] ?? []).filter((i) => i !== meeting.guest.member);
    const areas = covers.flatMap((i) => members[i]?.areas ?? []);
    const seams = seamsIn(host.shape, guest.shape, meeting.joint.region, areas);
    pieces.push(...join(meeting, host, guest, seams, members));
  }
  // Inside wood or concrete there is nothing to see of a plate.
  const plated = (by.get('plated') ?? []).filter(({ joint, guest }) => {
    const middle = centreOf(pointsOf(joint.region.outline));
    return !members.some(
      (shape, i) => !isMetal(shape) && i !== guest.member && isOn(middle, shape),
    );
  });
  const fixtures = [
    ...platesOn(plated, workpieces),
    ...strapsOn(by.get('strapped') ?? [], workpieces),
    ...pocketsIn(by.get('housed') ?? [], workpieces),
  ];
  pieces.push(...fixtures.flatMap((fixture) => fixture.pieces));
  // Last, because all of the above may cut them.
  workpieces.forEach((one, i) => {
    if (roads.has(i)) pieces.push(...deck(one));
    const isSolid = one.shape.material !== 'steel' || one.shape.axis.length === 1;
    pieces.push(...(isSolid ? solid(one) : steelwork(one, endsOf(i, members, meetings))));
  });
  // Inside of something thicker there is nothing to see of them.
  const studs = fixtures
    .flatMap((fixture) => fixture.studs)
    .filter(
      ({ at, z, members: [own] }) =>
        !members.some((shape, i) => i !== own && (places[i]?.front ?? 0) > z && isOn(at, shape)),
    );
  return { pieces, studs, cutBack };
}

/** Cuts two members to fit each other, and returns what is added along their seams. */
function join(
  { craft, host, guest, joint }: Meeting,
  a: Workpiece,
  b: Workpiece,
  seams: readonly Stretch[],
  members: readonly MemberShape[],
): Piece[] {
  const pieces: Piece[] = [];
  const isConcrete = a.shape.material === 'concrete' && b.shape.material === 'concrete';
  if (craft === 'cast' && !isConcrete) {
    // Along the face of the concrete, around what goes into it.
    const [one, other] = a.shape.material === 'concrete' ? [b, a] : [a, b];
    const { grain, members, place } = one;
    const twinAbout = middleOf(place);
    const front = place.front + COLLAR.reach;
    return seamsIn(other.shape, one.shape, joint.region, []).map((seam) => {
      const area = areaOf(strip(seam, -COLLAR.high, 0.01, COLLAR.reach));
      return {
        surface: 'plate',
        area,
        back: twinAbout,
        front,
        chamfer: 0.004,
        grain,
        members,
        twinAbout,
      };
    });
  }
  if (craft === 'pinned') return b.shape.material === 'steel' ? eyeAround(a, b, guest) : [];
  if (craft === 'passing' || craft === 'housed') return [];

  const isLoose = craft === 'fitted';
  const gap = joint.joint.type === 'glued' ? LINE.glue : LINE.slide;
  const near = nearby(a.areas, joint.region);
  const left = without(b.areas, isLoose ? grown(near, gap) : near);
  // One that would be gone lies in the other instead.
  if (sizeOf(left) > 0.02 * sizeOf(b.areas)) b.areas = left;
  else a.areas = without(a.areas, isLoose ? grown(b.areas, gap) : b.areas);

  if (craft === 'cast') {
    const smooth = grown([joint.region], 0.01);
    for (const one of [a, b]) one.smooth.push(...smooth);
  }
  if (isLoose && joint.joint.type === 'glued') {
    const { back, front } = a.place;
    const depth = Math.min(front, b.place.front) - 0.01;
    for (const seam of seams) {
      const area = areaOf(strip(seam, -LINE.glue - 0.002, 0.002));
      const { grain, members } = b;
      const twinAbout = middleOf(b.place);
      pieces.push({
        surface: 'glue',
        area,
        back: (back + front) / 2,
        front: depth,
        grain,
        members,
        twinAbout,
      });
    }
  }
  if (craft === 'glued up') {
    for (const seam of seams) {
      // Between two that both end there is only room for a cut.
      const fingers = host.ends ? null : fingersAlong(seam, guest);
      if (!fingers) continue;
      a.areas = without(a.areas, [fingers.area]);
      b.areas = joined([...b.areas, fingers.area]);
      const line = lineAlong(fingers.edge, LINE.cut);
      const half = Math.min(depthOf(a.place), depthOf(b.place));
      const smooth = grown([fingers.area], 0.01);
      for (const one of [a, b]) {
        one.cuts.push({ areas: [line], from: half - LINE.deep, to: half });
        one.smooth.push(...smooth);
      }
      const { grain, members, place } = b;
      const front = middleOf(place) + half - LINE.deep + 0.001;
      const twinAbout = middleOf(place);
      pieces.push({
        surface: 'gap',
        area: line,
        back: twinAbout,
        front,
        faceOnly: true,
        grain,
        members,
        twinAbout,
      });
    }
  }
  if (craft === 'welded') {
    const z = Math.max(webOf(a.place), webOf(b.place)) + 0.006;
    const common = {
      back: middleOf(a.place),
      grain: a.grain,
      members: a.members,
      twinAbout: middleOf(a.place),
    };
    for (const seam of seams) {
      const area = lineAlong(seam, WELD.wide);
      const chamfer = 0.4 * WELD.high;
      pieces.push({ ...common, surface: 'weld', area, front: z + WELD.high, chamfer });
      for (const area of cornersAt(seam, guest, a.shape, members)) {
        pieces.push({ ...common, surface: 'steel', area, front: z });
      }
    }
  }
  return pieces;
}

/** A plate around a pin that goes through steel. */
function eyeAround(a: Workpiece, b: Workpiece, guest: Meeting['guest']): Piece[] {
  const [pin] = a.shape.axis;
  if (!pin) return [];
  const radius = Math.min(guest.on.height / 2 - 0.02, (EYE * pin.height) / 2);
  if (radius <= 0.6 * pin.height) return [];
  const holes = a.shape.areas.map(({ outline }) => outline);
  const { place, grain, members } = b;
  return [
    {
      surface: 'plate',
      area: { outline: disc(pin.position, radius), holes },
      back: middleOf(place),
      front: place.front + PLATE.thickness / 2,
      chamfer: PLATE.chamfer,
      grain,
      members,
    },
  ];
}

/** The parts of areas that are close to a joint, so that nothing is cut elsewhere. */
function nearby(areas: readonly MemberArea[], { outline }: MemberArea): MemberArea[] {
  const points = pointsOf(outline);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, right] = [Math.min(...xs) - 0.05, Math.max(...xs) + 0.05];
  const [low, high] = [Math.min(...ys) - 0.05, Math.max(...ys) + 0.05];
  const box = [
    { x: left, y: low },
    { x: right, y: low },
    { x: right, y: high },
    { x: left, y: high },
  ];
  return shared(areas, [areaOf(box)]);
}

const isMetal = ({ material }: MemberShape) => material === 'steel' || material === 'cable';

/** Those that are one solid with a member somewhere, so that it may be made of their material there. */
function mergedWith(member: number, meetings: readonly Meeting[]): number[] {
  const others = meetings
    .filter(({ joint }) => joint.joint.type === 'merged')
    .flatMap(({ host: a, guest: b }) =>
      a.member === member ? [b.member] : b.member === member ? [a.member] : [],
    );
  return [...new Set(others)];
}

/** The steel that a steel member ends at, and is joined to without a flange between them. */
function endsOf(
  member: number,
  members: readonly MemberShape[],
  meetings: readonly Meeting[],
): MemberArea[] {
  return meetings.flatMap(({ craft, host, guest }) => {
    if (guest.member !== member || (craft !== 'plated' && craft !== 'welded')) return [];
    const other = members[host.member];
    return other?.material === 'steel' ? grown(other.areas, 0.002) : [];
  });
}

/** What lies between the two sides under a road. Each side has one half of it. */
function deck({ shape, place, grain, members }: Workpiece): Piece[] {
  if (shape.material === 'concrete') return [];
  const { plates, beams } = deckBetween(shape);
  // A road on ropes has planks between them.
  const surface = shape.material === 'cable' ? 'timber' : shape.material;
  const common = { surface, back: 0, front: place.back + 0.02, grain, members } as const;
  return [...plates, ...beams].map((area) => ({ ...common, area }));
}

import type { JointShape, MemberArea, MemberShape, Point } from '../../engine';
import { grainOf } from '../grain';
import type { Place } from '../layout';
import { isSoft } from '../materials';
import { boxOf, grown, shared, sizeOf, without } from './areas';
import type { Piece, Surface } from './pieces';
import { add, along, areaOf, isIn, left, length, mix, unit } from './plane';
import { carve, type Workpiece } from './workpiece';

/** PLACEHOLDER (#219): sizes chosen by eye, in metres. */
const CHAMFER = 0.035;
/** The steel that lines the seat of a bolted member. */
const SHOE = { thickness: 0.045, recess: 0.03 };
/** Members as deep as the ground stand out from it by this much, so that the two never flicker. */
const BEHIND = 0.006;
/** Room for the grout around a member that is glued in, and how far its face lies inside. */
const GROUT = { room: 0.07, recess: 0.02 };
/** The gap around a member that slides, and the bearings in it. */
const BEARING = { room: 0.07, long: 0.5, plate: 0.02, inset: 0.05 };
/** Around what passes the ground without touching. */
const PASSING = 0.09;
/** The sleeve that holds a cable. */
const SOCKET = { room: 0.06, reach: 0.18 };
/** The line where a member ends at ground that keeps the space. */
const END = 0.03;
/** Anchor bolts stand on the shoe, in front of the member. */
const BOLT = {
  spacing: 0.75,
  shortest: 0.3,
  /** Half the width along the shoe, and from where to where it stands on it. */
  parts: [
    { half: 0.085, from: -0.005, to: 0.016 },
    { half: 0.055, from: 0.016, to: 0.07 },
    { half: 0.026, from: 0.07, to: 0.12 },
  ],
};
/** A turn sharper than this parts an edge in two, in radians. */
const CORNER = 0.4;

/** What a member takes with it into the ground. */
interface Seated {
  readonly shape: MemberShape;
  readonly place: Place;
}

/**
 * The hard ground on the near side, cut to fit what is joined to it, with all that is fixed to it. It
 * stays there in a test unless it cracks, so that a member that comes off leaves its seat empty. For
 * looks only.
 */
export function groundwork(
  anchors: readonly MemberShape[],
  members: readonly MemberShape[],
  places: readonly Place[],
  joints: readonly JointShape[],
  roomFront: number,
): Piece[] {
  const front = roomFront - BEHIND;
  return anchors.flatMap((anchor, index) => {
    // Soil moves, so it is drawn elsewhere.
    if (isSoft(anchor.material)) return [];
    const ground: Workpiece = {
      shape: anchor,
      place: { back: 0, front },
      grain: grainOf(anchor.axis),
      members: [index],
      areas: anchor.areas,
      cuts: [],
      holes: [],
      overhangs: [],
      // One, because a solid would be made in two halves, with an edge between them once it is whole.
      planks: [{ back: 0, front }],
      smooth: [],
    };
    const fixed = joints.flatMap((joint) => {
      const seated = seatedIn(joint, index, members, places);
      if (!seated || isUsedUp(anchor, joint)) return [];
      // Others that go through the same seat have to show, and are held on their own.
      const others = members
        .filter((other) => other !== seated.shape)
        .flatMap(({ areas }) => areas)
        .filter((area) => isClose(area, joint.region, SOCKET.reach + SOCKET.room));
      return seatFor(joint, seated, ground, others).flatMap((piece) =>
        without(
          [piece.area],
          others.filter((area) => isClose(area, piece.area)),
        ).map((area) => ({ ...piece, area })),
      );
    });
    const surface = anchor.material === 'rock' ? 'rock' : 'ground';
    return [...carve(ground, { surface, chamfer: CHAMFER }), ...fixed];
  });
}

/** What members leave to the ground, and where they run on into it, each with the member's index. */
export function groundIn(
  joints: readonly JointShape[],
): { member: number; gone: MemberArea[]; smooth: MemberArea[] }[] {
  return joints.flatMap(({ between, joint, kept, region }) => {
    const part = between.find((part) => 'member' in part);
    if (!part || !between.some((part) => 'anchor' in part)) return [];
    const isCut = 'kept' in joint && 'anchor' in kept;
    return {
      member: part.member,
      gone: isCut ? grown([region], END) : [],
      smooth: joint.type === 'merged' ? grown([region], 0.01) : [],
    };
  });
}

function seatedIn(
  { between }: JointShape,
  anchor: number,
  members: readonly MemberShape[],
  places: readonly Place[],
): Seated | null {
  if (!between.some((part) => 'anchor' in part && part.anchor === anchor)) return null;
  const part = between.find((part) => 'member' in part);
  const [shape, place] = part ? [members[part.member], places[part.member]] : [];
  return shape && place ? { shape, place } : null;
}

/** Whether what surrounds one comes near to what surrounds the other. */
function isClose(one: MemberArea, other: MemberArea, near = 0): boolean {
  const [a, b] = [boxOf(one), boxOf(other)];
  return a[0] < b[2] + near && b[0] < a[2] + near && a[1] < b[3] + near && b[1] < a[3] + near;
}

/** Whether hardly any ground would be left, because it lies in the member. */
const isUsedUp = ({ areas }: MemberShape, { region }: JointShape) =>
  sizeOf(without(areas, [region])) < 0.02 * sizeOf(areas);

/** Cuts the seat of a member, and returns what holds it there. */
function seatFor(
  joint: JointShape,
  seated: Seated,
  ground: Workpiece,
  others: readonly MemberArea[],
): Piece[] {
  const { region, kept } = joint;
  const { shape, place } = seated;
  const { front } = ground.place;
  const { type } = joint.joint;
  /** Takes out room around the member, up to the front of the ground unless told otherwise. */
  const cut = (room: number, to = front) => {
    const areas = grown([region], room);
    ground.holes.push({ areas, back: Math.max(0, place.back - room), front: to });
    return areas;
  };
  const pieceOf =
    (surface: Surface, back: number, to: number, chamfer = 0) =>
    (area: MemberArea): Piece => ({
      surface,
      area,
      back: Math.max(0, back),
      front: to,
      chamfer,
      grain: ground.grain,
      members: ground.members,
    });

  if (type === 'separate') {
    cut(PASSING);
    return [];
  }
  if (type === 'merged') {
    ground.holes.push({ areas: [region], back: Math.max(0, place.back), front: place.front });
    ground.smooth.push(...grown([region], 0.01));
    return [];
  }
  if ('anchor' in kept) {
    // The member ends at the face of the ground.
    const seam = without(shared(grown([region], END), shape.areas), ground.areas);
    return seam.map(
      pieceOf(
        type === 'slide' ? 'pad' : 'grout',
        place.back && place.back + 0.01,
        place.front - 0.01,
      ),
    );
  }
  if (shape.material === 'cable' && type !== 'glued') {
    const { room, reach } = SOCKET;
    const to = Math.min(front, place.front + room);
    cut(room, to);
    const sleeve = shared(grown(shape.areas, room), grown(ground.areas, reach));
    const around = shared(sleeve, grown([region], reach + room));
    return around.map(pieceOf(type === 'slide' ? 'pad' : 'plate', place.back - room, to, 0.012));
  }
  if (type === 'glued') {
    const { room, recess } = GROUT;
    // Where there would be next to nothing in front of it, the pocket is open there.
    const isOpen = place.front + room > front - room;
    const areas = cut(room, isOpen ? front : place.front + room);
    const inside = shared(areas, grown(ground.areas, -recess));
    const to = isOpen ? front - recess : place.front + room;
    return inside.map(pieceOf('grout', place.back - room, to));
  }
  if (type === 'slide') {
    const { room, plate, inset } = BEARING;
    cut(room);
    return bearingsOf(joint).flatMap(({ from, to, up }) => {
      const layer = (low: number, high: number) =>
        areaOf([add(from, up, low), add(to, up, low), add(to, up, high), add(from, up, high)]);
      const [back, end] = [place.back - 0.02, front - inset];
      return [
        pieceOf('plate', back, end, 0.004)(layer(-room, plate - room)),
        pieceOf('pad', back, end - 0.02, 0.006)(layer(plate - room, 0)),
      ];
    });
  }
  const { thickness, recess } = SHOE;
  const lined = shared(cut(thickness), ground.areas);
  const shoe = without(lined, [region]).map(
    pieceOf('iron', place.back - thickness, front - recess, 0.006),
  );
  return [...shoe, ...anchorBolts(joint, others, place.front, front - recess, pieceOf)];
}

/** Nuts on the shoe, in the room between the face of the member and the front of the shoe. */
function anchorBolts(
  joint: JointShape,
  others: readonly MemberArea[],
  back: number,
  front: number,
  pieceOf: (
    surface: Surface,
    back: number,
    front: number,
    chamfer?: number,
  ) => (a: MemberArea) => Piece,
): Piece[] {
  const room = front - back;
  // A member as deep as the ground covers its own bolts.
  if (room < 0.06) return [];
  const middle = back + room / 2;
  return runsOf(joint).flatMap(({ points, size }) => {
    if (size < BOLT.shortest) return [];
    const count = Math.max(1, Math.round(size / BOLT.spacing));
    return Array.from({ length: count }, (_, i) => (i + 0.5) / count).flatMap((share) => {
      const [at, next] = [along(points, share), along(points, share + 1e-3)];
      const way = unit({ x: next.x - at.x, y: next.y - at.y });
      const up = inwardsAt(at, way, joint.region);
      // Only whole ones, so none where another member is in the way.
      const reach = BOLT.parts[0]?.half ?? 0;
      const corners = [-reach, reach].flatMap((t) => {
        const foot = add(at, way, t);
        return [foot, add(foot, up, 0.12)];
      });
      if (others.some((area) => corners.some((corner) => isIn(corner, area)))) return [];
      return BOLT.parts.map(({ half, from, to }) => {
        const corner = (t: number, by: number) => add(add(at, way, t * half), up, by);
        const area = areaOf([corner(-1, from), corner(1, from), corner(1, to), corner(-1, to)]);
        const deep = Math.min(half, room / 2 - 0.004);
        return pieceOf('bolt', middle - deep, middle + deep, 0.004)(area);
      });
    });
  });
}

/** Where a member that slides rests: near both ends of each edge that faces down. */
function bearingsOf(joint: JointShape): { from: Point; to: Point; up: Point }[] {
  return runsOf(joint).flatMap(({ points, size }) => {
    const [a, b] = [points[0], points.at(-1)];
    if (!a || !b || size < 0.1) return [];
    const long = Math.min(BEARING.long, 0.4 * size) / size;
    return [
      [0.06, 0.06 + long],
      [0.94 - long, 0.94],
    ].flatMap(([start = 0, end = 0]) => {
      const [from, to] = [along(points, start), along(points, end)];
      const up = inwardsAt(
        mix(from, to, 0.5),
        unit({ x: to.x - from.x, y: to.y - from.y }),
        joint.region,
      );
      return up.y > 0.3 ? [{ from, to, up }] : [];
    });
  });
}

/** Across an edge, towards the member. */
function inwardsAt(at: Point, way: Point, region: MemberArea): Point {
  const up = left(way);
  return isIn(add(at, up, 0.01), region) ? up : { x: -up.x, y: -up.y };
}

/** The edge of a joint as lines without sharp corners. */
function runsOf({ edge }: JointShape): { points: Point[]; size: number }[] {
  const runs: Point[][] = [];
  const turns = (a: Point, b: Point, c: Point) => {
    const [one, two] = [unit({ x: b.x - a.x, y: b.y - a.y }), unit({ x: c.x - b.x, y: c.y - b.y })];
    return Math.acos(Math.min(1, one.x * two.x + one.y * two.y)) > CORNER;
  };
  for (let i = 0; i + 3 < edge.length; i += 4) {
    const [ax = 0, ay = 0, bx = 0, by = 0] = [edge[i], edge[i + 1], edge[i + 2], edge[i + 3]];
    const [a, b] = [
      { x: ax, y: ay },
      { x: bx, y: by },
    ];
    if (length({ x: bx - ax, y: by - ay }) < 1e-6) continue;
    const run = runs.at(-1);
    const [before, end] = [run?.at(-2), run?.at(-1)];
    const goesOn =
      before && end && length({ x: end.x - ax, y: end.y - ay }) < 1e-6 && !turns(before, end, b);
    if (run && goesOn) run.push(b);
    else runs.push([a, b]);
  }
  return runs.map((points) => ({
    points,
    size: points.reduce((sum, p, i) => {
      const last = points[i - 1] ?? p;
      return sum + length({ x: p.x - last.x, y: p.y - last.y });
    }, 0),
  }));
}

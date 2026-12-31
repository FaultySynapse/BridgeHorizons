import type { MemberArea, MemberShape, Point } from '../../engine';
import type { Meeting, Role } from './meetings';
import {
  add,
  areaOf,
  centreOf,
  cross,
  hasRoom,
  hull,
  isOn,
  left,
  length,
  minus,
  pointsOf,
} from './plane';

/** PLACEHOLDER (#159): sizes chosen by eye, in metres. They say nothing about strength. */
const BOLT_SPACING = 0.19;
const BOLT_EDGE = 0.075;
/** Room between a plate and the edges of what it is on. */
const MARGIN = 0.03;

/** How far a plate reaches along a member, past what it meets. */
const armOf = ({ on }: Role) => Math.max(0.3, 0.55 * on.height);

/** Puts joints together that are so close that their plates would overlap. */
export function clusters(meetings: readonly Meeting[]): Meeting[][] {
  const groups: Meeting[][] = [];
  for (const meeting of meetings) {
    const middle = middleOf(meeting);
    const near = groups.filter((group) =>
      group.some((other) => {
        const reach = Math.max(spreadOf(meeting), spreadOf(other));
        return length(minus(middle, middleOf(other))) < reach;
      }),
    );
    for (const group of near) groups.splice(groups.indexOf(group), 1);
    groups.push([...near.flat(), meeting]);
  }
  return groups;
}

/** How far away another joint has to be to get a plate of its own. */
const spreadOf = ({ host, guest }: Meeting) =>
  Math.max(1.1 * Math.max(host.on.height, guest.on.height), 2 * armOf(host) + guest.on.height);

const middleOf = ({ joint }: Meeting) => centreOf(pointsOf(joint.region.outline));

/** One plate over all that meet. It reaches a little along each of them. */
export function plateOver(roles: readonly Role[]): Point[] {
  return hull(
    roles.flatMap((role) => {
      const { axis, on, ends } = role;
      const reach = reachOf(role, roles) + armOf(role);
      // The joint itself counts too, or two that both end there would only have a plate beside it.
      const spots = ends ? [on.s - ends * reach, on.s] : [on.s - reach, on.s + reach];
      return spots.flatMap((s) => {
        const { at, way, height } = axis.at(Math.min(axis.length, Math.max(0, s)));
        const wide = height / 2 - MARGIN;
        return [add(at, left(way), wide), add(at, left(way), -wide)];
      });
    }),
  );
}

/** How far from the middle of a joint others still cover a member. */
function reachOf(role: Role, roles: readonly Role[]): number {
  const others = roles.filter(({ member }) => member !== role.member);
  const reaches = others.map(({ on }) => {
    const slant = Math.max(0.4, Math.abs(cross(on.way, role.on.way)));
    return on.height / 2 / slant;
  });
  return Math.max(0, ...reaches);
}

/** PLACEHOLDER (#159): iron straps on wood, next to the height of what they are on, and in metres. */
const STRAP = { wide: 0.42, reach: 0.75, end: 0.11, spacing: 0.24 };

/** A strap along each member from where they meet, and the bolts in it. */
export function strapsOver(
  roles: readonly Role[],
): { member: number; area: MemberArea; bolts: Point[] }[] {
  const seen = new Set<number>();
  return roles.flatMap((role) => {
    const { member, axis, on, ends } = role;
    if (seen.has(member)) return [];
    seen.add(member);
    const bare = reachOf(role, roles);
    // Shorter on a member that gets narrower, such as a triangle.
    const least = bare + 0.35;
    let far = Math.max(least, bare + STRAP.reach * on.height);
    const isNarrow = (s: number) => axis.at(s).height < on.height / 2;
    // Away from the joint. Where it ends in one, there is what it goes into.
    const ways = ends ? [-ends] : [-1, 1];
    while (far > least && ways.some((way) => isNarrow(on.s + way * far))) far -= 0.1;
    // Up to the middle of what it ends in, so that the straps meet.
    const main = roles.find((other) => other.member !== member && !other.ends) ?? role;
    const tip = ends ? on.s + ends * toLine(on, main.on) : 0;
    const low = Math.max(0, on.s - far);
    const high = Math.min(axis.length, on.s + far);
    const [from, to] = ends ? (ends > 0 ? [low, tip] : [tip, high]) : [low, high];
    const [a, b] = [axis.at(from), axis.at(to)];
    // As wide all along, also where the member gets narrower.
    const height = Math.min(on.height, ...ways.map((way) => (way < 0 ? a : b).height));
    const half = Math.min(0.13, (STRAP.wide * height) / 2);
    const sideOf = ({ at, way }: typeof a, by: number) => add(at, left(way), by);
    const middle = axis.at(on.s);
    const area = areaOf([
      sideOf(a, -half),
      sideOf(middle, -half),
      sideOf(b, -half),
      sideOf(b, half),
      sideOf(middle, half),
      sideOf(a, half),
    ]);
    const bolts: Point[] = [];
    for (const [end, inwards] of [
      [from, 1],
      [to, -1],
    ] as const) {
      if (ends && end === tip) continue;
      for (const k of [0, 1]) {
        const s = end + inwards * Math.min(1, on.height / 0.45) * (STRAP.end + k * STRAP.spacing);
        if (Math.abs(s - on.s) > 0.7 * bare) bolts.push(axis.at(s).at);
      }
    }
    return [{ member, area, bolts }];
  });
}

/** How far it is along a member to the middle line of another, forwards or back. */
function toLine(from: Role['on'], to: Role['on']): number {
  const slant = cross(from.way, to.way);
  if (Math.abs(slant) < 0.3) return 0;
  return Math.abs(cross(minus(to.at, from.at), to.way) / slant);
}

/** Rows of bolts along every member under a plate. */
export function boltsOn(plate: MemberArea, roles: readonly Role[]): Point[] {
  const spots: Point[] = [];
  const done = new Set<number>();
  for (const { member, axis, on } of roles) {
    if (done.has(member)) continue;
    done.add(member);
    const rows = on.height < 0.3 ? [0] : on.height < 0.75 ? [-0.27, 0.27] : [-0.32, 0, 0.32];
    const count = Math.ceil(length(sizeOf(plate)) / BOLT_SPACING);
    for (let k = -count; k <= count; k++) {
      const s = on.s + k * BOLT_SPACING;
      if (s < 0 || s > axis.length) continue;
      const { at, way, height } = axis.at(s);
      for (const row of rows) {
        const spot = add(at, left(way), row * height);
        const isFree = spots.every((other) => length(minus(spot, other)) > 0.65 * BOLT_SPACING);
        if (isFree && hasRoom(spot, plate, BOLT_EDGE)) spots.push(spot);
      }
    }
  }
  return spots;
}

function sizeOf({ outline }: MemberArea): Point {
  const points = pointsOf(outline);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) };
}

/** A plate across a member where it goes into concrete, seen from its edge. */
export function collarAt({ axis, on, ends }: Role, concrete: MemberShape): MemberArea | null {
  if (!ends) return null;
  for (let d = 0; d < axis.length; d += 0.02) {
    const { at, way, height } = axis.at(on.s - ends * d);
    if (isOn(at, concrete)) continue;
    const [thin, wide] = [0.03, height / 2 + 0.05];
    const corner = (u: number, v: number) => add(add(at, way, u * thin), left(way), v * wide);
    return areaOf([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
  }
  return null;
}

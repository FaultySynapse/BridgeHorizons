import type { MemberArea, Point } from '../../engine';
import type { Meeting, Role } from './meetings';
import { add, centreOf, cross, hasRoom, hull, left, length, minus, pointsOf } from './plane';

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

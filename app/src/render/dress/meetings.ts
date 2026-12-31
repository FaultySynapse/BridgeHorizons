import type { JointShape, MaterialId, MemberShape, Point } from '../../engine';
import { runsWithin } from '../axis-runs';
import type { Box } from './pieces';
import { type Axis, axisOf, centreOf, length, minus, type OnAxis, pointsOf } from './plane';

/** How a member takes part in a joint. The host runs on, and the guest goes into it. */
export interface Role {
  readonly member: number;
  readonly axis: Axis;
  /** The middle of the joint on it. */
  readonly on: OnAxis;
  /** If it ends in the joint, the way along the axis that leads to that end. */
  readonly ends: 1 | -1 | 0;
}

/** PLACEHOLDER (#159): how a joint is made, from its type and its materials. */
export type Craft =
  /** Merged wood: fingers of the guest are glued into the host. */
  | 'glued up'
  /** Bolted wood: iron straps along all that meet. */
  | 'strapped'
  /** Merged steel: cut to fit and welded, with one flange around it all. */
  | 'welded'
  /** Bolted steel, wood that ends at steel, or a cable and what it holds: plates over both sides. */
  | 'plated'
  /** Steel that goes into wood, or passes it: an opening with a plate around it. */
  | 'housed'
  /** Anything with concrete, which goes around it. */
  | 'cast'
  /** Glued or sliding: the guest is cut back to the host. */
  | 'fitted'
  /** A circle and what it goes through. */
  | 'pinned'
  /** No interaction. */
  | 'passing';

/** One place where two members meet, and how it is made. */
export interface Meeting {
  readonly joint: JointShape;
  readonly craft: Craft;
  readonly host: Role;
  readonly guest: Role;
}

/**
 * Decides how each joint between members is made, and who goes into whom. For looks only.
 *
 * A member that ends in a joint goes into one that runs on. Where that does not settle it, each
 * member does what it mostly does at its other joints, so that a bridge looks like one design.
 */
export function meetingsOf(
  members: readonly MemberShape[],
  joints: readonly JointShape[],
): Meeting[] {
  /** A member that is trimmed ends where its material does. */
  const axes = members.map(({ axis, areas }) => {
    const runs = runsWithin(axis, areas);
    return (runs.length > 0 ? runs : [axis]).map(axisOf);
  });
  /** How much more often each has been a guest than a host. */
  const leaning = members.map(() => 0);
  const settled: Meeting[] = [];
  const open: { joint: JointShape; a: Role; b: Role }[] = [];
  const settle = (joint: JointShape, host: Role, guest: Role) => {
    leaning[host.member] = (leaning[host.member] ?? 0) - 1;
    leaning[guest.member] = (leaning[guest.member] ?? 0) + 1;
    const [a, b] = [members[host.member], members[guest.member]];
    if (!a || !b) return;
    const isPin = host.axis.length === 0;
    const craft = isPin ? 'pinned' : craftOf(joint, a.material, b.material, guest.ends !== 0);
    settled.push({ joint, craft, host, guest });
  };
  for (const joint of joints) {
    const [p, q] = joint.between;
    if (!('member' in p) || !('member' in q)) continue;
    const middle = centreOf(pointsOf(joint.region.outline));
    const one = nearestOf(axes[p.member] ?? [], middle);
    const two = nearestOf(axes[q.member] ?? [], middle);
    if (!one || !two) continue;
    const a = roleOf(p.member, one, joint, middle);
    const b = roleOf(q.member, two, joint, middle);
    if (!one.length) settle(joint, a, b);
    else if (!two.length) settle(joint, b, a);
    else if ('kept' in joint.joint) {
      const kept = 'member' in joint.kept ? joint.kept.member : -1;
      if (kept === a.member) settle(joint, a, b);
      else settle(joint, b, a);
    } else if (a.ends && !b.ends) settle(joint, b, a);
    else if (b.ends && !a.ends) settle(joint, a, b);
    else open.push({ joint, a, b });
  }
  for (const { joint, a, b } of open) {
    const steep = ({ on }: Role) => Math.abs(on.way.y);
    const by = [
      (leaning[a.member] ?? 0) - (leaning[b.member] ?? 0),
      b.on.height - a.on.height,
      steep(a) - steep(b),
    ];
    const lean = by.find((difference) => Math.abs(difference) > 1e-3) ?? 1;
    if (lean > 0) settle(joint, b, a);
    else settle(joint, a, b);
  }
  return settled;
}

/** Around where each member is cut back, also by the ground. */
export function cutBackIn(joints: readonly JointShape[]): Map<number, Box[]> {
  const found = new Map<number, Box[]>();
  for (const { joint, between, kept, region } of joints) {
    if (!('kept' in joint)) continue;
    for (const part of between) {
      if (!('member' in part) || ('member' in kept && kept.member === part.member)) continue;
      const points = pointsOf(region.outline);
      const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
      found.set(part.member, [...(found.get(part.member) ?? []), box]);
    }
  }
  return found;
}

function nearestOf(axes: readonly Axis[], to: Point): Axis | undefined {
  const farOf = (axis: Axis) => length(minus(axis.nearest(to).at, to));
  return axes.reduce<Axis | undefined>(
    (best, axis) => (best && farOf(best) <= farOf(axis) ? best : axis),
    undefined,
  );
}

function roleOf(member: number, axis: Axis, joint: JointShape, middle: Point): Role {
  const on = axis.nearest(middle);
  const reach = Math.max(
    ...pointsOf(joint.region.outline).map((point) => Math.abs(axis.nearest(point).s - on.s)),
  );
  const isNear = (s: number) =>
    Math.abs(on.s - s) <= Math.max(reach, on.height / 2) + 0.05 &&
    length(minus(axis.at(s).at, on.at)) <= reach + on.height;
  const ends = isNear(axis.length) ? 1 : isNear(0) ? -1 : 0;
  return { member, axis, on, ends };
}

function craftOf(
  { joint: { type } }: JointShape,
  host: MaterialId,
  guest: MaterialId,
  isEnd: boolean,
): Craft {
  if (type === 'separate') return 'passing';
  if (type === 'glued' || type === 'slide') return 'fitted';
  if (host === 'concrete' || guest === 'concrete') return 'cast';
  if (host === 'cable' || guest === 'cable') return 'plated';
  if (host !== guest) return guest === 'timber' && isEnd ? 'plated' : 'housed';
  if (host === 'timber') return type === 'merged' ? 'glued up' : 'strapped';
  return type === 'bolted' ? 'plated' : 'welded';
}

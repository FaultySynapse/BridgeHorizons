import type { JointSetting, Member, PartId, Point, Structure } from '../engine';
import { rounded } from './adjust';
import { type Design, NOTHING_IN_HAND } from './design';
import { withoutLast } from './pattern-edits';

// Members that are repeated along a line. The copies are the last members of the structure, and can
// change as a whole until the player is done with them, like a pattern.

export interface Copies {
  /** Indices of the members that are repeated. */
  readonly originals: readonly number[];
  /** From each to the next. */
  readonly step: Point;
  /** How often each is repeated. */
  readonly count: number;
}

export interface CopyLimits {
  readonly mostTimes: number;
  /** Of all copies together. */
  readonly mostMembers: number;
}

/** Repeats members, each with the joints that the player chose for it. The same design if none move. */
export function addCopies(design: Design, copies: Copies): Design {
  const { originals, step, count } = copies;
  const { structure } = design;
  const found = originals.filter((index) => structure.members[index]);
  if (found.length === 0 || count < 1 || (step.x === 0 && step.y === 0)) return design;
  const times = Array.from({ length: count }, (_, i) => i + 1);
  const members = times.flatMap((time) =>
    found.flatMap((index) => {
      const member = structure.members[index];
      return member ? [movedMember(member, step, time)] : [];
    }),
  );
  const joints = times.flatMap((time) => {
    const first = structure.members.length + (time - 1) * found.length;
    const copyOf = (index: number) => {
      const place = found.indexOf(index);
      return place === -1 ? index : first + place;
    };
    return structure.joints
      .filter(({ between }) =>
        between.some((part) => 'member' in part && found.includes(part.member)),
      )
      .map((joint) => movedJoint(joint, copyOf, step, time));
  });
  return {
    ...NOTHING_IN_HAND,
    structure: {
      ...structure,
      members: [...structure.members, ...members],
      joints: [...structure.joints, ...joints],
    },
    copies: { ...copies, originals: found, size: members.length },
  };
}

/** Repeats the same members another number of times, while the copies are new. */
export function changeCopies(design: Design, count: number): Design {
  const { copies } = design;
  if (!copies || copies.count === count) return design;
  const { originals, step } = copies;
  const after = addCopies(withoutLast(design, copies.size), { originals, step, count });
  return after.copies ? after : design;
}

/** The nearest number of times that so many members can be repeated. */
export function fittingTimes(
  about: number,
  members: number,
  { mostTimes, mostMembers }: CopyLimits,
): number {
  return Math.max(1, Math.min(about, mostTimes, Math.floor(mostMembers / members)));
}

function moved({ x, y }: Point, step: Point, times: number): Point {
  return { x: rounded(x + times * step.x), y: rounded(y + times * step.y) };
}

function movedMember(member: Member, step: Point, times: number): Member {
  const stations = member.stations.map((station) => ({
    ...station,
    position: moved(station.position, step, times),
  }));
  return { ...member, stations };
}

/** The same joint for the copies. What is not copied, such as a deck under all of them, stays. */
function movedJoint(
  { between: [a, b], near, joint }: JointSetting,
  copyOf: (member: number) => number,
  step: Point,
  times: number,
): JointSetting {
  const partOf = (part: PartId): PartId =>
    'member' in part ? { member: copyOf(part.member) } : part;
  const kept = 'kept' in joint && joint.kept ? { kept: partOf(joint.kept) } : {};
  return {
    between: [partOf(a), partOf(b)],
    near: moved(near, step, times),
    joint: { ...joint, ...kept },
  };
}

/** The indices of those members that are still part of a structure. */
export function indicesOf(structure: Structure, members: readonly Member[]): number[] {
  return members.map((member) => structure.members.indexOf(member)).filter((index) => index >= 0);
}

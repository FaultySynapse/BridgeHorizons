import type { JointSetting, PartId } from '../engine';

/** Follows members to their new indices, and drops the choices for joints of those that are gone. */
export function renumberJoints(
  joints: JointSetting[],
  newIndex: (member: number) => number | null,
): JointSetting[] {
  const renumber = (part: PartId): PartId | null => {
    if (!('member' in part)) return part;
    const member = newIndex(part.member);
    return member === null ? null : { member };
  };
  return joints.flatMap((joint) => {
    const [a, b] = [renumber(joint.between[0]), renumber(joint.between[1])];
    return a && b ? [{ ...joint, between: [a, b] }] : [];
  });
}

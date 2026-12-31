import type { JointSetting, JointShape, JointType, PartId } from '../engine';
import { type Design, type JointPlace, NOTHING_IN_HAND, samePoint, select } from './design';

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
    if (!a || !b) return [];
    const { joint: type } = joint;
    const kept = 'kept' in type && type.kept ? renumber(type.kept) : null;
    return [{ ...joint, between: [a, b], joint: 'kept' in type ? { ...type, kept } : type }];
  });
}

/** Selects these joints and nothing else. */
export function selectJoints(design: Design, places: readonly JointPlace[]): Design {
  const { draft, joints, structure } = design;
  if (draft) return design;
  if (places.length === 0) return select(design, null);
  const isSame = places.length === joints.length && places.every((place) => has(joints, place));
  if (isSame) return design;
  return {
    ...NOTHING_IN_HAND,
    structure,
    joints: places.map(({ between, near }) => ({ between, near })),
  };
}

/**
 * The selected joints among those of the design. An edit undone or redone can have moved one, so
 * this takes the nearest of the same parts.
 */
export function selectedJoints({ joints }: Design, all: readonly JointShape[]): JointShape[] {
  const found = new Set(joints.map((joint) => nearestJoint(joint, all)));
  return all.filter((joint) => found.has(joint));
}

function nearestJoint(place: JointPlace, all: readonly JointShape[]): JointShape | null {
  const distance = ({ near }: JointShape) =>
    Math.hypot(near.x - place.near.x, near.y - place.near.y);
  return all
    .filter(({ between }) => sameParts(between, place.between))
    .reduce<JointShape | null>(
      (best, other) => (best && distance(best) <= distance(other) ? best : other),
      null,
    );
}

/** The player's choice for a joint, or null. */
export function choiceFor({ structure }: Design, joint: JointPlace): JointType | null {
  return structure.joints.find((setting) => sameJoint(setting, joint))?.joint ?? null;
}

/** Chooses how a joint holds. */
export function setJoint(design: Design, { between, near }: JointPlace, joint: JointType): Design {
  const { structure } = design;
  const index = structure.joints.findIndex((setting) => sameJoint(setting, { between, near }));
  const old = structure.joints[index];
  if (old && sameType(old.joint, joint)) return design;
  const setting: JointSetting = { between: [...between], near, joint };
  const joints = old ? structure.joints.with(index, setting) : [...structure.joints, setting];
  return { ...design, structure: { ...structure, joints } };
}

/** Gives all of these joints that can have it this type. The others stay as they are. */
export function setJointTypes(
  design: Design,
  joints: readonly JointShape[],
  type: JointType['type'],
): Design {
  return joints.reduce((before, joint) => {
    const choice = joint.choices.find((choice) => choice.type === type);
    return choice ? setJoint(before, joint, chosen(joint, choice)) : before;
  }, design);
}

/** Lets the other part keep the shared space, in all of these joints where only one does. */
export function swapKept(design: Design, joints: readonly JointShape[]): Design {
  return joints.reduce(
    (before, joint) =>
      'kept' in joint.joint
        ? setJoint(before, joint, { ...joint.joint, kept: notKept(joint) })
        : before,
    design,
  );
}

/**
 * One of the joint's choices, with what the player sees now written down. Else which of two alike is
 * kept could change with their order. What is bolted to the ground says nothing about it: there the
 * member always seems kept, because it sits in the ground.
 */
export function chosen({ between, joint, kept }: JointShape, choice: JointType): JointType {
  const isBoltedDown = joint.type === 'bolted' && between.some((part) => 'anchor' in part);
  return 'kept' in choice && !isBoltedDown ? { ...choice, kept: choice.kept ?? kept } : choice;
}

/** The other part of a joint than the one that keeps the shared space. */
export function notKept({ between: [a, b], kept }: JointShape): PartId {
  return samePart(a, kept) ? b : a;
}

function sameType(a: JointType, b: JointType): boolean {
  if (a.type !== b.type) return false;
  const [keptByA, keptByB] = [a, b].map((joint) => ('kept' in joint ? joint.kept : null));
  return keptByA && keptByB ? samePart(keptByA, keptByB) : keptByA === keptByB;
}

function has(joints: readonly JointPlace[], place: JointPlace): boolean {
  return joints.some((joint) => sameJoint(joint, place));
}

function sameJoint(a: JointPlace, b: JointPlace): boolean {
  return samePoint(a.near, b.near) && sameParts(a.between, b.between);
}

/** In either order, as in the core. */
function sameParts([a, b]: JointPlace['between'], [c, d]: JointPlace['between']): boolean {
  return (samePart(a, c) && samePart(b, d)) || (samePart(a, d) && samePart(b, c));
}

function samePart(a: PartId, b: PartId): boolean {
  if ('member' in a) return 'member' in b && a.member === b.member;
  return 'anchor' in b && a.anchor === b.anchor;
}

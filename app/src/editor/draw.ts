import type { MaterialId, Member, Point } from '../engine';
import { removeMember, restyle } from './adjust';
import { type Design, type MemberStyle, samePoint } from './design';
import { placementOn, sideOf } from './sides';

// Edits for drawing a new member.

/** Places the start of a new member. One that was drawn before this counts as done. */
export function startMember(design: Design, style: MemberStyle, start: Point): Design {
  const { material, curve, side } = style;
  const draft = { material, curve, side, start };
  return { ...design, draft, selection: null, isNew: false, joint: null, pattern: null };
}

/** The member between two places, or null if they are the same. */
export function memberBetween(
  { material, curve, side }: MemberStyle,
  start: Point,
  end: Point,
  height: number,
): Member | null {
  if (samePoint(start, end)) return null;
  const stations = [start, end].map((position) => ({ position, height }));
  return { material, curve, stations, placement: placementOn(side, start, end) };
}

/** Adds a new member and selects it, so that the player can shape it before going on. */
export function addNewMember(design: Design, member: Member): Design {
  return { ...addMember(design, member), isNew: true, pickedSide: sideOf(member) };
}

/** Adds a member that needs nothing more, and selects it. */
export function addMember({ structure }: Design, member: Member): Design {
  return {
    structure: { ...structure, members: [...structure.members, member] },
    draft: null,
    selection: { member: structure.members.length, point: null },
    isNew: false,
    joint: null,
    pattern: null,
  };
}

/** The player is done with drawing the new member. It stays selected. */
export function confirmMember(design: Design): Design {
  return design.isNew ? { ...design, isNew: false } : design;
}

/** Takes back the new member, or the start of one. */
export function dropMember(design: Design): Design {
  return design.isNew ? removeMember(design) : dropDraft(design);
}

export function dropDraft(design: Design): Design {
  return design.draft ? { ...design, draft: null } : design;
}

/** Changes what is being drawn. */
export function restyleNew(
  design: Design,
  style: Partial<MemberStyle>,
  heightOf: (material: MaterialId) => number,
): Design {
  const { draft, isNew } = design;
  if (isNew) {
    const restyled = restyle(design, style, heightOf);
    if (!style.side || style.side === restyled.pickedSide) return restyled;
    return { ...restyled, pickedSide: style.side };
  }
  if (!draft) return design;
  const { material, curve, side } = { ...draft, ...style };
  if (draft.material === material && draft.curve === curve && draft.side === side) return design;
  return { ...design, draft: { ...draft, material, curve, side } };
}

import type { Member, Point } from '../engine';
import { type Design, type MemberStyle, NOTHING_IN_HAND, samePoint } from './design';
import { placementOn } from './sides';

// Edits for drawing a new member.

/** Places the start of a new member. One that was drawn before this counts as done. */
export function startMember(design: Design, style: MemberStyle, start: Point): Design {
  const { material, curve, side } = style;
  const draft = { material, curve, side, start };
  return { ...NOTHING_IN_HAND, structure: design.structure, draft };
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

/** Adds a member and selects it, so that the player can shape it. */
export function addMember({ structure }: Design, member: Member): Design {
  return {
    ...NOTHING_IN_HAND,
    structure: { ...structure, members: [...structure.members, member] },
    selection: { member: structure.members.length, point: null },
  };
}

/** Takes back the start of a new member. */
export function dropDraft(design: Design): Design {
  return design.draft ? { ...design, draft: null } : design;
}

/** Changes what is being drawn. */
export function restyleDraft(design: Design, style: Partial<MemberStyle>): Design {
  const { draft } = design;
  if (!draft) return design;
  const { material, curve, side } = { ...draft, ...style };
  if (draft.material === material && draft.curve === curve && draft.side === side) return design;
  return { ...design, draft: { ...draft, material, curve, side } };
}

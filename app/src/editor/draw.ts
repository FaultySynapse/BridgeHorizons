import type { Member, Point } from '../engine';
import { type Design, isCircle, type MemberStyle, samePoint } from './design';

// Edits for drawing a new member.

export function beginMember(design: Design, { material, curve }: MemberStyle): Design {
  if (design.draft) return design;
  return { ...design, draft: { material, curve, stations: [] }, selection: null, joint: null };
}

/** Changes what the draft is made of, and its curve. */
export function restyleDraft(design: Design, { material, curve }: MemberStyle): Design {
  const { draft } = design;
  if (!draft || (draft.material === material && draft.curve === curve)) return design;
  return { ...design, draft: { ...draft, material, curve } };
}

/** Adds a point to the draft. Placing the last point twice finishes the member, as does one of a circle. */
export function placePoint(design: Design, position: Point, height: number): Design {
  const { draft } = design;
  if (!draft) return design;
  if (endsAt(draft, position)) return finishMember(design);
  const longer = { ...design, draft: extend(draft, position, height) };
  return isCircle(draft) ? finishMember(longer) : longer;
}

export function canFinish({ draft }: Design): boolean {
  return draft !== null && hasShape(draft);
}

/** Adds the draft to the structure and selects it, ready to be adjusted. */
export function finishMember(design: Design): Design {
  const { structure, draft } = design;
  if (!draft || !canFinish(design)) return design;
  return {
    structure: { ...structure, members: [...structure.members, draft] },
    draft: null,
    selection: { member: structure.members.length, point: null },
    joint: null,
  };
}

export function cancelMember(design: Design): Design {
  return design.draft ? { ...design, draft: null } : design;
}

/** The draft as it would look with a point at the cursor, or null if it has no shape yet. */
export function previewDraft(design: Design, cursor: Point | null, height: number): Member | null {
  const { draft } = design;
  if (!draft) return null;
  const preview = cursor && !endsAt(draft, cursor) ? extend(draft, cursor, height) : draft;
  return hasShape(preview) ? preview : null;
}

function hasShape(member: Member): boolean {
  return member.stations.length >= (isCircle(member) ? 1 : 2);
}

function extend(member: Member, position: Point, height: number): Member {
  return { ...member, stations: [...member.stations, { position, height }] };
}

function endsAt(member: Member, position: Point): boolean {
  const last = member.stations.at(-1);
  return last !== undefined && samePoint(last.position, position);
}

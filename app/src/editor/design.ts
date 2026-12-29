import type { MaterialId, Member, Point, Structure } from '../engine';

/** What the player is working on: finished members, and the one being drawn. */
export interface Design {
  readonly structure: Structure;
  /** Unlike a finished member, a draft may have fewer than two points. */
  readonly draft: Member | null;
}

export const EMPTY_DESIGN: Design = { structure: { members: [] }, draft: null };

// Each edit returns the same design when it does not apply, so that it leaves no undo step.

/** PLACEHOLDER: every member is straight until the player can pick a curve type (#4). */
export function beginMember(design: Design, material: MaterialId): Design {
  if (design.draft) return design;
  return { ...design, draft: { material, curve: 'straight', stations: [] } };
}

/** Adds a point to the draft. Placing the last point twice finishes the member. */
export function placePoint(design: Design, position: Point, height: number): Design {
  const { draft } = design;
  if (!draft) return design;
  if (endsAt(draft, position)) return finishMember(design);
  return { ...design, draft: extend(draft, position, height) };
}

export function canFinish({ draft }: Design): boolean {
  return draft !== null && draft.stations.length >= 2;
}

export function finishMember(design: Design): Design {
  const { structure, draft } = design;
  if (!draft || !canFinish(design)) return design;
  return { structure: { members: [...structure.members, draft] }, draft: null };
}

export function cancelMember(design: Design): Design {
  return design.draft ? { ...design, draft: null } : design;
}

/** The draft as it would look with a point at the cursor, or null if it has no shape yet. */
export function previewDraft(design: Design, cursor: Point | null, height: number): Member | null {
  const { draft } = design;
  if (!draft) return null;
  const preview = cursor && !endsAt(draft, cursor) ? extend(draft, cursor, height) : draft;
  return preview.stations.length >= 2 ? preview : null;
}

export function snapToGrid({ x, y }: Point, step: number): Point {
  // Adding zero turns -0 into 0.
  return { x: Math.round(x / step) * step + 0, y: Math.round(y / step) * step + 0 };
}

function extend(member: Member, position: Point, height: number): Member {
  return { ...member, stations: [...member.stations, { position, height }] };
}

function endsAt(member: Member, { x, y }: Point): boolean {
  const last = member.stations.at(-1)?.position;
  return last !== undefined && last.x === x && last.y === y;
}

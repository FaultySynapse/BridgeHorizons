import type { CurveType, MaterialId, Member, Point, Structure } from '../engine';

/** The member the player is adjusting, and perhaps one of its points. Both are indices. */
export interface Selection {
  readonly member: number;
  readonly point: number | null;
}

/** What the player is working on. At most one of `draft` and `selection` is set. */
export interface Design {
  readonly structure: Structure;
  /** The member being drawn. Unlike a finished member, it may have fewer than two points. */
  readonly draft: Member | null;
  readonly selection: Selection | null;
}

/** Returns the same design when it does not apply, so that it leaves no undo step. */
export type Edit = (design: Design) => Design;

export const EMPTY_DESIGN: Design = {
  structure: { members: [], joints: [] },
  draft: null,
  selection: null,
};

export function select(design: Design, selection: Selection | null): Design {
  const { draft, structure, selection: current } = design;
  if (draft || (selection && !structure.members[selection.member])) return design;
  if (current?.member === selection?.member && current?.point === selection?.point) return design;
  return { ...design, selection };
}

export function selectedMember({ structure, selection }: Design): Member | null {
  return (selection && structure.members[selection.member]) ?? null;
}

export function snapToGrid({ x, y }: Point, step: number): Point {
  // Adding zero turns -0 into 0.
  return { x: Math.round(x / step) * step + 0, y: Math.round(y / step) * step + 0 };
}

export function samePoint(a: Point | null | undefined, b: Point | null | undefined): boolean {
  return a?.x === b?.x && a?.y === b?.y;
}

export interface MemberStyle {
  readonly material: MaterialId;
  readonly curve: CurveType;
}

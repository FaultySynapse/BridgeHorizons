import type { CurveType, MaterialId, Member, PartId, Point, Structure } from '../engine';

/** The member the player is adjusting, and perhaps one of its points. Both are indices. */
export interface Selection {
  readonly member: number;
  readonly point: number | null;
}

/** A joint, named as in a `JointSetting`. */
export interface JointPlace {
  readonly between: readonly [PartId, PartId];
  readonly near: Point;
}

/** What the player is working on. At most one of `draft`, `selection` and `joint` is set. */
export interface Design {
  readonly structure: Structure;
  /** The member being drawn. Unlike a finished member, it may have fewer than two points. */
  readonly draft: Member | null;
  readonly selection: Selection | null;
  /** The joint the player is setting up. */
  readonly joint: JointPlace | null;
}

/** Returns the same design when it does not apply, so that it leaves no undo step. */
export type Edit = (design: Design) => Design;

export const EMPTY_DESIGN: Design = {
  structure: { members: [], joints: [] },
  draft: null,
  selection: null,
  joint: null,
};

/** Selects a member, or nothing at all. */
export function select(design: Design, selection: Selection | null): Design {
  const { draft, structure, selection: current } = design;
  if (draft || (selection && !structure.members[selection.member])) return design;
  if (!design.joint && current?.member === selection?.member && current?.point === selection?.point)
    return design;
  return { ...design, selection, joint: null };
}

export function selectedMember({ structure, selection }: Design): Member | null {
  return (selection && structure.members[selection.member]) ?? null;
}

export function isCircle(member: Member | null | undefined): boolean {
  return member?.curve === 'circle';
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

import type {
  CurveType,
  MaterialId,
  Member,
  PartId,
  Point,
  PresetShape,
  Structure,
} from '../engine';
import type { Copies } from './copies';
import type { Pattern } from './pattern';
import type { Side } from './sides';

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

export interface MemberStyle {
  readonly material: MaterialId;
  readonly curve: CurveType;
  /** Where its thickness lies. A ready-made shape has no sides, and ignores it. */
  readonly side: Side;
}

export interface Draft extends MemberStyle {
  readonly start: Point;
}

/** A pattern that was just made, and how many of the last members it consists of. */
export interface NewPattern extends Pattern {
  readonly size: number;
}

/** Copies that were just made, and how many of the last members they are. */
export interface NewCopies extends Copies {
  readonly size: number;
}

/** What the player is working on. Of all that can be null or empty, at most one is not. */
export interface Design {
  readonly structure: Structure;
  /** The start of a member that has no end yet. */
  readonly draft: Draft | null;
  readonly selection: Selection | null;
  /** Whether the selected member was only just drawn, and the player has not said that it is done. */
  readonly isNew: boolean;
  /**
   * The side that was picked for the new member. It can come to lie on another when it is turned over,
   * because it keeps its material on the same side of its line.
   */
  readonly pickedSide?: Side;
  /** The joints the player is setting up. */
  readonly joints: readonly JointPlace[];
  /** The indices of the members that the player selected to change together. */
  readonly group: readonly number[];
  /** The pattern that can still change as a whole. */
  readonly pattern: NewPattern | null;
  /** The copies that can still change as a whole. */
  readonly copies: NewCopies | null;
}

/** Returns the same design when it does not apply, so that it leaves no undo step. */
export type Edit = (design: Design) => Design;

export const NOTHING_IN_HAND: Omit<Design, 'structure'> = {
  draft: null,
  selection: null,
  isNew: false,
  joints: [],
  group: [],
  pattern: null,
  copies: null,
};

export const EMPTY_DESIGN: Design = {
  ...NOTHING_IN_HAND,
  structure: { members: [], joints: [] },
};

/** Selects a member, or nothing at all. A new member is done once it is no longer selected. */
export function select(design: Design, selection: Selection | null): Design {
  const { draft, structure, selection: current } = design;
  if (draft || (selection && !structure.members[selection.member])) return design;
  if (
    design.joints.length === 0 &&
    design.group.length === 0 &&
    !((design.pattern ?? design.copies) && selection) &&
    current?.member === selection?.member &&
    current?.point === selection?.point
  )
    return design;
  const isNew = design.isNew && selection?.member === current?.member;
  return { ...design, selection, isNew, joints: [], group: [], pattern: null, copies: null };
}

export function selectedMember({ structure, selection }: Design): Member | null {
  return (selection && structure.members[selection.member]) ?? null;
}

/** Changes something about the selected member. */
export function changeSelected(design: Design, changes: Partial<Member>): Design {
  const { selection, structure } = design;
  const member = selectedMember(design);
  if (!selection || !member) return design;
  const members = structure.members.with(selection.member, { ...member, ...changes });
  return { ...design, structure: { ...structure, members } };
}

export function isCircle(member: Member | null | undefined): boolean {
  return member?.curve === 'circle';
}

const PRESETS: Record<PresetShape, true> = {
  oval: true,
  triangle: true,
  hexagon: true,
  octagon: true,
};

/** Whether it is a shape with two ends. */
export function isPreset(member: Member | null | undefined): boolean {
  return member !== null && member !== undefined && member.curve in PRESETS;
}

/** Whether it is ready-made: a circle, or a shape with two ends. The others are paths. */
export function isShape(member: Member | null | undefined): boolean {
  return isCircle(member) || isPreset(member);
}

export function snapToGrid({ x, y }: Point, step: number): Point {
  // Adding zero turns -0 into 0.
  return { x: Math.round(x / step) * step + 0, y: Math.round(y / step) * step + 0 };
}

/** How far something moves for a drag from a button: only a share of it, in steps from where it was. */
export function fineMove({ x, y }: Point, share: number, step: number): Point {
  return snapToGrid({ x: x * share, y: y * share }, step);
}

export function samePoint(a: Point | null | undefined, b: Point | null | undefined): boolean {
  return a?.x === b?.x && a?.y === b?.y;
}

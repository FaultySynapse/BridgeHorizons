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
  joints: [],
  group: [],
  pattern: null,
  copies: null,
};

export const EMPTY_DESIGN: Design = {
  ...NOTHING_IN_HAND,
  structure: { members: [], joints: [] },
};

/** Puts another structure in place of the present one. Nothing of that stays in hand. */
export function buildAnew(design: Design, structure: Structure): Design {
  return design.structure === structure ? design : { ...NOTHING_IN_HAND, structure };
}

/** Selects a member, or nothing at all. */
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
  return { ...design, selection, joints: [], group: [], pattern: null, copies: null };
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

/** Without the rounding errors of decimal steps, which would count as a change. */
export function rounded(metres: number): number {
  return Number(metres.toFixed(6));
}

export function snapToGrid({ x, y }: Point, step: number): Point {
  // Decimal steps add up to slightly different numbers, and the same place has to be the same. Adding zero
  // turns -0 into 0.
  const snap = (at: number) => rounded(Math.round(at / step) * step) + 0;
  return { x: snap(x), y: snap(y) };
}

/** A place moved by this much. Rounded, so that it is the same as one that was snapped there. */
export function movedBy(at: Point, by: Point): Point {
  return { x: rounded(at.x + by.x) + 0, y: rounded(at.y + by.y) + 0 };
}

/** How far something moves for a drag from a button: only a share of it, in steps from where it was. */
export function fineMove({ x, y }: Point, share: number, step: number): Point {
  return snapToGrid({ x: x * share, y: y * share }, step);
}

export function samePoint(a: Point | null | undefined, b: Point | null | undefined): boolean {
  return a?.x === b?.x && a?.y === b?.y;
}

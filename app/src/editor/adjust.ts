import type { HeightProfile, MaterialId, Member, Point, Station } from '../engine';
import {
  changeSelected,
  type Design,
  isPreset,
  isShape,
  type MemberStyle,
  samePoint,
  selectedMember,
} from './design';
import { renumberJoints } from './joints';
import { endsOf, placementOn, sideOf } from './sides';
import { renumberTrims } from './trims';

// Edits for the selected member.

/** Moves the selected point. Two neighbouring points cannot share a place, so that does nothing. */
export function movePoint(design: Design, position: Point): Design {
  const point = design.selection?.point ?? null;
  const stations = selectedMember(design)?.stations;
  const moving = point === null ? undefined : stations?.[point];
  if (point === null || !stations || !moving) return design;
  const taken = [moving, stations[point - 1], stations[point + 1]];
  if (taken.some((station) => station && samePoint(station.position, position))) return design;
  return changeSelected(design, { stations: stations.with(point, { ...moving, position }) });
}

/** A point that the selected member could gain. */
export interface Addition {
  /** What its index would be. */
  readonly index: number;
  readonly station: Station;
}

/** Adds a point to the selected member and selects it. It cannot share a place with a neighbour. */
export function addPoint(design: Design, { index, station }: Addition): Design {
  const { selection } = design;
  const stations = selectedMember(design)?.stations;
  if (!selection || !stations) return design;
  const neighbours = [stations[index - 1], stations[index]];
  if (neighbours.some((other) => samePoint(other?.position, station.position))) return design;
  return {
    ...changeSelected(design, { stations: stations.toSpliced(index, 0, station) }),
    selection: { member: selection.member, point: index },
  };
}

/** Changes the height of the selected member at one of its points, or everywhere without one. */
export function changeHeight(
  design: Design,
  by: number,
  lowest: number,
  point: number | null = null,
): Design {
  const stations = selectedMember(design)?.stations;
  if (!stations) return design;
  const next = stations.map((station, index): Station => {
    if (point !== null && index !== point) return station;
    const height = Math.max(lowest, rounded(station.height + by));
    return height === station.height ? station : { ...station, height };
  });
  return next.every((station, index) => station === stations[index])
    ? design
    : changeSelected(design, { stations: next });
}

/** The lowest and highest that the selected member is at its points. */
export function selectedHeights(design: Design): [number, number] | null {
  const heights = selectedMember(design)?.stations.map(({ height }) => height);
  return heights?.length ? [Math.min(...heights), Math.max(...heights)] : null;
}

/** How thick members of a material are, in metres. */
export interface Thickness {
  /** Of a new member. */
  usual: number;
  /** What it goes up and down by. */
  step: number;
  lowest: number;
}

/** As much thicker or thinner as is usual for another material, on its steps and not below its least. */
export function convertThickness(height: number, from: Thickness, to: Thickness): number {
  const { usual, step, lowest } = to;
  // Rounded first, or halfway between two steps would fall to either side.
  const steps = Math.round(rounded((height * usual) / from.usual / step));
  return Math.max(lowest, rounded(steps * step));
}

/**
 * A path stays a path, a circle a circle, and any other shape can only become another such shape.
 * Members that follow a path get as much thicker or thinner as is usual for the new material, and can
 * change sides, which moves the material and not the points. Circles and preset shapes keep their
 * size.
 */
export function restyle(
  design: Design,
  style: Partial<MemberStyle>,
  thicknessOf: (material: MaterialId) => Thickness,
): Design {
  const member = selectedMember(design);
  if (!member) return design;
  const { material = member.material } = style;
  const asked = { ...member, curve: style.curve ?? member.curve };
  const fits = isPreset(asked) === isPreset(member) && isShape(asked) === isShape(member);
  const curve = fits ? asked.curve : member.curve;
  const isMoved = !isShape(member) && style.side !== undefined && style.side !== sideOf(member);
  if (member.material === material && member.curve === curve && !isMoved) return design;
  const changes: Partial<Member> = { material, curve };
  if (isMoved) changes.placement = placementOn(style.side, ...endsOf(member.stations));
  if (isShape(member) || material === member.material) return changeSelected(design, changes);
  const [from, to] = [thicknessOf(member.material), thicknessOf(material)];
  const stations = member.stations.map((station) => ({
    ...station,
    height: convertThickness(station.height, from, to),
  }));
  return changeSelected(design, { ...changes, stations });
}

/** Says whether vehicles drive on the selected member. */
export function setRoad(design: Design, road: boolean): Design {
  const member = selectedMember(design);
  if (!member || (member.road ?? false) === road) return design;
  return changeSelected(design, { road });
}

export type ProfileType = HeightProfile['type'];

/**
 * A profile to start tuning from. It keeps the member's greatest height, and makes the slender part
 * a share of that.
 */
export function profileFor(
  { stations }: Member,
  type: ProfileType,
  slenderShare: number,
  lowest: number,
): HeightProfile {
  const deep = Math.max(...stations.map(({ height }) => height));
  const slender = Math.max(lowest, deep * slenderShare);
  switch (type) {
    case 'constant':
      return { type, height: deep };
    case 'tapered':
      return { type, start: deep, end: slender };
    case 'arched':
      return { type, ends: deep, middle: slender };
  }
}

/** Swaps in a new version of a member, unless the member has changed or gone in the meantime. */
export function replaceMember(design: Design, before: Member, after: Member): Design {
  const { selection, structure } = design;
  const member = structure.members.indexOf(before);
  if (member === -1 || sameStations(before, after)) return design;
  return {
    ...design,
    structure: { ...structure, members: structure.members.with(member, after) },
    // The new version may have its points in other places.
    selection: selection?.member === member ? { member, point: null } : selection,
  };
}

/** A member keeps at least two points. */
export function canRemovePoint(design: Design): boolean {
  return removePoint(design) !== design;
}

export function removePoint(design: Design): Design {
  const { selection } = design;
  const stations = selectedMember(design)?.stations;
  if (!selection || selection.point === null || !stations?.[selection.point]) return design;
  const left = stations.filter((_, index) => index !== selection.point);
  // Removing a point can bring two others that share a place together. Keep one of them.
  const distinct = left.filter(
    ({ position }, index) => !samePoint(position, left[index - 1]?.position),
  );
  if (distinct.length < 2) return design;
  return {
    ...changeSelected(design, { stations: distinct }),
    selection: { member: selection.member, point: null },
  };
}

export function removeMember(design: Design): Design {
  const { selection, structure } = design;
  if (!selection || !selectedMember(design)) return design;
  const members = structure.members.filter((_, index) => index !== selection.member);
  const newIndex = (index: number) => {
    if (index === selection.member) return null;
    return index > selection.member ? index - 1 : index;
  };
  const joints = renumberJoints(structure.joints, newIndex);
  const trims = renumberTrims(structure.trims ?? [], newIndex);
  return { ...design, structure: { members, joints, trims }, selection: null, isNew: false };
}

/** Removes the selected point if it can go, or else the member. */
export function removeSelected(design: Design): Design {
  return canRemovePoint(design) ? removePoint(design) : removeMember(design);
}

/** Whether both have the same points, as thick as each other. */
export function sameStations(a: Member, b: Member): boolean {
  return (
    a.stations.length === b.stations.length &&
    a.stations.every(({ position, height }, index) => {
      const other = b.stations[index];
      return height === other?.height && samePoint(position, other.position);
    })
  );
}

/** Without the rounding errors of decimal steps, which would count as a change. */
export function rounded(metres: number): number {
  return Number(metres.toFixed(6));
}

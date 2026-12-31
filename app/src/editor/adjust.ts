import type { HeightProfile, MaterialId, Member, Point, Station } from '../engine';
import { type Design, isCircle, type MemberStyle, samePoint, selectedMember } from './design';
import { renumberJoints } from './joints';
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
  return change(design, { stations: stations.with(point, { ...moving, position }) });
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
    ...change(design, { stations: stations.toSpliced(index, 0, station) }),
    selection: { member: selection.member, point: index },
  };
}

/** Changes the height at the selected point, or everywhere when no point is selected. */
export function changeHeight(design: Design, by: number, lowest: number): Design {
  const stations = selectedMember(design)?.stations;
  if (!stations) return design;
  const next = stations.map((station, index): Station => {
    if (!isSelected(design, index)) return station;
    const height = Math.max(lowest, rounded(station.height + by));
    return height === station.height ? station : { ...station, height };
  });
  return next.every((station, index) => station === stations[index])
    ? design
    : change(design, { stations: next });
}

/** Where to take hold of the selected circle to change its size: `beyond` metres past its right side. */
export function sizeHandle(design: Design, beyond: number): Point | null {
  const member = selectedMember(design);
  const [station] = member?.stations ?? [];
  if (!station || !isCircle(member)) return null;
  const { position, height } = station;
  return { x: position.x + height / 2 + beyond, y: position.y };
}

/** The steps that the diameter of a circle goes in, and the least. */
export interface CircleSteps {
  readonly sizeStep: number;
  readonly least: number;
}

/** Gives the selected circle about this diameter. */
export function resizeCircle(
  design: Design,
  about: number,
  { sizeStep, least }: CircleSteps,
): Design {
  const member = selectedMember(design);
  const [station] = member?.stations ?? [];
  if (!station || !isCircle(member)) return design;
  const diameter = Math.max(least, rounded(Math.round(about / sizeStep) * sizeStep));
  if (station.height === diameter) return design;
  return change(design, { stations: [{ ...station, height: diameter }] });
}

/** The lowest and highest of the heights that `changeHeight` would change. */
export function selectedHeights(design: Design): [number, number] | null {
  const stations = selectedMember(design)?.stations;
  const heights = stations?.filter((_, i) => isSelected(design, i)).map(({ height }) => height);
  return heights?.length ? [Math.min(...heights), Math.max(...heights)] : null;
}

/**
 * A circle stays one, whatever the curve. Members that follow a path get as much thicker or thinner
 * as is usual for the new material. Circles and preset shapes keep their size.
 */
export function restyle(
  design: Design,
  style: Partial<MemberStyle>,
  heightOf: (material: MaterialId) => number,
): Design {
  const member = selectedMember(design);
  if (!member) return design;
  const { material = member.material } = style;
  const curve = isCircle(member) ? member.curve : (style.curve ?? member.curve);
  if (member.material === material && member.curve === curve) return design;
  const isPath = curve === 'straight' || curve === 'smooth';
  const scale = isPath ? heightOf(material) / heightOf(member.material) : 1;
  if (scale === 1) return change(design, { material, curve });
  const stations = member.stations.map((station) => ({
    ...station,
    height: rounded(station.height * scale),
  }));
  return change(design, { material, curve, stations });
}

/** Says whether vehicles drive on the selected member. */
export function setRoad(design: Design, road: boolean): Design {
  const member = selectedMember(design);
  if (!member || (member.road ?? false) === road) return design;
  return change(design, { road });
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
    ...change(design, { stations: distinct }),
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

function sameStations(a: Member, b: Member): boolean {
  return (
    a.stations.length === b.stations.length &&
    a.stations.every(({ position, height }, index) => {
      const other = b.stations[index];
      return height === other?.height && samePoint(position, other.position);
    })
  );
}

function isSelected({ selection }: Design, point: number): boolean {
  return selection !== null && (selection.point === null || selection.point === point);
}

function change(design: Design, changes: Partial<Member>): Design {
  const { selection, structure } = design;
  const member = selectedMember(design);
  if (!selection || !member) return design;
  const members = structure.members.with(selection.member, { ...member, ...changes });
  return { ...design, structure: { ...structure, members } };
}

/** Without the rounding errors of decimal steps, which would count as a change. */
function rounded(metres: number): number {
  return Number(metres.toFixed(6));
}

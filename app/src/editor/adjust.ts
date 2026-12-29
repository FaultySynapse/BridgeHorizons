import type { Member, Point, Station } from '../engine';
import { type Design, type MemberStyle, samePoint, selectedMember } from './design';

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

/** Changes the height at the selected point, or everywhere when no point is selected. */
export function changeHeight(design: Design, by: number, lowest: number): Design {
  const stations = selectedMember(design)?.stations;
  if (!stations) return design;
  const next = stations.map((station, index): Station => {
    if (!isSelected(design, index)) return station;
    const height = Math.max(lowest, station.height + by);
    return height === station.height ? station : { ...station, height };
  });
  return next.every((station, index) => station === stations[index])
    ? design
    : change(design, { stations: next });
}

/** The lowest and highest of the heights that `changeHeight` would change. */
export function selectedHeights(design: Design): [number, number] | null {
  const stations = selectedMember(design)?.stations;
  const heights = stations?.filter((_, i) => isSelected(design, i)).map(({ height }) => height);
  return heights?.length ? [Math.min(...heights), Math.max(...heights)] : null;
}

export function restyle(design: Design, { material, curve }: MemberStyle): Design {
  const member = selectedMember(design);
  if (!member || (member.material === material && member.curve === curve)) return design;
  return change(design, { material, curve });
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
  return { ...design, structure: { members }, selection: null };
}

/** Removes the selected point if it can go, or else the member. */
export function removeSelected(design: Design): Design {
  return canRemovePoint(design) ? removePoint(design) : removeMember(design);
}

function isSelected({ selection }: Design, point: number): boolean {
  return selection !== null && (selection.point === null || selection.point === point);
}

function change(design: Design, changes: Partial<Member>): Design {
  const { selection, structure } = design;
  const member = selectedMember(design);
  if (!selection || !member) return design;
  const members = structure.members.with(selection.member, { ...member, ...changes });
  return { ...design, structure: { members } };
}

import type { MaterialId, Member, Point, PresetShape } from '../engine';
import { movePoint } from './adjust';
import { changeSelected, type Design, isPreset, isShape, selectedMember } from './design';

// Edits for ready-made shapes: circles, and those that fill the box around the line between two ends.

/**
 * How wide each shape is for its length when all its sides are equal. A triangle points along its
 * line, and a hexagon has a corner at each end.
 */
const EVEN_WIDTH: Record<PresetShape, number> = {
  oval: 1,
  triangle: 2 / Math.sqrt(3),
  hexagon: Math.sqrt(3) / 2,
  octagon: 1,
};

export function circleAt(material: MaterialId, position: Point, diameter: number): Member {
  return { material, curve: 'circle', stations: [{ position, height: diameter }] };
}

/** An even shape from one end to the other. */
export function shapeBetween(
  shape: PresetShape,
  material: MaterialId,
  start: Point,
  end: Point,
): Member {
  const height = EVEN_WIDTH[shape] * Math.hypot(end.x - start.x, end.y - start.y);
  const stations = [start, end].map((position) => ({ position, height }));
  return { material, curve: shape, stations };
}

/** An even shape around a place. It lies level, except that a triangle points up. */
export function shapeAround(
  shape: PresetShape,
  material: MaterialId,
  { x, y }: Point,
  length: number,
): Member {
  const [dx, dy] = shape === 'triangle' ? [0, length / 2] : [length / 2, 0];
  return shapeBetween(shape, material, { x: x - dx, y: y - dy }, { x: x + dx, y: y + dy });
}

/** The middle of the selected shape, or null if something else is selected. */
export function shapeCentre(design: Design): Point | null {
  const member = selectedMember(design);
  const [a, b = a] = member?.stations.map(({ position }) => position) ?? [];
  if (!isShape(member) || !a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Whether a place is beside the line between the two ends of a shape, however far from it. */
export function isBetweenEnds(shape: Member, place: Point): boolean {
  const { along } = placeIn(shape, place);
  return along >= 0 && along <= 1;
}

/** Whether a place is in the box that a shape with two ends fills. */
export function isInBox(shape: Member, place: Point): boolean {
  const width = shape.stations[0]?.height ?? 0;
  return isBetweenEnds(shape, place) && Math.abs(placeIn(shape, place).across) <= width / 2;
}

/** How far a place is along the line between the ends, as a share of it, and from it in metres. */
function placeIn({ stations: [a, b] }: Member, { x, y }: Point): { along: number; across: number } {
  if (!a || !b) return { along: Number.NaN, across: Number.NaN };
  const [dx, dy] = [b.position.x - a.position.x, b.position.y - a.position.y];
  const [px, py] = [x - a.position.x, y - a.position.y];
  const length = Math.hypot(dx, dy);
  return { along: (px * dx + py * dy) / length ** 2, across: (dx * py - dy * px) / length };
}

/** Moves the selected shape as a whole. */
export function moveShape(design: Design, by: Point): Design {
  const member = selectedMember(design);
  if (!member || !isShape(member) || (by.x === 0 && by.y === 0)) return design;
  const stations = member.stations.map(({ position: { x, y }, height }) => ({
    position: { x: x + by.x, y: y + by.y },
    height,
  }));
  return changeSelected(design, { stations });
}

/** Moves the selected end of a shape. It keeps its proportions, but is no narrower than the least. */
export function scaleShape(design: Design, end: Point, least: number): Design {
  const before = selectedMember(design);
  const after = movePoint(design, end);
  const stations = selectedMember(after)?.stations;
  if (after === design || !before || !stations || !isPreset(before)) return design;
  const scale = lengthOf(stations) / lengthOf(before.stations);
  return changeSelected(after, {
    stations: stations.map((station) => ({
      ...station,
      height: Math.max(least, station.height * scale),
    })),
  });
}

/** The steps that the width of a shape goes in, and the least. */
export interface SizeSteps {
  readonly sizeStep: number;
  readonly least: number;
}

/** Makes the selected shape about this wide, which is the diameter of a circle. */
export function resizeShape(design: Design, about: number, { sizeStep, least }: SizeSteps): Design {
  const member = selectedMember(design);
  if (!member || !isShape(member)) return design;
  // Without the rounding errors of decimal steps, which would count as a change.
  const rounded = Number((Math.round(about / sizeStep) * sizeStep).toFixed(6));
  const height = Math.max(least, rounded);
  if (member.stations.every((station) => station.height === height)) return design;
  return changeSelected(design, {
    stations: member.stations.map((station) => ({ ...station, height })),
  });
}

/** Where to take hold of the selected shape to change its width, and which way makes it wider. */
export interface SizeHandle {
  readonly at: Point;
  /** One metre long. */
  readonly outward: Point;
}

/** `beyond` metres past the right side of a circle, or past the upper side of another shape. */
export function sizeHandle(design: Design, beyond: number): SizeHandle | null {
  const centre = shapeCentre(design);
  const [a, b] = selectedMember(design)?.stations ?? [];
  if (!centre || !a) return null;
  const outward = b ? upperNormal(a.position, b.position) : { x: 1, y: 0 };
  const distance = a.height / 2 + beyond;
  return {
    at: { x: centre.x + outward.x * distance, y: centre.y + outward.y * distance },
    outward,
  };
}

/** Square to the line between two points, on its upper side, or right of one that is upright. */
function upperNormal(a: Point, b: Point): Point {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy);
  const sign = dx > 0 || (dx === 0 && dy < 0) ? 1 : -1;
  // Adding zero turns -0 into 0.
  return { x: (-dy * sign) / length + 0, y: (dx * sign) / length + 0 };
}

function lengthOf([a, b]: Member['stations']): number {
  return a && b ? Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y) : 0;
}

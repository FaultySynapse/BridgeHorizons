import type { Member, Point, Station } from '../engine';
import { rounded } from './adjust';
import { changeSelected, type Design, isShape, selectedMember } from './design';

// Edits that shape the selected member as a whole, or in the same way at one point.

/** The steps that thickness goes in, and the least, in metres. */
export interface ThicknessSteps {
  readonly step: number;
  readonly lowest: number;
}

/**
 * Makes every point of the selected member thicker or thinner by about this much, or only one of them.
 * The edges of the thickest that changes go in steps of the grid.
 */
export function thicken(
  design: Design,
  by: number,
  steps: ThicknessSteps,
  point: number | null = null,
): Design {
  const member = selectedMember(design);
  if (!member || isShape(member)) return design;
  const shares = member.stations.map((_, i) => (point === null || point === i ? 1 : 0));
  return addThickness(design, member, shares, by, steps);
}

/**
 * Makes the ends of the selected member thicker by about this much, or thinner. That fades to nothing
 * at its middle along a parabola, which is close to a catenary. A member with two points gains one in
 * the middle.
 */
export function arch(design: Design, by: number, steps: ThicknessSteps): Design {
  const member = selectedMember(design);
  if (!member || isShape(member)) return design;
  const stations = withMiddle(member.stations);
  const arched = addThickness(
    design,
    { ...member, stations },
    placesAlong(stations).map((place) => {
      const share = (2 * place - 1) ** 2;
      // The middle is often not quite in the middle.
      return share < 1e-6 ? 0 : share;
    }),
    by,
    steps,
  );
  const { selection } = design;
  if (arched === design || !selection) return arched;
  // It is about the whole member, and the points may have other numbers now.
  return { ...arched, selection: { member: selection.member, point: null } };
}

/** Moves the selected member with all of its points. */
export function moveMember(design: Design, by: Point): Design {
  const member = selectedMember(design);
  if (!member || (by.x === 0 && by.y === 0)) return design;
  const stations = member.stations.map(({ position: { x, y }, height }) => ({
    position: { x: x + by.x, y: y + by.y },
    height,
  }));
  return changeSelected(design, { stations });
}

/** Adds to the height of each point, given what share of the whole each gets. */
function addThickness(
  design: Design,
  member: Member,
  shares: readonly number[],
  by: number,
  { step, lowest }: ThicknessSteps,
): Design {
  const { stations } = member;
  const changing = stations.flatMap(({ height }, i) => {
    const share = shares[i] ?? 0;
    return share > 0 ? [{ height, share }] : [];
  });
  const most = Math.max(...changing.filter(({ share }) => share === 1).map((s) => s.height));
  // Half of it lies on each side of the line, so its edges move half as far.
  const edgeStep = (member.placement ?? 'centred') === 'centred' ? 2 * step : step;
  const wanted = snapToward(most, by, edgeStep) - most;
  // As far as the thinnest goes, so that the shape is kept.
  const least = Math.max(...changing.map(({ height, share }) => (lowest - height) / share));
  // Rounded heights can seem to be in the way of what fits exactly.
  const fits = changing.every(({ height, share }) => height + share * wanted > lowest - 1e-5);
  const added = rounded(fits ? wanted : Math.min(0, least));
  if (added === 0) return design;
  return changeSelected(design, {
    stations: stations.map((station, i): Station => {
      const share = shares[i] ?? 0;
      return share > 0
        ? { ...station, height: Math.max(lowest, rounded(station.height + share * added)) }
        : station;
    }),
  });
}

/** The last step that a change gets to. Nothing happens before the first one. */
function snapToward(from: number, by: number, step: number): number {
  // Decimal steps can fall just short.
  const slack = 1e-6;
  return by > 0
    ? Math.max(from, Math.floor((from + by) / step + slack) * step)
    : Math.min(from, Math.ceil((from + by) / step - slack) * step);
}

function withMiddle(stations: Station[]): Station[] {
  const [a, b, more] = stations;
  if (!a || !b || more) return stations;
  const position = {
    x: (a.position.x + b.position.x) / 2,
    y: (a.position.y + b.position.y) / 2,
  };
  return [a, { position, height: rounded((a.height + b.height) / 2) }, b];
}

/** How far along the member each point is, from 0 to 1, by straight lines between them. */
function placesAlong(stations: readonly Station[]): number[] {
  let length = 0;
  const lengths = stations.map(({ position }, i) => {
    const before = stations[i - 1]?.position ?? position;
    length += Math.hypot(position.x - before.x, position.y - before.y);
    return length;
  });
  return lengths.map((at) => at / length);
}

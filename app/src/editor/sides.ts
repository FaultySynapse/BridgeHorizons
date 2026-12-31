import type { Member, Placement, Point } from '../engine';

/**
 * Where the thickness of a member lies, as the player sees it: above the line through its points,
 * below it, or half on each side. On an upright member, above is to the left.
 *
 * PLACEHOLDER: v has not said what above means on an upright member (#170).
 */
export type Side = 'above' | 'middle' | 'below';

/** How a line from one point to another runs on screen, whichever way it was drawn. */
export type Slope =
  | 'level'
  /** Steeper than halfway to upright, and higher at its right end. Upright counts too. */
  | 'rising'
  /** As steep, and lower at its right end. */
  | 'falling';

/** Where the material goes for a member between two points, seen along it. */
export function placementOn(side: Side, from: Point, to: Point): Placement {
  if (side === 'middle') return 'centred';
  return (side === 'above') === runsToTheRight(from, to) ? 'left' : 'right';
}

/** The side that a member lies on. It goes by its two ends, whatever happens between them. */
export function sideOf({ placement = 'centred', stations }: Member): Side {
  if (placement === 'centred') return 'middle';
  const [from, to] = endsOf(stations);
  return (placement === 'left') === runsToTheRight(from, to) ? 'above' : 'below';
}

export function slopeOf({ stations }: Member): Slope {
  const [from, to] = endsOf(stations);
  const [across, up] = [to.x - from.x, to.y - from.y];
  if (Math.abs(up) <= Math.abs(across)) return 'level';
  return across * up >= 0 ? 'rising' : 'falling';
}

export function endsOf(stations: Member['stations']): [Point, Point] {
  const nowhere = { x: 0, y: 0 };
  return [stations[0]?.position ?? nowhere, stations.at(-1)?.position ?? nowhere];
}

/** An upright line runs to the right if it goes up, so that its left is above. */
function runsToTheRight(from: Point, to: Point): boolean {
  return to.x > from.x || (to.x === from.x && to.y >= from.y);
}

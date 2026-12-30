import type { MemberArea, Point, Station } from '../engine';
import type { Place } from './layout';
import type { RoadLine } from './road-line';

/** A straight bar, by the middle of both ends. `z` is the distance from the middle of the bridge. */
export interface Bar {
  readonly from: Point & { z: number };
  readonly to: Point & { z: number };
  readonly size: number;
}

/** A bar between two places on one member, given by its index. */
export interface Tie extends Bar {
  readonly member: number;
}

export interface Braced {
  readonly member: number;
  readonly axis: readonly Station[];
  readonly place: Place;
}

/** What bars must keep out of. */
export interface Obstacles {
  /** Everything that vehicles drive on. */
  readonly roads: RoadLine;
  /** The ground, and members that reach across the whole bridge. */
  readonly solids: readonly MemberArea[];
}

/** PLACEHOLDER: sizes chosen by eye, in metres. */
const SPACING = 4;
/** Room kept free above a road, and below its surface. */
const HEADROOM = 4.8;
const BELOW_ROAD = 0.5;
/** Bars of different members are at least this far apart. */
const APART = 1.6;
/** How far the first and last bar are from the ends of a member. */
const INSET = 0.5;
/** How closely the way of a diagonal is checked. */
const STEP = 0.4;
/** Of the height of the member. */
const STRUT_SHARE = 0.35;
const DIAGONAL_SHARE = 0.2;
const [THINNEST, THICKEST] = [0.08, 0.3];

/**
 * Bars that tie the two sides of the bridge together: one straight across at even steps along each
 * member, and a cross between each two. It leaves out all that a vehicle would run into. For looks
 * only.
 */
export function brace(members: readonly Braced[], obstacles: Obstacles): Tie[] {
  const bars: Tie[] = [];
  const crossed: Point[] = [];
  for (const { member, axis, place } of members) {
    const along = stepsAlong(axis);
    const z = place.back;
    const free = along.map(({ position }) => isClear(position, obstacles));
    const added = along.map(({ position, height }, i) => {
      const near = crossed.some((at) => distance(at, position) < APART);
      if (!free[i] || near) return false;
      const size = clampSize(STRUT_SHARE * height);
      bars.push({ member, from: { ...position, z: -z }, to: { ...position, z }, size });
      return true;
    });
    along.forEach(({ position: from, height }, i) => {
      const to = along[i + 1]?.position;
      if (!to || !added[i] || !added[i + 1] || !isWayClear(from, to, obstacles)) return;
      const size = clampSize(DIAGONAL_SHARE * height);
      bars.push({ member, from: { ...from, z: -z }, to: { ...to, z }, size });
      bars.push({ member, from: { ...from, z }, to: { ...to, z: -z }, size });
    });
    crossed.push(...along.filter((_, i) => added[i]).map(({ position }) => position));
  }
  return bars;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clampSize = (size: number) => Math.min(THICKEST, Math.max(THINNEST, size));

/**
 * Places at even steps along an axis, from near one end to near the other. A short one has a single
 * place in the middle, or none if it is all inset.
 */
export function stepsAlong(axis: readonly Station[], spacing = SPACING, inset = INSET): Station[] {
  const lengths = axis.map(({ position }, i) =>
    distance(position, axis[i - 1]?.position ?? position),
  );
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const span = total - 2 * inset;
  if (span <= 0) return [];
  const count = Math.round(span / spacing);
  const placeAt = (step: number) => (count === 0 ? total / 2 : inset + (span * step) / count);
  const steps: Station[] = [];
  let passed = 0;
  for (let i = 1; i < axis.length; i++) {
    const [a, b, length] = [axis[i - 1], axis[i], lengths[i] ?? 0];
    if (!a || !b) break;
    while (steps.length <= count) {
      const t = (placeAt(steps.length) - passed) / length;
      // The last may come out just past the end.
      if (t > 1 && i < axis.length - 1) break;
      steps.push({
        position: {
          x: a.position.x + t * (b.position.x - a.position.x),
          y: a.position.y + t * (b.position.y - a.position.y),
        },
        height: a.height + t * (b.height - a.height),
      });
    }
    passed += length;
  }
  return steps;
}

function isWayClear(from: Point, to: Point, obstacles: Obstacles): boolean {
  const steps = Math.ceil(distance(from, to) / STEP);
  return Array.from({ length: steps }, (_, i) => i / steps).every((t) =>
    isClear({ x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) }, obstacles),
  );
}

function isClear(at: Point, { roads, solids }: Obstacles): boolean {
  for (let i = 0; i < roads.length; i += 4) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = roads.slice(i, i + 4);
    if (at.x < Math.min(x0, x1) - THICKEST || at.x > Math.max(x0, x1) + THICKEST) continue;
    const t = x1 === x0 ? 0 : Math.min(1, Math.max(0, (at.x - x0) / (x1 - x0)));
    const above = at.y - (y0 + t * (y1 - y0));
    if (above > -BELOW_ROAD && above < HEADROOM) return false;
  }
  return !solids.some(
    ({ outline, holes }) => isInside(at, outline) && !holes.some((hole) => isInside(at, hole)),
  );
}

export function isInside({ x, y }: Point, ring: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax = 0, ay = 0, bx = 0, by = 0] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

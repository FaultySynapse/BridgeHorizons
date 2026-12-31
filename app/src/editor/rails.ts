import type { Point, Station } from '../engine';
import { rounded } from './adjust';
import { nearestOnPath } from './path';

// What a pattern runs along: the middle of a member, or a side of a new truss.

/** Short straight steps along the middle of a member, with its height there. */
export type Rail = readonly Station[];
export type Rails = readonly [Rail, Rail];

/** Rails that are nearer to level with each other than this are joined straight across. */
const MOSTLY_PARALLEL = Math.cos(Math.PI / 4);

/** An end beyond the other rail that is less than this share of the whole gets nothing. */
const SHORT_END = 0.1;

/** Places nearer to each other than this many metres are the same. */
export const SAME_PLACE = 1e-6;

/**
 * Places at equal steps along both rails, one more than there are steps. Rails that run about the
 * same way are joined straight across, where they lie beside each other. Others, such as a mast and a
 * deck, are divided each on its own, from where they meet or are nearest to each other. A mast that
 * stands in the middle of a deck gives two sets of places, one for each side.
 */
export function placesAlong(rails: Rails, count: number): [Station[], Station[]][] {
  const across = placesAcross(rails, sharesOf(count));
  if (across) return [across];
  const [ofA, ofB] = partsFromMeeting(rails);
  return ofA.flatMap((a) => ofB.map((b) => placesOnEach([a, b], count)));
}

/** Places at equal steps along each rail on its own, from its start to its end. */
export function placesOnEach([a, b]: Rails, count: number): [Station[], Station[]] {
  const divide = (rail: Rail) =>
    sharesOf(count).map((share) => placeAt(rail, share * lengthOf(rail)));
  return [divide(a), divide(b)];
}

const sharesOf = (count: number) => Array.from({ length: count + 1 }, (_, i) => i / count);

/** Places straight across from each other, or null for rails that do not lie beside each other. */
function placesAcross([a, b]: Rails, steps: number[]): [Station[], Station[]] | null {
  const [along, other] = [directionOf(a), directionOf(b)];
  const alike = along.x * other.x + along.y * other.y;
  if (Math.abs(alike) < MOSTLY_PARALLEL) return null;
  const sign = Math.sign(alike);
  const way = { x: along.x + sign * other.x, y: along.y + sign * other.y };
  const size = Math.hypot(way.x, way.y);
  const measure = ({ position: { x, y } }: Station) => (x * way.x + y * way.y) / size;
  const [ofA, ofB] = [a.map(measure), b.map(measure)];
  const from = Math.max(Math.min(...ofA), Math.min(...ofB));
  const to = Math.min(Math.max(...ofA), Math.max(...ofB));
  if (to - from < SAME_PLACE) return null;
  const pairs = steps.map((share) => {
    const wanted = from + share * (to - from);
    return nearestPair(placesWhere(a, ofA, wanted), placesWhere(b, ofB, wanted));
  });
  return [pairs.map(([place]) => place), pairs.map(([, place]) => place)];
}

/**
 * A rail can be at one measure more than once, and all along a leg. The places that are nearest to
 * the other rail count.
 */
function nearestPair(ofA: Rail[], ofB: Rail[]): [Station, Station] {
  const pairs = ofA.flatMap((a) =>
    ofB.flatMap((b): [Station, Station][] => [
      ...a.map((place): [Station, Station] => [place, nearestIn(b, place)]),
      ...b.map((place): [Station, Station] => [nearestIn(a, place), place]),
    ]),
  );
  const gap = ([a, b]: [Station, Station]) => distance(a.position, b.position);
  return pairs.reduce((best, next) => (gap(next) < gap(best) ? next : best));
}

function nearestIn(stretch: Rail, { position }: Station): Station {
  const path = [...stretch];
  return nearestOnPath(path, path, position)?.station ?? (stretch[0] as Station);
}

/**
 * Every place where a rail is at a measure, given that of each of its own, or both ends of a stretch
 * that is there all along. At least one.
 */
function placesWhere(rail: Rail, measures: number[], wanted: number): Rail[] {
  const found = rail.flatMap((a, i): Rail[] => {
    const [b, from, to] = [rail[i + 1], measures[i] ?? 0, measures[i + 1] ?? 0];
    if (!b || (from - wanted) * (to - wanted) > 0) return [];
    return [from === to ? [a, b] : [between(a, b, (wanted - from) / (to - from))]];
  });
  if (found.length > 0) return found;
  // Only rounding errors lead past an end.
  const off = measures.map((measure) => Math.abs(measure - wanted));
  return rail.filter((_, i) => off[i] === Math.min(...off)).map((place) => [place]);
}

function between(a: Station, b: Station, share: number): Station {
  const mix = (p: number, q: number) => rounded(p + share * (q - p));
  return {
    position: { x: mix(a.position.x, b.position.x), y: mix(a.position.y, b.position.y) },
    height: mix(a.height, b.height),
  };
}

/** The place this far along a rail. */
function placeAt(rail: Rail, along: number): Station {
  return placesWhere(rail, distancesAlong(rail), along)[0]?.[0] as Station;
}

/**
 * The parts of both rails that begin where the rails meet, or are nearest to each other. Short ends
 * are left out. If they cross, only the longer part of the steeper one counts: the mast above a deck,
 * and not the pier below it.
 */
function partsFromMeeting([a, b]: Rails): [Rail[], Rail[]] {
  const meeting = meetingOf(a, b);
  const [ofA, ofB] = [partsFrom(a, meeting.a), partsFrom(b, meeting.b)];
  if (ofA.length < 2 || ofB.length < 2) return [ofA, ofB];
  const steepness = (rail: Rail) => Math.abs(directionOf(rail).y);
  const longest = (parts: Rail[]) => [
    parts.reduce((best, next) => (lengthOf(next) > lengthOf(best) ? next : best)),
  ];
  return steepness(a) > steepness(b) ? [longest(ofA), ofB] : [ofA, longest(ofB)];
}

/** How far along each of two rails they cross, or else are nearest to each other. */
function meetingOf(a: Rail, b: Rail): { a: number; b: number } {
  const found: { a: number; b: number; distance: number }[] = [];
  for (const [i, along] of distancesAlong(a).entries()) {
    const near = nearestAlong(b, a[i]?.position as Point);
    found.push({ a: along, b: near.along, distance: near.distance });
    for (const crossing of crossings(a, b, i)) found.push({ ...crossing, distance: 0 });
  }
  for (const [i, along] of distancesAlong(b).entries()) {
    const near = nearestAlong(a, b[i]?.position as Point);
    found.push({ a: near.along, b: along, distance: near.distance });
  }
  return found.reduce((best, next) => (next.distance < best.distance ? next : best));
}

/** Where the step of `a` that begins at an index crosses `b`. */
function crossings(a: Rail, b: Rail, index: number): { a: number; b: number }[] {
  const [p, q] = [a[index]?.position, a[index + 1]?.position];
  if (!p || !q) return [];
  const [alongA, alongB] = [distancesAlong(a)[index] ?? 0, distancesAlong(b)];
  return b.flatMap(({ position: r }, i) => {
    const s = b[i + 1]?.position;
    if (!s) return [];
    const cross = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x);
    if (cross === 0) return [];
    const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / cross;
    const u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / cross;
    if (t < 0 || t > 1 || u < 0 || u > 1) return [];
    return [{ a: alongA + t * distance(p, q), b: (alongB[i] ?? 0) + u * distance(r, s) }];
  });
}

/** The parts of a rail on both sides of a place, each starting there. */
function partsFrom(rail: Rail, along: number): Rail[] {
  const measures = distancesAlong(rail);
  const start = placeAt(rail, along);
  const before = rail.filter((_, i) => (measures[i] ?? 0) < along - SAME_PLACE);
  const after = rail.filter((_, i) => (measures[i] ?? 0) > along + SAME_PLACE);
  const parts = [
    [start, ...before.reverse()],
    [start, ...after],
  ];
  return parts.filter((part) => lengthOf(part) >= SHORT_END * lengthOf(rail));
}

/** How far along a rail it is nearest to a point, and how far that is from it. */
export function nearestAlong(rail: Rail, to: Point): { along: number; distance: number } {
  const path = [...rail];
  const near = nearestOnPath(path, path, to);
  if (!near) return { along: 0, distance: Number.POSITIVE_INFINITY };
  const { index, station } = near;
  const start = distancesAlong(rail)[index - 1] ?? 0;
  return {
    along: start + distance(rail[index - 1]?.position, station.position),
    distance: near.distance,
  };
}

/** From one end to the other, one metre long. */
function directionOf(rail: Rail): Point {
  const [a, b] = [rail[0]?.position, rail.at(-1)?.position];
  const length = distance(a, b);
  return a && b && length > 0
    ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
    : { x: 0, y: 0 };
}

/** How far each place is from the start, along the rail. */
function distancesAlong(rail: Rail): number[] {
  let sum = 0;
  return rail.map(({ position }, i) => {
    if (i > 0) sum += distance(rail[i - 1]?.position, position);
    return sum;
  });
}

export const lengthOf = (rail: Rail) => distancesAlong(rail).at(-1) ?? 0;

export function distance(a: Point | undefined, b: Point | undefined): number {
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Number.POSITIVE_INFINITY;
}

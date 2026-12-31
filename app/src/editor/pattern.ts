import type { MaterialId, Member, Point, Station } from '../engine';
import { rounded } from './adjust';
import { nearestOnPath } from './path';

// Members that repeat between two rails. A rail is the middle of a member, or a side of a new truss.

/**
 * Posts stand between the rails. A zigzag goes from one to the other and back. Braced posts have a
 * slope between each two, and crossed posts have two.
 */
export type PatternKind = 'posts' | 'zigzag' | 'braced' | 'crossed';

/** Short straight steps along the middle of a member, with its height there. */
export type Rail = readonly Station[];

export interface Pattern {
  readonly kind: PatternKind;
  readonly material: MaterialId;
  /** How many steps it takes from one end of the rails to the other. */
  readonly count: number;
  /** Of each member between the rails. */
  readonly height: number;
  readonly rails: readonly [Rail, Rail];
  /** Whether the rails are members that belong to the pattern. If not, others were there before. */
  readonly ownRails: boolean;
}

/** The limits of a pattern, in metres except for the count. */
export interface PatternLimits {
  /** The narrowest truss. */
  readonly narrowest: number;
  readonly mostSteps: number;
}

/** A zigzag that turns around, and slopes that mirror each other, take an even number. */
const STEPS_AT_ONCE: Record<PatternKind, number> = { posts: 1, zigzag: 2, braced: 2, crossed: 1 };

/** How far a step is, as a share of the way between the rails. A zigzag has equal triangles. */
const STEP_LENGTH: Record<PatternKind, number> = {
  posts: 1,
  zigzag: 1 / Math.sqrt(3),
  braced: 1,
  crossed: 1,
};

/** A member that has less than this share of its length in the open is left out. */
const LEAST_IN_THE_OPEN = 0.25;

/** Rails that are nearer to level with each other than this are joined straight across. */
const MOSTLY_PARALLEL = Math.cos(Math.PI / 4);

/**
 * The sides of a truss in the box between two corners, along the longer way. The first is the one
 * that begins at the first corner. Null if the corners are the same.
 */
export function railsInBox(
  from: Point,
  to: Point,
  height: number,
  narrowest: number,
): [Rail, Rail] | null {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (dx === 0 && dy === 0) return null;
  const isLevel = Math.abs(dx) >= Math.abs(dy);
  const across = isLevel ? dy : dx;
  // One that is drawn flat lies above the line, so that it can carry a road there.
  const width = Math.max(Math.abs(across), narrowest) * (across < 0 ? -1 : 1);
  const along = isLevel ? { x: dx, y: 0 } : { x: 0, y: dy };
  const aside = isLevel ? { x: 0, y: width } : { x: width, y: 0 };
  const other = { x: from.x + aside.x, y: from.y + aside.y };
  return [railBetween(from, along, height), railBetween(other, along, height)];
}

function railBetween({ x, y }: Point, along: Point, height: number): Rail {
  return [
    { position: { x, y }, height },
    { position: { x: x + along.x, y: y + along.y }, height },
  ];
}

/** The nearest count that a kind can have. */
export function fittingCount(kind: PatternKind, about: number, mostSteps: number): number {
  const by = STEPS_AT_ONCE[kind];
  const most = Math.floor(mostSteps / by) * by;
  return Math.max(by, Math.min(most, Math.round(about / by) * by));
}

/** The count that is one press further, in the direction of 1 or -1. */
export function nextCount({ kind, count }: Pattern, direction: number, mostSteps: number): number {
  return fittingCount(kind, count + direction * STEPS_AT_ONCE[kind], mostSteps);
}

/** A count that makes steps about as long as the rails are apart. */
export function usualCount(kind: PatternKind, rails: Pattern['rails'], mostSteps: number): number {
  const samples = 16;
  const [a, b] = placesAlong(rails, samples);
  const apart = average(a.map(({ position }, i) => distance(position, b[i]?.position)));
  const length = Math.max(lengthOf(a), lengthOf(b));
  return fittingCount(kind, length / (apart * STEP_LENGTH[kind]), mostSteps);
}

/** The members of a pattern: first its rails, if they belong to it. None if there is no room. */
export function patternMembers(pattern: Pattern): Member[] {
  const { rails, ownRails, height, material } = pattern;
  const lines = linesOf(pattern).filter(([a, b]) => isInTheOpen(a.position, b.position, rails));
  const straight = (stations: Station[]): Member => ({ material, curve: 'straight', stations });
  const between = lines.map((line) => straight(line.map(({ position }) => ({ position, height }))));
  return ownRails ? [...rails.map((rail) => straight(usedPart(rail, lines))), ...between] : between;
}

/** A rail from the first to the last place that something is joined to it, so that no end hangs loose. */
function usedPart(rail: Rail, lines: [Station, Station][]): Station[] {
  const [start] = rail;
  const path = [...rail];
  const used = lines.flat().filter(({ position }) => {
    const place = nearestOnPath(path, path, position);
    return place !== null && place.distance < 1e-6;
  });
  const from = (station: Station) => distance(station.position, start?.position);
  const sorted = used.sort((a, b) => from(a) - from(b));
  const [first, last] = [sorted[0], sorted.at(-1)];
  return first && last && first !== last ? [first, last] : path;
}

/** Both ends of each member between the rails. */
function linesOf({ kind, count, rails }: Pattern): [Station, Station][] {
  const [a, b] = placesAlong(rails, count);
  const line = (from: Station | undefined, to: Station | undefined): [Station, Station][] =>
    from && to ? [[from, to]] : [];
  if (kind === 'zigzag') {
    return a.slice(1).flatMap((_, i) => {
      const [from, to] = i % 2 === 0 ? [a, b] : [b, a];
      return line(from[i], to[i + 1]);
    });
  }
  const posts = a.flatMap((place, i) => line(place, b[i]));
  if (kind === 'posts') return posts;
  // Slopes that go down towards the middle are pulled in a bridge that rests on its ends.
  const isUpper = averageHeight(a) >= averageHeight(b);
  const [upper, lower] = isUpper ? [a, b] : [b, a];
  const slopes = a.slice(1).flatMap((_, i) => {
    const down = line(upper[i], lower[i + 1]);
    const up = line(lower[i], upper[i + 1]);
    if (kind === 'crossed') return [...down, ...up];
    return i < count / 2 ? down : up;
  });
  return [...posts, ...slopes];
}

/**
 * Places at equal steps along both rails, one more than there are steps. Rails that run about the
 * same way are joined straight across, where they lie beside each other. Others, such as a mast and
 * the deck beside it, are divided each on its own, from where they are nearest to each other.
 */
function placesAlong([a, b]: Pattern['rails'], count: number): [Station[], Station[]] {
  const steps = Array.from({ length: count + 1 }, (_, i) => i / count);
  const [along, other] = [directionOf(a), directionOf(b)];
  const alike = along.x * other.x + along.y * other.y;
  if (Math.abs(alike) >= MOSTLY_PARALLEL) {
    const sign = Math.sign(alike);
    const way = { x: along.x + sign * other.x, y: along.y + sign * other.y };
    const size = Math.hypot(way.x, way.y);
    const measure = ({ position: { x, y } }: Station) => (x * way.x + y * way.y) / size;
    const [ofA, ofB] = [a.map(measure), b.map(measure)];
    const from = Math.max(Math.min(...ofA), Math.min(...ofB));
    const to = Math.min(Math.max(...ofA), Math.max(...ofB));
    if (to > from) {
      const places = (rail: Rail, measures: number[]) =>
        steps.map((share) => placeAt(rail, measures, from + share * (to - from)));
      return [places(a, ofA), places(b, ofB)];
    }
  }
  const divide = (rail: Rail) => {
    const measures = distancesAlong(rail);
    return steps.map((share) => placeAt(rail, measures, share * (measures.at(-1) ?? 0)));
  };
  const reversed = (rail: Rail) => [...rail].reverse();
  const starts: [Rail, Rail][] = [
    [a, b],
    [a, reversed(b)],
    [reversed(a), b],
    [reversed(a), reversed(b)],
  ];
  const gap = ([[p], [q]]: [Rail, Rail]) => distance(p?.position, q?.position);
  const [first, second] = starts.reduce((best, next) => (gap(next) < gap(best) ? next : best));
  return [divide(first), divide(second)];
}

/** Where a rail first reaches a measure, given that of each of its places. */
function placeAt(rail: Rail, measures: number[], wanted: number): Station {
  for (const [i, a] of rail.entries()) {
    const [b, from, to] = [rail[i + 1], measures[i] ?? 0, measures[i + 1] ?? 0];
    if (!b || (from - wanted) * (to - wanted) > 0) continue;
    const share = from === to ? 0 : (wanted - from) / (to - from);
    const mix = (p: number, q: number) => rounded(p + share * (q - p));
    return {
      position: { x: mix(a.position.x, b.position.x), y: mix(a.position.y, b.position.y) },
      height: mix(a.height, b.height),
    };
  }
  // Only rounding errors lead past an end.
  const [first, last] = [rail[0], rail.at(-1)] as [Station, Station];
  const isFirst =
    Math.abs((measures[0] ?? 0) - wanted) <= Math.abs((measures.at(-1) ?? 0) - wanted);
  return isFirst ? first : last;
}

/** Whether enough of a line lies outside both rails to be of use. */
function isInTheOpen(from: Point, to: Point, rails: Pattern['rails']): boolean {
  if (distance(from, to) === 0) return false;
  const samples = 20;
  const open = Array.from({ length: samples }, (_, i) => (i + 0.5) / samples).filter((share) => {
    const at = { x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) };
    return rails.every((rail) => {
      const near = nearestOnPath([...rail], [...rail], at);
      return !near || near.distance > near.station.height / 2;
    });
  });
  return open.length / samples >= LEAST_IN_THE_OPEN;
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

const lengthOf = (rail: Rail) => distancesAlong(rail).at(-1) ?? 0;
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const averageHeight = (rail: Rail) => average(rail.map(({ position }) => position.y));

function distance(a: Point | undefined, b: Point | undefined): number {
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Number.POSITIVE_INFINITY;
}

import type { MaterialId, Member, Point, Station } from '../engine';
import { nearestOnPath } from './path';
import {
  distance,
  lengthOf,
  nearestAlong,
  placesAlong,
  placesOnEach,
  type Rail,
  type Rails,
  SAME_PLACE,
  type Stretches,
} from './rails';

// Members that repeat between two rails.

/**
 * Posts stand between the rails. A zigzag goes from one to the other and back. Braced posts have a
 * slope between each two, and crossed posts have two.
 */
export type PatternKind = 'posts' | 'zigzag' | 'braced' | 'crossed';

export interface Pattern {
  readonly kind: PatternKind;
  readonly material: MaterialId;
  /** How many steps it takes from one end of the rails to the other. */
  readonly count: number;
  /** Of each of its members. */
  readonly height: number;
  readonly rails: Rails;
  /** Whether the rails are members that belong to the pattern. If not, others were there before. */
  readonly ownRails: boolean;
  /** What is used of rails that are not its own. All of it if there is none. */
  readonly stretches?: Stretches;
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
export function nextCount(pattern: Pattern, direction: number, mostSteps: number): number {
  const { kind, count } = pattern;
  return countOn(pattern, kind, count + direction * STEPS_AT_ONCE[kind], mostSteps);
}

/** The nearest count for a kind on these rails. Both sides of a mast share the limit. */
export function countOn(
  on: Pick<Pattern, 'rails' | 'ownRails'>,
  kind: PatternKind,
  about: number,
  mostSteps: number,
): number {
  return fittingCount(kind, about, mostSteps / placesOn(on, 1).length);
}

/** A count that makes steps about as long as the rails are apart. */
export function usualCount(kind: PatternKind, rails: Rails, mostSteps: number): number {
  const samples = 16;
  const counts = placesAlong(rails, samples).map(([a, b]) => {
    const apart = average(a.map(({ position }, i) => distance(position, b[i]?.position)));
    return Math.max(lengthOf(a), lengthOf(b)) / (apart * STEP_LENGTH[kind]);
  });
  return countOn({ rails, ownRails: false }, kind, Math.max(...counts), mostSteps);
}

/** The sides of a truss are divided evenly, whatever its shape, so that it reaches all its corners. */
function placesOn(
  { rails, ownRails, stretches }: Pick<Pattern, 'rails' | 'ownRails' | 'stretches'>,
  count: number,
) {
  return ownRails ? [placesOnEach(rails, count)] : placesAlong(rails, count, stretches);
}

/** The members of a pattern: first its rails, if they belong to it. None if there is no room. */
export function patternMembers(pattern: Pattern): Member[] {
  const { ownRails, height, material } = pattern;
  const thick = (rail: Rail): Rail => rail.map(({ position }) => ({ position, height }));
  const [a, b] = pattern.rails;
  const rails: Rails = ownRails ? [thick(a), thick(b)] : [a, b];
  const lines = linesOf({ ...pattern, rails }).filter(([from, to]) =>
    isInTheOpen(from.position, to.position, rails),
  );
  if (lines.length === 0) return [];
  const straight = (stations: Rail): Member => ({
    material,
    curve: 'straight',
    stations: [...thick(stations)],
  });
  const joined = [...lines.flat(), ...tipsOf(rails)];
  const sides = ownRails ? rails.flatMap((rail) => usedPart(rail, joined)) : [];
  return [...sides, ...lines].map(straight);
}

/** Where both rails end in the same place, and so are joined to each other. */
function tipsOf([a, b]: Rails): Station[] {
  const ends = [b[0], b.at(-1)];
  return [a[0], a.at(-1)].flatMap((end) =>
    end && ends.some((other) => distance(end.position, other?.position) < SAME_PLACE) ? [end] : [],
  );
}

/**
 * A rail from the first to the last place where something is joined to it, so that no end hangs
 * loose. None if that is one place, as at the top of a triangle.
 */
function usedPart(rail: Rail, joined: Station[]): Rail[] {
  const used = joined
    .map(({ position }) => ({ position, ...nearestAlong(rail, position) }))
    .filter((place) => place.distance < SAME_PLACE)
    .sort((a, b) => a.along - b.along);
  const [first, last] = [used[0], used.at(-1)];
  if (!first || !last) return [rail];
  if (last.along - first.along < SAME_PLACE) return [];
  return [[first, last].map(({ position }) => ({ position, height: rail[0]?.height ?? 0 }))];
}

/** Both ends of each member between the rails. */
function linesOf(pattern: Pattern): [Station, Station][] {
  const { kind, count } = pattern;
  const lines = placesOn(pattern, count).flatMap((places) => linesBetween(kind, count, places));
  // Both sides of a mast that does not touch the deck begin with the same one. Where a side of a truss
  // is only a point, lines that go to and fro are the same.
  const names = lines.map((line) =>
    line
      .map(({ position: { x, y } }) => `${x} ${y}`)
      .sort()
      .join(),
  );
  return lines.filter((_, i) => names.indexOf(names[i] ?? '') === i);
}

function linesBetween(
  kind: PatternKind,
  count: number,
  [a, b]: [Station[], Station[]],
): [Station, Station][] {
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

/** Whether enough of a line lies outside both rails to be of use. */
function isInTheOpen(from: Point, to: Point, rails: Rails): boolean {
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

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const averageHeight = (rail: Rail) => average(rail.map(({ position }) => position.y));

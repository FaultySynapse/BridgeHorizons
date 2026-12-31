import type { Point } from '../engine';
import { rounded } from './adjust';
import { addCopies } from './copies';
import { type Design, samePoint } from './design';
import type { Pattern } from './pattern';
import { changePattern, withoutLast } from './pattern-edits';
import {
  distance,
  type Rail,
  type RailEnd,
  railEnds,
  SAME_PLACE,
  WHOLE,
  withRailEnd,
} from './rails';

// The points that a new pattern is defined by, and how it changes with them: the four corners of a
// truss, the place of the first copy, or where a pattern begins and ends on each of the two members
// that it lies between.

/** A point of the new pattern, and what to tell its distance from while it moves. */
export interface PatternPoint {
  readonly at: Point;
  readonly from: Point;
}

export function patternPoints({ structure, pattern, copies }: Design): PatternPoint[] {
  if (pattern?.ownRails) {
    return pattern.rails.flatMap((rail) => {
      const [a, b] = [rail[0]?.position, rail.at(-1)?.position];
      return a && b
        ? [
            { at: a, from: b },
            { at: b, from: a },
          ]
        : [];
    });
  }
  if (pattern) return endsOf(pattern).map(({ at, other }) => ({ at, from: other }));
  if (!copies) return [];
  const places = copies.originals.flatMap((index) =>
    (structure.members[index]?.stations ?? []).map(({ position }) => position),
  );
  const from = { x: middle(places.map(({ x }) => x)), y: middle(places.map(({ y }) => y)) };
  return [{ at: sum(from, copies.step), from }];
}

/** Moves one of those points. The same design if nothing would be left of the pattern. */
export function movePatternPoint(design: Design, index: number, to: Point): Design {
  const point = patternPoints(design)[index];
  if (!point || samePoint(point.at, to)) return design;
  const { pattern } = design;
  if (!pattern) return moveCopies(design, { x: to.x - point.at.x, y: to.y - point.at.y });
  if (!pattern.ownRails) return moveEnd(design, pattern, index, to);
  const [a, b] = pattern.rails;
  const isLast = index % 2 === 1;
  return changePattern(design, {
    rails: index < 2 ? [withEnd(a, isLast, to), b] : [a, withEnd(b, isLast, to)],
  });
}

/** Kept for each pattern, because they are asked for at every move of the pointer. */
const knownEnds = new WeakMap<Pattern, RailEnd[]>();

function endsOf(pattern: Pattern): RailEnd[] {
  const ends = knownEnds.get(pattern) ?? railEnds(pattern.rails, pattern.stretches);
  knownEnds.set(pattern, ends);
  return ends;
}

/** Slides an end along its member. */
function moveEnd(design: Design, pattern: Pattern, index: number, to: Point): Design {
  const { rails, stretches = WHOLE } = pattern;
  const ends = endsOf(pattern);
  const pressed = ends[index];
  if (!pressed) return design;
  // Where the two members meet, both have an end. The one that gets nearer to the pointer is meant.
  const tries = ends.flatMap((end, i) => {
    if (distance(end.at, pressed.at) > SAME_PLACE) return [];
    const next = withRailEnd(rails, stretches, end, to);
    const at = next && railEnds(rails, next)[i]?.at;
    return next && at ? [{ next, off: distance(at, to) }] : [];
  });
  const [best] = tries.sort((a, b) => a.off - b.off);
  return best ? changePattern(design, { stretches: best.next }) : design;
}

function withEnd(rail: Rail, isLast: boolean, position: Point): Rail {
  const end = isLast ? rail.length - 1 : 0;
  return rail.map((station, i) => (i === end ? { ...station, position } : station));
}

/** Whether the new pattern has a place of its own. One between two members stays with them. */
export function canMovePattern({ pattern, copies }: Design): boolean {
  return pattern?.ownRails ?? copies !== null;
}

/** Moves the whole new pattern. Copies move away from what they are of, each further than the last. */
export function movePattern(design: Design, by: Point): Design {
  const { pattern } = design;
  if (by.x === 0 && by.y === 0) return design;
  if (!pattern) return moveCopies(design, by);
  if (!pattern.ownRails) return design;
  const moved = (rail: Rail): Rail =>
    rail.map((station) => ({ ...station, position: sum(station.position, by) }));
  const [a, b] = pattern.rails;
  const rails: Pattern['rails'] = [moved(a), moved(b)];
  return changePattern(design, { rails });
}

function moveCopies(design: Design, by: Point): Design {
  const { copies } = design;
  if (!copies) return design;
  const { originals, count, size } = copies;
  const step = sum(copies.step, by);
  const after = addCopies(withoutLast(design, size), { originals, step, count });
  return after.copies ? after : design;
}

const sum = (a: Point, b: Point): Point => ({ x: rounded(a.x + b.x), y: rounded(a.y + b.y) });
const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;

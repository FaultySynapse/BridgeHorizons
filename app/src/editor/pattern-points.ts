import type { Point } from '../engine';
import { rounded } from './adjust';
import { addCopies } from './copies';
import { type Design, samePoint } from './design';
import type { Pattern } from './pattern';
import { changePattern, withoutLast } from './pattern-edits';
import type { Rail } from './rails';

// The points that a new pattern is defined by, and how it changes with them: the four corners of a
// truss, or the place of the first copy. A pattern between two members that were there before has
// none of its own.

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
  const [a, b] = pattern.rails;
  const isLast = index % 2 === 1;
  return changePattern(design, {
    rails: index < 2 ? [withEnd(a, isLast, to), b] : [a, withEnd(b, isLast, to)],
  });
}

function withEnd(rail: Rail, isLast: boolean, position: Point): Rail {
  const end = isLast ? rail.length - 1 : 0;
  return rail.map((station, i) => (i === end ? { ...station, position } : station));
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

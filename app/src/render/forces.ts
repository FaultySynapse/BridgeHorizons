import type { AnalysisResult, Point, Vehicle, VehicleState } from '../engine';
import type { DrawnLoad } from './load-view';

/** An arrow to draw. */
export interface ForceArrow {
  tail: Point;
  tip: Point;
  /** Whether the ground pushes back, or something presses on the structure. */
  from: 'ground' | 'load';
}

/** What acts on a structure at one moment. */
export interface Acting {
  result: AnalysisResult;
  loads: readonly DrawnLoad[];
  vehicle: VehicleState | null;
}

export interface ForceScale {
  /** The force that is drawn `length` metres long, in newtons. */
  full: number;
  length: number;
}

/** m/s² */
const GRAVITY = 9.81;
/**
 * An arrow is as long as the square root of its force: twice as long for four times as much. In
 * proportion, a truck on a heavy bridge would be too short to compare its wheels.
 *
 * Shares of the full length. A weak force can still be seen, and a very strong one stays in view.
 */
const SHORTEST = 0.15;
const LONGEST = 2;
/** Anything weaker than this share of the full force is left out, such as the weight of a splinter. */
const NEGLIGIBLE = 0.001;

/** Numbers for each force in `weights` and `ground`. */
const NUMBERS = 6;

/** What is above the ground and presses on it, or the strongest push of the ground if that is more. */
export function fullForce({ result, loads }: Omit<Acting, 'vehicle'>): number {
  const weight = sum(sizes(result.weights));
  const carried = sum(loads.map(({ standing, mass }) => (standing ? mass * GRAVITY : 0)));
  return Math.max(weight + carried, ...sizes(result.ground));
}

/** In newtons. */
export function weightOf({ axles }: Vehicle): number {
  return GRAVITY * sum(axles.map(({ mass }) => mass));
}

/**
 * One arrow for each force, with movement enlarged as it is for the structure.
 *
 * A weight begins at the centre of what weighs. Everything else points at where it pushes.
 */
export function forceArrows(
  { result, loads, vehicle }: Acting,
  { full, length }: ForceScale,
  exaggeration: number,
): ForceArrow[] {
  const arrows: ForceArrow[] = [];
  const add = (
    from: ForceArrow['from'],
    at: Point,
    shift: Point,
    newtons: Point,
    begins: boolean,
  ) => {
    const size = Math.hypot(newtons.x, newtons.y);
    // Written so that nothing is drawn while there is no scale.
    if (!(size > NEGLIGIBLE * full)) return;
    const long = length * Math.min(Math.max(Math.sqrt(size / full), SHORTEST), LONGEST);
    const place = { x: at.x + exaggeration * shift.x, y: at.y + exaggeration * shift.y };
    const along = { x: (newtons.x / size) * long, y: (newtons.y / size) * long };
    arrows.push(
      begins
        ? { from, tail: place, tip: { x: place.x + along.x, y: place.y + along.y } }
        : { from, tail: { x: place.x - along.x, y: place.y - along.y }, tip: place },
    );
  };
  each(result.weights, (at, shift, newtons) => add('load', at, shift, newtons, true));
  each(result.ground, (at, shift, newtons) => add('ground', at, shift, newtons, false));
  for (const { foot, displacement, mass, standing } of loads) {
    if (standing) add('load', foot, displacement, { x: 0, y: -mass * GRAVITY }, false);
  }
  for (const { bottom, shift, onStructure } of vehicle?.wheels ?? []) {
    const at = { x: bottom.x - shift.x, y: bottom.y - shift.y };
    add('load', at, shift, onStructure, false);
  }
  return arrows;
}

function each(forces: Float32Array, use: (at: Point, shift: Point, newtons: Point) => void): void {
  for (let i = 0; i < forces.length; i += NUMBERS) {
    const [x = 0, y = 0, dx = 0, dy = 0, fx = 0, fy = 0] = forces.subarray(i, i + NUMBERS);
    use({ x, y }, { x: dx, y: dy }, { x: fx, y: fy });
  }
}

function sizes(forces: Float32Array): number[] {
  const found: number[] = [];
  each(forces, (_at, _shift, { x, y }) => found.push(Math.hypot(x, y)));
  return found;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

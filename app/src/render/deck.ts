import type { MemberArea, MemberShape } from '../engine';
import { runsWithin } from './axis-runs';
import { type Bar, stepsAlong } from './bracing';
import type { Place } from './layout';
import { topsOf } from './road-line';

/** PLACEHOLDER: sizes chosen by eye, in metres. */
const PLATE = 0.2;
const BEAM_SPACING = 2;
const BEAM_INSET = 0.3;
/** Of the height of the member. */
const BEAM_SHARE = 0.4;

/**
 * What lies between the two sides of a deck that is not solid: a plate under the road, held by
 * beams from side to side. For looks only.
 */
export function deckBetween(
  shape: MemberShape,
  { back }: Place,
): { plates: MemberArea[]; beams: Bar[] } {
  const tops = shape.areas.flatMap(topsOf);
  const thickness = Math.min(PLATE, ...shape.axis.map(({ height }) => height / 2));
  const plates: MemberArea[] = [];
  for (let i = 0; i < tops.length; i += 4) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = tops.slice(i, i + 4);
    const outline = [x0, y0, x0, y0 - thickness, x1, y1 - thickness, x1, y1];
    plates.push({ outline: new Float64Array(outline), holes: [] });
  }
  const steps = runsWithin(shape.axis, shape.areas).flatMap((run) =>
    stepsAlong(run, BEAM_SPACING, BEAM_INSET),
  );
  const beams = steps.map(({ position, height }) => ({
    from: { ...position, z: -back },
    to: { ...position, z: back },
    size: BEAM_SHARE * height,
  }));
  return { plates, beams };
}

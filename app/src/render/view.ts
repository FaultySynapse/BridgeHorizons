import type { Point } from '../engine';

/** Where the camera looks on the drawing plane, and from how far, in metres. */
export interface View {
  readonly target: Point;
  readonly distance: number;
}

const MIN_DISTANCE = 5;
const MAX_DISTANCE = 400;

/** Moves the view so that what was at `from` on the drawing plane appears at `to`. */
export function panView({ target, distance }: View, from: Point, to: Point): View {
  return { target: { x: target.x + from.x - to.x, y: target.y + from.y - to.y }, distance };
}

/** Zooms in by `scale` while `fixed` stays in the same place on screen. */
export function zoomView({ target, distance }: View, fixed: Point, scale: number): View {
  const next = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, distance / scale));
  const ratio = next / distance;
  return {
    target: {
      x: fixed.x + (target.x - fixed.x) * ratio,
      y: fixed.y + (target.y - fixed.y) * ratio,
    },
    distance: next,
  };
}

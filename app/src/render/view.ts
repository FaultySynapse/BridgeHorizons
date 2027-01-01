import type { Point } from '../engine';

/** Where the camera looks on the drawing plane, and from how far, in metres. */
export interface View {
  readonly target: Point;
  readonly distance: number;
}

/** Near enough to tell 5 cm apart on a phone held sideways. */
const MIN_DISTANCE = 1.25;
const MAX_DISTANCE = 1000;
/** Space left around a fitted structure, as a multiple of its size. */
const FIT_MARGIN = 1.2;
/** Fitting something small still shows its surroundings, in metres, so that drawing can go on. */
const MIN_FIT_SIZE = 10;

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

/** How large a metre is in the middle of a view this many pixels high. `fov` is upright, in degrees. */
export function pixelsPerMetre({ distance }: View, fov: number, height: number): number {
  return height / (2 * distance * Math.tan((fov * Math.PI) / 360));
}

/** A rectangle on the drawing plane, in metres. */
export interface Bounds {
  readonly min: Point;
  readonly max: Point;
}

/** All of a road from one point to another, and this far above and below both. */
export function spaceAround({ from, to }: { from: Point; to: Point }, reach: number): Bounds {
  return {
    min: { x: from.x, y: Math.min(from.y, to.y) - reach },
    max: { x: to.x, y: Math.max(from.y, to.y) + reach },
  };
}

/** The smallest that takes in both. */
export function around(a: Bounds, b: Bounds): Bounds {
  return {
    min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) },
    max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) },
  };
}

/** Centres the bounds and shows all of them. `verticalFov` is in degrees. */
export function fitBounds({ min, max }: Bounds, verticalFov: number, aspect: number): View {
  const tangent = Math.tan((verticalFov * Math.PI) / 360);
  const across = Math.max(max.x - min.x, MIN_FIT_SIZE) / 2 / (tangent * aspect);
  const up = Math.max(max.y - min.y, MIN_FIT_SIZE) / 2 / tangent;
  const target = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
  const distance = Math.max(across, up) * FIT_MARGIN;
  return { target, distance: Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, distance)) };
}

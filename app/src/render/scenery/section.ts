import { Mesh, PlaneGeometry } from 'three';
import { byPlace } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

/**
 * Where the ground is cut, as a share of how far the bridge comes forward. A little behind that, so
 * that members show where they reach into it.
 */
export const FACE = 0.998;
/**
 * The cut is a backdrop for what is built into the ground. Members of most materials are further back
 * than its face, and have to show all the same. So it is drawn before everything but the sky, and what lies
 * on it or comes forward from it, and then `behind` puts it out of the way of the bridge.
 */
export const DRAWN = {
  sky: -7,
  face: -6,
  footing: -4,
  buried: -3,
  ahead: -2.5,
  behind: -2,
} as const;
/** Metres that what is buried is in front of the face. */
export const BURIED_AT = 0.002;
/** Further than the view goes, in metres. */
const [ACROSS, DOWN] = [1600, 700];

/**
 * The cut through the ground from the bottom of the gap down, to below the view. The banks have the
 * same cut above that.
 */
export function section(place: Place, cut: SurfaceName): Mesh[] {
  const { floor, gap, room, surfaces } = place;
  const z = FACE * room.front;
  const face = new PlaneGeometry(ACROSS, DOWN).translate(gap.middle, floor - DOWN / 2, z);
  byPlace(face);
  const cutFace = new Mesh(face, surfaces(cut));
  cutFace.renderOrder = DRAWN.face;
  const behind = new Mesh(face.clone(), surfaces('behind'));
  behind.renderOrder = DRAWN.behind;
  return [cutFace, behind];
}

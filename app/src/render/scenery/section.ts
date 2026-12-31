import { Mesh, PlaneGeometry, Shape, ShapeGeometry, Vector2 } from 'three';
import { byPlace, type Spot } from './shapes';
import type { SurfaceName } from './surfaces';
import type { Place } from './template';

/**
 * Where the ground is cut, as a share of how far the bridge comes forward. A little behind that, so
 * that members show where they reach into it.
 */
export const FACE = 0.998;
/**
 * The cut is a backdrop for what is built into the ground. Members of most materials are further back
 * than its face, and have to show all the same. So it is drawn before everything but the sky, and what
 * lies on it or comes forward from it, and then `behind` puts it out of the way of the bridge.
 */
export const DRAWN = {
  sky: -7,
  face: -6,
  footing: -4,
  buried: -3,
  ahead: -2.5,
  behind: -2,
} as const;
/** Further than the view goes, in metres. */
const [ACROSS, DOWN] = [1600, 700];

/**
 * The cut through the ground from the bottom of the gap down, to below the view. The banks have the
 * same cut above that. Where there is water, it goes down to the `bed`, given from left to right.
 */
export function section(place: Place, cut: SurfaceName, bed: readonly Spot[] = []): Mesh[] {
  const { floor, gap, room, surfaces } = place;
  const z = FACE * room.front;
  const [left, right, bottom] = [gap.middle - ACROSS / 2, gap.middle + ACROSS / 2, floor - DOWN];
  const outline = [[left, bottom], [right, bottom], [right, floor], ...[...bed].reverse(), [left, floor]]; // biome-ignore format: a line
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  const face = new ShapeGeometry(shape).translate(0, 0, z);
  byPlace(face);
  const cutFace = new Mesh(face, surfaces(cut));
  cutFace.renderOrder = DRAWN.face;
  const lowest = Math.min(floor, ...bed.map(([, y]) => y));
  // Where a pier stands in the water too, but not the rest of the water, which one can look through from
  // below to what is further back.
  const piers = place.footings
    .filter(({ left, right }) => lowest < floor && left >= gap.left && right <= gap.right)
    .map(({ left, right }) =>
      new PlaneGeometry(right - left, floor - lowest).translate(
        (left + right) / 2,
        (floor + lowest) / 2,
        z,
      ),
    );
  const behind = [face.clone(), ...piers].map((part) => new Mesh(part, surfaces('behind')));
  for (const mesh of behind) mesh.renderOrder = DRAWN.behind;
  return [cutFace, ...behind];
}

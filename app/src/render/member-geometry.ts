import { ExtrudeGeometry, Path, Shape, Vector2 } from 'three';
import type { MemberArea, MemberShape, Outline } from '../engine';
import { followGrain, grainOf } from './grain';

/** Extrudes areas to a solid centred on the design plane (z = 0). */
export function memberGeometry(areas: readonly MemberArea[], width: number): ExtrudeGeometry {
  const shapes = areas.map(memberShape);
  const geometry = new ExtrudeGeometry(shapes, { depth: width, bevelEnabled: false });
  geometry.translate(0, 0, -width / 2);
  return geometry;
}

export function memberShape({ outline, holes }: MemberArea): Shape {
  const shape = new Shape(points(outline));
  shape.holes.push(...holes.map((hole) => new Path(points(hole))));
  return shape;
}

function points(ring: Outline): Vector2[] {
  const points: Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    points.push(new Vector2().fromArray(ring, i));
  }
  return points;
}

/**
 * The part of a member between two distances from the design plane, towards the player. Its texture
 * coordinates are in metres and follow its bends.
 */
export function slabGeometry(shape: MemberShape, back: number, front: number): ExtrudeGeometry {
  const geometry = memberGeometry(shape.areas, front - back);
  geometry.translate(0, 0, (back + front) / 2);
  followGrain(geometry, grainOf(shape.axis));
  return geometry;
}

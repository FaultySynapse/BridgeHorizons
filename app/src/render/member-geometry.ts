import { ExtrudeGeometry, Path, Shape, Vector2 } from 'three';
import type { MemberArea, Outline } from '../engine';

/** Extrudes a member to a solid centred on the design plane (z = 0). */
export function memberGeometry(area: MemberArea, width: number): ExtrudeGeometry {
  const geometry = new ExtrudeGeometry(memberShape(area), { depth: width, bevelEnabled: false });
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

/** The part of a member between two distances from the design plane, on the side of the player. */
export function slabGeometry(area: MemberArea, back: number, front: number): ExtrudeGeometry {
  const geometry = memberGeometry(area, front - back);
  geometry.translate(0, 0, (back + front) / 2);
  return geometry;
}

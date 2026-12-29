import { ExtrudeGeometry, Shape, Vector2 } from 'three';
import type { Point } from '../engine';

/** Extrudes a member outline to a solid centred on the design plane (z = 0). */
export function memberGeometry(outline: Point[], width: number): ExtrudeGeometry {
  const shape = new Shape(outline.map(({ x, y }) => new Vector2(x, y)));
  const geometry = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geometry.translate(0, 0, -width / 2);
  return geometry;
}

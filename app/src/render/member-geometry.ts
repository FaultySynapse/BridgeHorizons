import { ExtrudeGeometry, Shape, Vector2 } from 'three';
import type { Outline } from '../engine';

/** Extrudes a member outline to a solid centred on the design plane (z = 0). */
export function memberGeometry(outline: Outline, width: number): ExtrudeGeometry {
  const points: Vector2[] = [];
  for (let i = 0; i < outline.length; i += 2) {
    points.push(new Vector2().fromArray(outline, i));
  }
  const shape = new Shape(points);
  const geometry = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geometry.translate(0, 0, -width / 2);
  return geometry;
}

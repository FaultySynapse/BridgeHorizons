import {
  CylinderGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import type { Bar } from './bracing';

/** A round bar of 1 m, along y. All bars share it, so nobody may dispose of it. */
const BAR = new CylinderGeometry(0.5, 0.5, 1, 12, 1, true);
const UP = new Vector3(0, 1, 0);

/** Draws bars. Dispose of the mesh when done, but not of its geometry. */
export function barMesh(bars: readonly Bar[], surface: Material): InstancedMesh {
  const mesh = new InstancedMesh(BAR, surface, bars.length);
  for (const [i, bar] of bars.entries()) mesh.setMatrixAt(i, placeOf(bar));
  return mesh;
}

/** Turns, stretches and moves the bar of 1 m into this one. */
export function placeOf({ from, to, size }: Bar): Matrix4 {
  const start = new Vector3(from.x, from.y, from.z);
  const way = new Vector3(to.x, to.y, to.z).sub(start);
  const length = way.length();
  const middle = start.addScaledVector(way, 0.5);
  const turn = new Quaternion().setFromUnitVectors(UP, way.divideScalar(length));
  return new Matrix4().compose(middle, turn, new Vector3(size, length, size));
}

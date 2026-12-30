import { type InstancedMesh, Matrix4, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisResult } from '../engine';
import type { Tie } from './bracing';
import { MovingBracing } from './moving-bracing';

/** Two members of 2 m by 1 m, one above the other. */
const mesh = {
  nodes: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1, 0, 5, 2, 5, 2, 6, 0, 6]),
  triangles: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
  members: new Uint32Array([2, 4]),
};
const moved = (displacements: number[]) =>
  ({ displacements: new Float64Array(displacements) }) as unknown as AnalysisResult;
const tie = (member: number, x0: number, x1: number, y: number): Tie => ({
  member,
  from: { x: x0, y, z: -2 },
  to: { x: x1, y, z: 2 },
  size: 0.1,
});

/** Both ends of a bar as drawn, or null if it is gone. */
function ends(bracing: MovingBracing, i = 0) {
  const matrix = new Matrix4();
  (bracing.object.children[0] as InstancedMesh).getMatrixAt(i, matrix);
  if (matrix.determinant() === 0) return null;
  return [-0.5, 0.5].map((y) => {
    const at = new Vector3(0, y, 0).applyMatrix4(matrix).toArray();
    return at.map((value) => Math.round(value * 1e4) / 1e4);
  });
}

test('bars move with the material at both of their ends', () => {
  const bracing = new MovingBracing();
  bracing.set(mesh, [tie(0, 0, 2, 0.5)]);
  // The right end of the first member goes down.
  bracing.move(moved([0, 0, 0, -0.1, 0, -0.1, 0, 0, 9, 9, 9, 9, 9, 9, 9, 9]), 10);
  expect(ends(bracing)).toEqual([
    [0, 0.5, -2],
    [2, -0.5, 2],
  ]);
});

test('a bar goes once its ends have broken apart, and comes back in reverse', () => {
  const bracing = new MovingBracing();
  bracing.set(mesh, [tie(0, 0, 2, 0.5), tie(1, 1, 1, 5.5)]);
  const slightly = [0, 0, 0.2, 0, 0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  bracing.move(moved(slightly), 10);
  expect(ends(bracing, 0)).not.toBeNull();
  const apart = [0, 0, 0.4, 0, 0.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  bracing.move(moved(apart), 1);
  expect(ends(bracing, 0)).toBeNull();
  expect(ends(bracing, 1)).not.toBeNull();
  bracing.move(moved(new Array(16).fill(0)), 1);
  expect(ends(bracing, 0)).not.toBeNull();
});

test('leaves out bars that are not on their own member, but keeps the others right', () => {
  const bracing = new MovingBracing();
  bracing.set(mesh, [tie(0, 1, 1, 5.5), tie(1, 1, 1, 5.5)]);
  bracing.move(moved(new Array(16).fill(0)), 1);
  expect((bracing.object.children[0] as InstancedMesh).count).toBe(1);
  expect(ends(bracing)).toEqual([
    [1, 5.5, -2],
    [1, 5.5, 2],
  ]);
  bracing.set(null, []);
  expect(bracing.object.children).toEqual([]);
});

import type { Mesh } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisMesh, AnalysisResult, JointShape, PartId } from '../engine';
import { FailedJointView } from './failed-joint-view';

const mesh = (nodes: number[], triangles: number[]): AnalysisMesh => ({
  nodes: new Float64Array(nodes),
  triangles: new Uint32Array(triangles),
  members: new Uint32Array([triangles.length / 3]),
});
const square = [0, 0, 1, 0, 1, 1, 0, 1];
const whole = mesh(square, [0, 1, 2, 0, 2, 3]);
/** The same, once the upper triangle has come off. */
const broken = mesh([...square, 0, 0, 1, 1], [0, 1, 2, 4, 5, 3]);

const moved = (displacements: number[]) =>
  ({ displacements: new Float32Array(displacements) }) as unknown as AnalysisResult;
const joint = (kept: PartId) =>
  ({
    kept,
    region: { outline: new Float64Array([0, 0, 0.5, 0, 0.5, 1, 0, 1]), holes: [] },
  }) as unknown as JointShape;

/** The bounds of each mark. */
function marks(view: FailedJointView) {
  return view.object.children.map((child) => {
    const { geometry } = child as Mesh;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox ?? {};
    return [min?.x, min?.y, max?.x, max?.y].map((value) => Number(value?.toFixed(5)));
  });
}

test('a mark moves with the member that keeps the space, as far as movement is enlarged', () => {
  const view = new FailedJointView();
  view.setMesh(whole);
  view.setResult(moved([0, 0, 0, 0, 0, 0, 0, 0]));
  view.setExaggeration(1);
  view.set([joint({ member: 0 }), joint({ anchor: 0 })]);
  expect(marks(view)).toEqual([
    [0, 0, 0.5, 1],
    [0, 0, 0.5, 1],
  ]);
  view.setResult(moved([2, 1, 2, 1, 2, 1, 2, 1]));
  expect(marks(view)).toEqual([
    [2, 1, 2.5, 2],
    [0, 0, 0.5, 1],
  ]);
  view.setExaggeration(10);
  expect(marks(view)[0]).toEqual([20, 10, 20.5, 11]);
  view.set([]);
  expect(marks(view)).toEqual([]);
});

test('a mark breaks along with its member', () => {
  const view = new FailedJointView();
  view.setMesh(whole);
  view.setExaggeration(1);
  view.set([joint({ member: 0 })]);
  view.setResult(moved([0, 0, 0, 0, 0, 0, 0, 0]));
  view.setMesh(broken);
  // Its old place would be wrong on this mesh.
  expect(view.object.visible).toBe(false);
  view.setResult(moved([0, 0, 0, 0, 0, 0, 0, 5, 0, 5, 0, 5]));
  expect(view.object.visible).toBe(true);
  expect(marks(view)).toEqual([[0, 0, 0.5, 6]]);
  view.setMesh(null);
  expect(view.object.visible).toBe(false);
});

test('marks of both kinds have the same attributes, so that one shader draws them', () => {
  const view = new FailedJointView();
  view.setMesh(whole);
  view.set([joint({ member: 0 }), joint({ anchor: 0 })]);
  const [moving, still] = view.object.children.map((child) => (child as Mesh).geometry);
  expect(moving?.hasAttribute('normal')).toBe(true);
  expect(still?.hasAttribute('normal')).toBe(true);
});

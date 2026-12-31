import { type BufferAttribute, Mesh } from 'three';
import { expect, test } from 'vitest';
import type { AnalysisMesh, AnalysisResult } from '../engine';
import type { Piece } from './dress/pieces';
import { GroundView } from './ground-view';

/** A block of 2 m by 1 m in two squares, which can have come apart in the middle. */
function ground(isBroken: boolean): AnalysisMesh {
  const right = isBroken ? [6, 7] : [2, 3];
  return {
    nodes: new Float64Array(),
    triangles: new Uint32Array(),
    pilingNodes: new Float64Array([
      0,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      2,
      0,
      2,
      1,
      ...(isBroken ? [1, 0, 1, 1] : []),
    ]),
    pilingTriangles: new Uint32Array([
      0,
      2,
      3,
      0,
      3,
      1,
      right[0] ?? 0,
      4,
      5,
      right[0] ?? 0,
      5,
      right[1] ?? 0,
    ]),
    // The first anchor is of soil.
    pilingAnchors: new Uint32Array([0, 4]),
  };
}

const PIECE: Piece = {
  surface: 'ground',
  area: { outline: new Float64Array([0, 0, 2, 0, 2, 1, 0, 1]), holes: [] },
  back: 0,
  front: 2,
  grain: ({ x, y }) => [x, y],
  members: [1],
  isBody: true,
};

function farthest(view: GroundView): number {
  let most = 0;
  view.object.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    const at = object.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < at.count; i++) most = Math.max(most, at.getX(i));
  });
  return most;
}

/** The right half has moved this far. */
const moved = (nodes: readonly number[], count: number, by: number) => {
  const pilingDisplacements = new Float32Array(2 * count);
  for (const node of nodes) pilingDisplacements[2 * node] = by;
  return { pilingDisplacements } as AnalysisResult;
};

test('hard ground stands still until it cracks, and then its pieces move', () => {
  const view = new GroundView();
  view.set([PIECE]);
  view.setMesh(ground(false));
  view.move(moved([4, 5], 6, 1), 1);
  expect(farthest(view)).toBeCloseTo(2);

  view.setMesh(ground(true));
  view.move(moved([4, 5, 6, 7], 8, 1), 1);
  expect(farthest(view)).toBeCloseTo(3);
  view.move(moved([4, 5, 6, 7], 8, 1), 2);
  expect(farthest(view)).toBeCloseTo(4);

  // The bridge can be drawn anew while a test stands still.
  view.set([PIECE]);
  expect(farthest(view)).toBeCloseTo(4);

  // As when the player goes back to building.
  view.setMesh(null);
  expect(farthest(view)).toBeCloseTo(2);
});

test('what a crack will show is ready before anything breaks', () => {
  const view = new GroundView();
  view.set([PIECE]);
  view.setMesh(ground(false));
  const readied: Mesh[] = [];
  view.object.traverseVisible((object) => {
    if (object instanceof Mesh && !object.frustumCulled) readied.push(object);
  });
  expect(readied).toHaveLength(1);
});

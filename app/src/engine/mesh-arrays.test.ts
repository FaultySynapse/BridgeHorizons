import { expect, test } from 'vitest';
import { meshArrays, resultArrays } from './mesh-arrays';

test('includes the ground, if there is any', () => {
  const nodes = new Float64Array(6);
  const triangles = new Uint32Array(3);
  const [soilNodes, soilTriangles] = [new Float64Array(8), new Uint32Array(6)];
  const soilAnchors = new Uint32Array(1);
  expect(meshArrays({ nodes, triangles })).toEqual([nodes, triangles]);
  const all = meshArrays({ nodes, triangles, soilNodes, soilTriangles, soilAnchors });
  expect(all).toHaveLength(5);
  expect(all).toContain(soilNodes);
  expect(all).toContain(soilTriangles);
  expect(all).toContain(soilAnchors);
  const [pilingNodes, pilingTriangles] = [new Float64Array(6), new Uint32Array(3)];
  const pilingAnchors = new Uint32Array(1);
  const pilings = { pilingNodes, pilingTriangles, pilingAnchors };
  expect(meshArrays({ nodes, triangles, ...pilings })).toEqual([
    nodes,
    triangles,
    ...Object.values(pilings),
  ]);

  const some = new Float32Array(1);
  const result = { stress: some, strain: some, displacements: some, weights: some, ground: some };
  expect(resultArrays(result)).toHaveLength(5);
  const soil = new Float32Array(12);
  expect(resultArrays({ ...result, soil })).toContain(soil);
  expect(resultArrays({ ...result, pilingDisplacements: soil })).toContain(soil);
});

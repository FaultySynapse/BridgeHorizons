import { expect, test } from 'vitest';
import { meshArrays, resultArrays } from './mesh-arrays';

test('includes the soil, if there is any', () => {
  const nodes = new Float64Array(6);
  const triangles = new Uint32Array(3);
  const [soilNodes, soilTriangles] = [new Float64Array(8), new Uint32Array(6)];
  expect(meshArrays({ nodes, triangles })).toEqual([nodes, triangles]);
  const all = meshArrays({ nodes, triangles, soilNodes, soilTriangles });
  expect(all).toHaveLength(4);
  expect(all).toContain(soilNodes);
  expect(all).toContain(soilTriangles);

  const some = new Float32Array(1);
  const result = { stress: some, strain: some, displacements: some, weights: some, ground: some };
  expect(resultArrays(result)).toHaveLength(5);
  const soil = new Float32Array(12);
  expect(resultArrays({ ...result, soil })).toContain(soil);
});

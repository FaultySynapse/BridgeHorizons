import type { AnalysisMesh, AnalysisResult } from './types';

/** Everything in a mesh that takes up memory. */
export function meshArrays(mesh: AnalysisMesh) {
  const { nodes, triangles, road, members, soilNodes, soilTriangles, soilAnchors } = mesh;
  const { pilingNodes, pilingTriangles, pilingAnchors } = mesh;
  return [
    nodes,
    triangles,
    road,
    members,
    soilNodes,
    soilTriangles,
    soilAnchors,
    pilingNodes,
    pilingTriangles,
    pilingAnchors,
  ].filter((array) => array !== undefined);
}

/** The same for a result. */
export function resultArrays(result: AnalysisResult) {
  const { stress, strain, displacements, weights, ground, soil, pilingDisplacements } = result;
  return [stress, strain, displacements, weights, ground, soil, pilingDisplacements].filter(
    (array) => array !== undefined,
  );
}

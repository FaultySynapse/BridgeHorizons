import type { AnalysisMesh } from './types';

/** Everything in a mesh that takes up memory. */
export function meshArrays({ nodes, triangles, road, members }: AnalysisMesh) {
  return [nodes, triangles, ...(road ? [road] : []), ...(members ? [members] : [])];
}

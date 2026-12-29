import type { AnalysisMesh, AnalysisResult } from '../engine';

/** A place in the material of an analysed structure, which moves along with it. */
export interface Spot {
  /** The number of the triangle that it is in. A break changes nodes, but not the triangles. */
  triangle: number;
  /** How much each of the triangle's nodes counts. Together 1. */
  weights: [number, number, number];
  /** Metres towards the viewer from the middle of the structure. */
  z: number;
}

/** What a spot shows, with movement in metres. */
export interface SpotValues {
  x: number;
  y: number;
  /** Shares of what the material can take. */
  tension: number;
  compression: number;
  /** Shares of its length. */
  longer: number;
  shorter: number;
}

/** The spot at a mix of nodes that lie on one triangle, or null if none has them all. */
export function spotAt({ triangles }: AnalysisMesh, mix: Map<number, number>, z: number) {
  const nodes = [...mix.keys()];
  for (let i = 0; i < triangles.length; i += 3) {
    const corners = triangles.subarray(i, i + 3);
    if (!nodes.every((node) => corners.includes(node))) continue;
    const [a = 0, b = 0, c = 0] = [...corners].map((node) => mix.get(node) ?? 0);
    const spot: Spot = { triangle: i / 3, weights: [a, b, c], z };
    return spot;
  }
  return null;
}

/** Blends between the nodes as the picture does. */
export function valuesAt(
  { weights, triangle }: Spot,
  { nodes, triangles }: AnalysisMesh,
  { stress, strain, displacements }: AnalysisResult,
  exaggeration: number,
): SpotValues {
  const blend = (values: ArrayLike<number>, part: 0 | 1) =>
    weights.reduce(
      (sum, weight, corner) =>
        sum + weight * (values[2 * (triangles[3 * triangle + corner] ?? 0) + part] ?? 0),
      0,
    );
  return {
    x: blend(nodes, 0) + exaggeration * blend(displacements, 0),
    y: blend(nodes, 1) + exaggeration * blend(displacements, 1),
    tension: blend(stress, 0),
    compression: blend(stress, 1),
    longer: blend(strain, 0),
    shorter: blend(strain, 1),
  };
}

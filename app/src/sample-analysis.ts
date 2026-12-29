import type { AnalysisMesh, AnalysisResult, Structure } from './engine';

// PLACEHOLDER: the beam behind `sample-test.ts`. Delete both when #44 delivers real tests.

export interface SampleAnalysis {
  structure: Structure;
  mesh: AnalysisMesh;
  result: AnalysisResult;
}

export const SAMPLE = {
  /** Metres. */
  span: 22,
  depth: 2,
  /** Peak stress as a share of the limit. Above 1, so that overload shows too. */
  peak: 1.2,
  /** Stress at the limit over Young's modulus. */
  limitStrain: 0.001,
};

/**
 * A beam resting on its two ends under an even load, from simple beam theory.
 * Only bending is included, so the ends show no stress.
 */
export function sampleAnalysis(): SampleAnalysis {
  const { span, depth, peak, limitStrain } = SAMPLE;
  const [along, across] = [80, 8];
  const nodes: number[] = [];
  const stress: number[] = [];
  const displacements: number[] = [];
  // Curvature at midspan. The rest follows from integrating the bending moment twice.
  const curvature = (peak * limitStrain) / (depth / 2);
  for (let i = 0; i <= along; i++) {
    for (let j = 0; j <= across; j++) {
      const s = i / along;
      const y = (j / across - 0.5) * depth;
      const slope = -curvature * span * (1 / 3 - 2 * s ** 2 + (4 / 3) * s ** 3);
      const drop = -curvature * span ** 2 * (s / 3 - (2 / 3) * s ** 3 + s ** 4 / 3);
      nodes.push((s - 0.5) * span, y);
      // The underside stretches, so tension is where y is negative.
      stress.push(((-peak * y) / (depth / 2)) * 4 * s * (1 - s));
      displacements.push(-y * slope, drop);
    }
  }

  const triangles: number[] = [];
  const rows = across + 1;
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * rows + j;
      triangles.push(a, a + rows, a + rows + 1, a, a + rows + 1, a + 1);
    }
  }

  const ends = [-span / 2, span / 2].map((x) => ({ position: { x, y: 0 }, height: depth }));
  return {
    structure: { members: [{ material: 'steel', curve: 'straight', stations: ends }], joints: [] },
    mesh: { nodes: new Float64Array(nodes), triangles: new Uint32Array(triangles) },
    result: { stress: new Float32Array(stress), displacements: new Float64Array(displacements) },
  };
}

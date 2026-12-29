import { AnalysisProblem, OwnWeight } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Analysis, AnalysisMesh, AnalysisRequest, AnalysisResult } from './types';

function analyse({ structure, site, width }: AnalysisRequest): Analysis {
  try {
    const answer = new OwnWeight(structure, site, width);
    // The core copies each array into its own buffer, which is never shared.
    const mesh = { nodes: answer.nodes, triangles: answer.triangles } as AnalysisMesh;
    const result = {
      stress: answer.stress,
      displacements: answer.displacements,
    } as AnalysisResult;
    answer.free();
    return { possible: true, mesh, result };
  } catch (error) {
    if (!(error instanceof AnalysisProblem)) throw error;
    const { reason, member } = error;
    error.free();
    return { possible: false, reason, member: member ?? null };
  }
}

serve(analyse, (analysis) => {
  if (!analysis.possible) return [];
  const { mesh, result } = analysis;
  return [mesh.nodes, mesh.triangles, result.stress, result.displacements].map((a) => a.buffer);
});

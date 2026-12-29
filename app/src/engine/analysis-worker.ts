import { AnalysisProblem, LoadableStructure } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type {
  Analysis,
  AnalysisMesh,
  AnalysisRequest,
  AnalysisResult,
  Standing,
  TestLoad,
} from './types';

/** The last structure, kept so that moving a load does not start all over. */
let kept: { key: string; structure: LoadableStructure } | null = null;

function prepare({ structure, site, width }: AnalysisRequest): LoadableStructure {
  const key = JSON.stringify([structure, site, width]);
  if (kept?.key !== key) {
    // Freed first, because there may not be room for two.
    kept?.structure.free();
    kept = null;
    kept = { key, structure: new LoadableStructure(structure, site, width) };
  }
  return kept.structure;
}

function analyse(request: AnalysisRequest): Analysis {
  try {
    const structure = prepare(request);
    const answer = structure.under(request.loads);
    // The core copies each array into its own buffer, which is never shared.
    const mesh = { nodes: structure.nodes, triangles: structure.triangles } as AnalysisMesh;
    const result = {
      stress: answer.stress,
      displacements: answer.displacements,
    } as AnalysisResult;
    const standing = readStanding(request.loads, answer.standing);
    answer.free();
    return { possible: true, mesh, result, standing };
  } catch (error) {
    if (!(error instanceof AnalysisProblem)) throw error;
    const { reason, member } = error;
    error.free();
    return { possible: false, reason, member: member ?? null };
  }
}

/** `values` has four numbers for each load. */
function readStanding(
  loads: readonly TestLoad[],
  values: Float64Array,
): Map<number, Standing | null> {
  return new Map(
    loads.map(({ id }, index) => {
      const [x = 0, y = 0, dx = 0, dy = 0] = values.subarray(4 * index, 4 * index + 4);
      const standing = { position: { x, y }, displacement: { x: dx, y: dy } };
      return [id, Number.isNaN(x) ? null : standing];
    }),
  );
}

serve(analyse, (analysis) => {
  if (!analysis.possible) return [];
  const { mesh, result } = analysis;
  return [mesh.nodes, mesh.triangles, result.stress, result.displacements].map((a) => a.buffer);
});

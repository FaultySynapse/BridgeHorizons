import { Kept } from './kept';
import { meshArrays, resultArrays } from './mesh-arrays';
import { AnalysisProblem, LoadableStructure } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type {
  AnalysisMesh,
  AnalysisReply,
  AnalysisRequest,
  AnalysisResult,
  Standing,
  TestLoad,
} from './types';

/** The last structure, so that moving a load does not start all over. */
const kept = new Kept<LoadableStructure>();
/** The structure whose mesh the app already has. */
let sent: LoadableStructure | null = null;

function analyse({ structure, loads, site, width, route }: AnalysisRequest): AnalysisReply {
  try {
    const key = JSON.stringify([structure, site, width, route]);
    const loadable = kept.get(key, () => new LoadableStructure(structure, site, width, route));
    const answer = loadable.under(loads);
    // The core copies each array into its own buffer, which is never shared.
    const result = {
      stress: answer.stress,
      strain: answer.strain,
      displacements: answer.displacements,
      weights: answer.weights,
      ground: answer.ground,
      soil: answer.soil,
      pilingDisplacements: answer.pilingDisplacements,
    } as AnalysisResult;
    const standing = readStanding(loads, answer.standing);
    const bonds = readBonds(answer.bonds);
    answer.free();
    let mesh: AnalysisMesh | null = null;
    if (sent !== loadable) {
      const { nodes, triangles, road, members, soilNodes, soilTriangles, soilAnchors } = loadable;
      const { pilingNodes, pilingTriangles, pilingAnchors } = loadable;
      mesh = {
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
      } as AnalysisMesh;
      sent = loadable;
    }
    return { possible: true, mesh, result, sag: loadable.sag, standing, bonds };
  } catch (error) {
    if (!(error instanceof AnalysisProblem)) {
      // The core may have crashed halfway, so start afresh next time.
      kept.drop();
      throw error;
    }
    const { reason, member } = error;
    error.free();
    return { possible: false, reason, member: member ?? null };
  }
}

/** `values` has two numbers for each joint that can give way. */
function readBonds(values: Float64Array): Map<number, number> {
  return new Map(
    Array.from({ length: values.length / 2 }, (_, i) => [
      values[2 * i] as number,
      values[2 * i + 1] as number,
    ]),
  );
}

/** `values` has four numbers for each load. */
function readStanding(
  loads: readonly TestLoad[],
  values: Float64Array,
): Map<number, Standing | null> {
  return new Map(
    loads.map(({ id, position: asked }, index) => {
      const [x = 0, y = 0, dx = 0, dy = 0] = values.subarray(4 * index, 4 * index + 4);
      const standing = { asked, position: { x, y }, displacement: { x: dx, y: dy } };
      return [id, Number.isNaN(x) ? null : standing];
    }),
  );
}

serve(analyse, (analysis) => {
  if (!analysis.possible) return [];
  const { mesh, result } = analysis;
  return [...(mesh ? meshArrays(mesh) : []), ...resultArrays(result)].map(({ buffer }) => buffer);
});

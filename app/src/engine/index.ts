import { LatestClient } from './latest-client';
import type {
  Analysis,
  AnalysisRequest,
  Evaluation,
  EvaluationRequest,
  Site,
  Structure,
} from './types';

export type {
  Analysis,
  AnalysisMesh,
  AnalysisResult,
  Anchor,
  CurveType,
  Evaluation,
  MaterialId,
  Member,
  MemberShape,
  Outline,
  Point,
  Site,
  Station,
  Structure,
} from './types';

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  /**
   * Shape and cost of a structure. Safe to call on every edit: resolves to `null` if a newer call
   * replaced this one before it started.
   */
  evaluate(structure: Structure, width: number): Promise<Evaluation | null>;

  /**
   * What a structure does under its own weight. Runs apart from `evaluate`, so neither holds up
   * the other. Resolves to `null` in the same case.
   */
  analyse(structure: Structure, site: Site, width: number): Promise<Analysis | null>;
}

/** Starts the core in workers. If it cannot load, the first call rejects. */
export function startEngine(): Engine {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const evaluations = new LatestClient<EvaluationRequest, Evaluation>(worker);
  // Loads only when first needed, because many visits never analyse anything.
  let analyses: LatestClient<AnalysisRequest, Analysis> | undefined;
  return {
    evaluate: (structure, width) => evaluations.request({ structure, width }),
    analyse(structure, site, width) {
      analyses ??= new LatestClient(
        new Worker(new URL('./analysis-worker.ts', import.meta.url), { type: 'module' }),
      );
      return analyses.request({ structure, site, width });
    },
  };
}

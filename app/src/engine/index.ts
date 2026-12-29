import { LatestClient } from './latest-client';
import type { Evaluation, EvaluationRequest, Structure } from './types';

export type {
  AnalysisMesh,
  AnalysisResult,
  CurveType,
  Evaluation,
  MaterialId,
  Member,
  MemberShape,
  Outline,
  Point,
  Station,
  Structure,
  TestFrame,
  TestRecording,
} from './types';

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  /**
   * Shape and cost of a structure. Safe to call on every edit: resolves to `null` if a newer call
   * replaced this one before it started.
   */
  evaluate(structure: Structure, width: number): Promise<Evaluation | null>;
}

/** Starts the core in a worker. If it cannot load, the first call rejects. */
export function startEngine(): Engine {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const evaluations = new LatestClient<EvaluationRequest, Evaluation>(worker);
  return { evaluate: (structure, width) => evaluations.request({ structure, width }) };
}

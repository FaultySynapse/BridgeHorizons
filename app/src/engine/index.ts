import { LatestClient } from './latest-client';
import type {
  Evaluation,
  EvaluationRequest,
  HeightProfile,
  Member,
  ProfileRequest,
  Structure,
} from './types';

export type {
  AnalysisMesh,
  AnalysisResult,
  CurveType,
  Evaluation,
  HeightProfile,
  MaterialId,
  Member,
  MemberShape,
  Outline,
  Point,
  Route,
  Station,
  Structure,
  TestFrame,
  TestRecording,
  Vehicle,
  VehicleState,
} from './types';

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  /**
   * Shape and cost of a structure. Safe to call on every edit: resolves to `null` if a newer call
   * replaced this one before it started.
   */
  evaluate(structure: Structure, width: number): Promise<Evaluation | null>;

  /**
   * The member with its heights filled in. An arch gives a member of two points one in the middle.
   * Resolves to `null` if a newer call replaced this one before it started.
   */
  withHeightProfile(member: Member, profile: HeightProfile): Promise<Member | null>;
}

/**
 * Starts the core, with a worker for each kind of question. If it cannot load, the first call
 * rejects.
 */
export function startEngine(): Engine {
  const evaluations = new LatestClient<EvaluationRequest, Evaluation>(
    new Worker(new URL('./evaluation-worker.ts', import.meta.url), { type: 'module' }),
  );
  const profiles = new LatestClient<ProfileRequest, Member>(
    new Worker(new URL('./profile-worker.ts', import.meta.url), { type: 'module' }),
  );
  return {
    evaluate: (structure, width) => evaluations.request({ structure, width }),
    withHeightProfile: (member, profile) => profiles.request({ member, profile }),
  };
}

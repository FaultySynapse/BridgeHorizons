import { LatestClient } from './latest-client';
import type {
  Analysis,
  AnalysisRequest,
  Evaluation,
  EvaluationRequest,
  HeightProfile,
  Member,
  ProfileRequest,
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
  HeightProfile,
  JointSetting,
  JointType,
  MaterialId,
  Member,
  MemberArea,
  MemberShape,
  Outline,
  PartId,
  Point,
  Route,
  Site,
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
   * Shape and cost of a structure on its site. Safe to call on every edit: resolves to `null` if a newer call
   * replaced this one before it started.
   */
  evaluate(structure: Structure, site: Site, width: number): Promise<Evaluation | null>;

  /**
   * The member with its heights filled in. An arch gives a member of two points one in the middle.
   * Resolves to `null` if a newer call replaced this one before it started.
   */
  withHeightProfile(member: Member, profile: HeightProfile): Promise<Member | null>;

  /**
   * What a structure does under its own weight. Runs apart from `evaluate`, so neither holds up
   * the other. Resolves to `null` in the same case.
   */
  analyse(structure: Structure, site: Site, width: number): Promise<Analysis | null>;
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
  // Loads only when first needed, because many visits never analyse anything.
  let analyses: LatestClient<AnalysisRequest, Analysis> | undefined;
  return {
    evaluate: (structure, site, width) => evaluations.request({ structure, site, width }),
    withHeightProfile: (member, profile) => profiles.request({ member, profile }),
    analyse(structure, site, width) {
      analyses ??= new LatestClient(
        new Worker(new URL('./analysis-worker.ts', import.meta.url), { type: 'module' }),
      );
      return analyses.request({ structure, site, width });
    },
  };
}

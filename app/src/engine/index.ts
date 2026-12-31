import { LatestClient } from './latest-client';
import { runTest } from './run-test';
import type {
  Analysis,
  AnalysisMesh,
  AnalysisReply,
  AnalysisRequest,
  Challenge,
  Evaluation,
  EvaluationRequest,
  Handbook,
  HeightProfile,
  Member,
  ProfileRequest,
  Route,
  Site,
  Structure,
  TestLoad,
  TestMessage,
  TestSetting,
} from './types';

export type {
  Achievement,
  AchievementStanding,
  Analysis,
  AnalysisMesh,
  AnalysisResult,
  Anchor,
  Challenge,
  Clearance,
  CostBreakdown,
  CostLine,
  CurveType,
  Evaluation,
  FailureReason,
  GoalPart,
  GroundMaterial,
  Handbook,
  HeightProfile,
  JointSetting,
  JointShape,
  JointType,
  MaterialEntry,
  MaterialId,
  Member,
  MemberArea,
  MemberPart,
  MemberShape,
  Outcome,
  Outline,
  PartId,
  Passing,
  PathType,
  Placement,
  Point,
  PresetShape,
  Rectangle,
  Road,
  Route,
  ShapeType,
  Site,
  Standing,
  Station,
  Structure,
  Supply,
  TestFrame,
  TestLoad,
  TestMessage,
  TestRecording,
  TestReport,
  TestSetting,
  Trim,
  Vehicle,
  VehicleState,
} from './types';

/** What a design is judged by. */
export type Asked = Pick<Challenge, 'goal' | 'achievements'>;

const NOTHING: Asked = { goal: [], achievements: [] };

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  /**
   * Shape and cost of a structure on its site, how it does on what is asked of it before
   * any test, and the road that vehicles on a route would take. With `parts`, also the parts of members that others split them
   * into. Safe to call on every edit: resolves to `null` if a newer
   * call replaced this one before it started.
   */
  evaluate(
    structure: Structure,
    site: Site,
    width: number,
    asked?: Asked,
    route?: Route,
    parts?: boolean,
  ): Promise<Evaluation | null>;

  /**
   * The member with its heights filled in. An arch gives a member of two points one in the middle.
   * Resolves to `null` if a newer call replaced this one before it started.
   */
  withHeightProfile(member: Member, profile: HeightProfile): Promise<Member | null>;

  /**
   * What a structure does under its own weight and test loads. When only the loads differ from
   * the last call, it is quick and the mesh is the same object. Runs apart from `evaluate`, so
   * neither holds up the other. Resolves to `null` in the same case.
   */
  analyse(
    structure: Structure,
    loads: readonly TestLoad[],
    site: Site,
    width: number,
    route: Route,
  ): Promise<Analysis | null>;

  /**
   * Tests a structure from start to end, and calls `receive` with each part once it is ready.
   * Returns how to end it early, after which nothing more is received.
   */
  test(
    structure: Structure,
    setting: TestSetting,
    receive: (message: TestMessage) => void,
  ): () => void;

  /** The numbers behind materials and joints on a site. Keep the answer, because it never changes. */
  handbook(site: Site): Promise<Handbook>;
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
  let analyses: LatestClient<AnalysisRequest, AnalysisReply> | undefined;
  let lastMesh: AnalysisMesh | null = null;
  return {
    evaluate: (structure, site, width, { goal, achievements } = NOTHING, route, parts) =>
      evaluations.request({ structure, site, width, goal, achievements, route, parts }),
    withHeightProfile: (member, profile) => profiles.request({ member, profile }),
    async analyse(structure, loads, site, width, route) {
      analyses ??= new LatestClient(
        new Worker(new URL('./analysis-worker.ts', import.meta.url), { type: 'module' }),
      );
      const reply = await analyses.request({ structure, loads, site, width, route });
      if (!reply?.possible) return reply;
      const mesh = reply.mesh ?? lastMesh;
      if (!mesh) throw new Error('The engine sent results without a mesh');
      lastMesh = mesh;
      return { ...reply, mesh };
    },
    test: (structure, setting, receive) =>
      runTest(
        new Worker(new URL('./test-worker.ts', import.meta.url), { type: 'module' }),
        { structure, ...setting },
        receive,
      ),
    async handbook(site) {
      // It is asked once, so its worker does not stay.
      const worker = new Worker(new URL('./handbook-worker.ts', import.meta.url), {
        type: 'module',
      });
      try {
        const book = await new LatestClient<Site, Handbook>(worker).request(site);
        if (!book) throw new Error('The engine did not answer');
        return book;
      } finally {
        worker.terminate();
      }
    },
  };
}

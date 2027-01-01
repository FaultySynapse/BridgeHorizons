// Point to Route mirror the serde types in crates/bh-model. Change both together.

export interface Point {
  x: number;
  y: number;
}

export interface Station {
  position: Point;
  height: number;
}

/** What only the ground is made of. Soil is firm clay, and silt soft mud. */
export type GroundMaterial = 'soil' | 'silt' | 'rock';

export type MaterialId = 'steel' | 'concrete' | 'timber' | 'cable' | GroundMaterial;

/** Runs through its points. */
export type PathType = 'straight' | 'smooth';

/**
 * Fills the box around the line between its only two points, which is as wide as the height that both
 * must have. A triangle points at the second.
 */
export type PresetShape = 'oval' | 'triangle' | 'hexagon' | 'octagon';

/** A circle has one point, its centre, and its height is its diameter. */
export type ShapeType = 'circle' | PresetShape;

/**
 * Only the ground can be a layer. It is straight between its points, which go from left to right, and
 * the height at each is measured straight up.
 */
export type CurveType = PathType | ShapeType | 'layer';

/**
 * Where a member's height goes, seen along the line from its first point to its last. For one that
 * is drawn from left to right, left is above. A circle or a preset shape ignores it.
 */
export type Placement = 'centred' | 'left' | 'right';

export interface Member {
  material: MaterialId;
  curve: CurveType;
  stations: Station[];
  /** Whether vehicles drive on top of it, which adds the weight of a road surface. */
  road?: boolean;
  /** Centred without it. */
  placement?: Placement;
}

/** Fills in the height at every point of a member. Heights are in metres. */
export type HeightProfile =
  | { type: 'constant'; height: number }
  | { type: 'tapered'; start: number; end: number }
  | { type: 'arched'; ends: number; middle: number };

/** A member or an anchor, by its index. */
export type PartId = { member: number } | { anchor: number };

export type JointType =
  /** One solid piece, with the material they share there once. */
  | { type: 'merged' }
  /**
   * Both keep all of their material and are held together all over. The ground is only bolted
   * to a member along the edge, and bears it there.
   */
  | { type: 'bolted' }
  /**
   * One keeps the space, and the other is cut back to its edge and glued on there. `kept` is null
   * until the player picks one of the two.
   */
  | { type: 'glued'; kept: PartId | null }
  /** The same, but the other one slides along the edge. */
  | { type: 'slide'; kept: PartId | null }
  /** They pass each other without any effect. */
  | { type: 'separate' };

/** The player's choice for the joint of two parts that is nearest to a place. */
export interface JointSetting {
  between: [PartId, PartId];
  near: Point;
  joint: JointType;
}

/**
 * A part of a member that is cut away. It is known by what it overlaps and what it ends at, and by
 * which one it is of all parts like that. The core makes these.
 */
export interface Trim {
  member: number;
  inside: PartId[];
  beside: PartId[];
  nth: number;
  of: number;
  /** What each of those was like. Designs from before this was kept have none. */
  among?: PartMark[];
}

/** What tells a part from others with the same surroundings. */
export interface PartMark {
  crossings: Crossing[][];
  onLeft: boolean[];
}

/**
 * Where a member crosses another: shares of both lengths, the sine of the angle, how far
 * past it the part is, and whether the part goes round it.
 */
export interface Crossing {
  along: number;
  across: number;
  turn: number;
  past: number;
  isRound: boolean;
}

export interface Structure {
  members: Member[];
  /** Only the player's choices. Joints without one are of the default type. */
  joints: JointSetting[];
  /** Nothing is trimmed without it. */
  trims?: Trim[];
}

/** A part of the ground that members can be built into. */
export interface Anchor {
  body: Member;
  /** Where more ground follows, which keeps it from moving that way. */
  goesOn?: 'start' | 'end' | 'both';
}

/** What is there before the player builds, and what can be had there. */
export interface Site {
  anchors: Anchor[];
  /**
   * The height of the ground that nothing can be built on, wherever there is no anchor. What falls in a
   * test comes to lie on that and on the anchors. Without it, that falls through everything.
   */
  floor?: number;
  /** Everything is as usual without it. */
  supply?: Supply;
}

/**
 * What a scenario changes about prices and joints. The materials on offer are those of the
 * `Scenario`.
 */
export interface Supply {
  /** The share of the usual price that each costs here, such as 0.5 for half. */
  materials?: Partial<Record<MaterialId, number>>;
  joints?: Partial<Record<JointType['type'], number>>;
  /** What cannot be used here. A member can always slide, so that it can rest on the ground. */
  withoutJoints?: Exclude<JointType['type'], 'slide' | 'separate'>[];
}

/** Drives across during a test, from left to right. */
export interface Vehicle {
  axles: Axle[];
  /** How high its centre of mass is above the road, in metres. */
  centreHeight: number;
  /** m/s. */
  speed: number;
}

export interface Axle {
  /** Metres behind the front of the vehicle. */
  position: number;
  /** What it carries on level road, in kilograms. */
  mass: number;
}

/** Level road that never moves lies left of `from` and right of `to`. */
export interface Route {
  from: Point;
  to: Point;
}

/** One part of a scenario's main goal. A test passes when all are met. Vehicles count from zero. */
export type GoalPart =
  /** Every test vehicle gets to the other side. `within` is in seconds. */
  | { type: 'vehiclesCross'; within: number }
  /** A stationary load is at most `limit` metres from where it began, `at` seconds into the test. */
  | { type: 'loadStays'; load: number; limit: number; at: number }
  /** A budget. Known before the test, but a design over it only fails once it would have passed. */
  | { type: 'costsAtMost'; cost: number }
  /**
   * No member lies where something else has to get past. Known before the test too, and it fails a
   * design in the same way.
   */
  | Clearance;

/** What has to get past a structure. */
export type Passing = 'ships' | 'boats' | 'traffic' | 'planes';

export interface Clearance {
  type: 'keepsClear';
  of: Passing;
  area: Rectangle;
}

/** Upright, in the design plane, in metres. */
export interface Rectangle {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** Something optional to aim for in a scenario. */
export type Achievement =
  | { type: 'costsAtMost'; cost: number }
  /** Nothing gets within this share of its limit before the main goal is decided. */
  | { type: 'keepsClearOfFailure'; margin: number }
  | { type: 'madeOnlyOf'; materials: MaterialId[] }
  /** Joints with the ground count too. It does not matter which part a sliding one keeps. */
  | { type: 'withoutJoints'; joint: JointType };

/** What a scenario puts a structure through, and what it asks of it. */
export interface Challenge {
  vehicle: Vehicle;
  route: Route;
  goal: GoalPart[];
  achievements: Achievement[];
}

/** An achievement is possible until a test decides it, or until the design rules it out. */
export type AchievementStanding = 'possible' | 'earned' | 'missed';

export type Outcome =
  | { type: 'undecided' }
  | { type: 'met'; time: number }
  | { type: 'notMet'; time: number; reason: FailureReason };

export type FailureReason =
  | { type: 'vehicleFell'; vehicle: number }
  | { type: 'vehicleStuck'; vehicle: number }
  | { type: 'vehicleTooLate'; vehicle: number }
  /** In metres from where it began. */
  | { type: 'loadMoved'; load: number; distance: number }
  | { type: 'overBudget'; by: number }
  | { type: 'inTheWay'; of: Passing };

/** The score of a test so far. Times are in seconds since the test began. */
export interface TestReport {
  verdict: 'undecided' | 'passed' | 'failed';
  /** When the verdict fell. */
  decidedAt?: number | undefined;
  /** One for each part of the goal, in the same order. */
  goal: Outcome[];
  /** One for each achievement, in the same order, and since when it stands like that. */
  achievements: { standing: AchievementStanding; since: number }[];
}

/** Closed outline in the design plane, in metres: x0, y0, x1, y1 and so on. */
export type Outline = Float64Array<ArrayBuffer>;

export interface EvaluationRequest {
  structure: Structure;
  site: Site;
  /** Out-of-plane width in metres. */
  width: number;
  goal: GoalPart[];
  achievements: Achievement[];
  /** Where vehicles go, or left out if there is no need to know the road. */
  route?: Route | undefined;
  /** Whether to find the parts of members too, which takes longer. */
  parts?: boolean | undefined;
}

export interface ProfileRequest {
  member: Member;
  profile: HeightProfile;
}

/** Where a member has material: inside the outline, and outside the holes. */
export interface MemberArea {
  outline: Outline;
  /** Openings left where the member loops around. */
  holes: Outline[];
}

/** One place where two members, or a member and the ground, overlap. */
export interface JointShape {
  between: [PartId, PartId];
  /** Names this joint in a `JointSetting`. */
  near: Point;
  joint: JointType;
  region: MemberArea;
  /** The one that keeps the shared space if only one does, or that would. */
  kept: PartId;
  /** Where the other is cut back to, or where a bolted member sits in the ground: both ends of each straight piece, as x, y, x, y. */
  edge: ArrayLike<number>;
  /** The types it could be. The first is what it is until the player chooses. */
  choices: JointType[];
}

export interface MemberShape {
  /** One, unless trimming has left several pieces or none. */
  areas: MemberArea[];
  material: MaterialId;
  /** Halfway between each two neighbouring points of a path, on the member, with its height there. */
  middles: Station[];
  /** Points along its middle, close enough to join with straight lines. A circle has only one. */
  axis: Station[];
  /** The same along its line, so through all of its points. */
  path: Station[];
}

/** A part of a member, between two others that cross it or where one does. */
export interface MemberPart {
  member: number;
  area: MemberArea;
  isTrimmed: boolean;
  /** All trims of the member after this part is cut away, or brought back if it is trimmed. */
  toggled: Trim[];
}

/** One thing that the player pays for. */
export interface CostLine {
  /** Joints are together in one line, or in one for each type where the site changes the price of any. */
  item: { type: 'material'; material: MaterialId } | { type: 'joints'; joint?: JointType['type'] };
  /** Cubic metres of a material, or square metres that joints cover, seen from the side. */
  amount: number;
  /** The price of each unit of the amount. */
  rate: number;
  cost: number;
}

/** What a structure costs, and what for. */
export interface CostBreakdown {
  total: number;
  lines: CostLine[];
}

/** What the core works out without an analysis. */
export interface Evaluation {
  /** One per member, in the same order. */
  members: MemberShape[];
  /** Every joint, whether or not the player has chosen its type. */
  joints: JointShape[];
  /** Includes a price for each joint. */
  cost: number;
  /** What adds up to the cost. What is free or not used has no line. */
  costLines: CostLine[];
  /** One for each part of the goal asked about. Before a test, only what the design alone shows can decide one. */
  goal: Outcome[];
  /** One for each achievement asked about. Before a test, none is earned. */
  achievements: AchievementStanding[];
  /** Null if no route was given. */
  road: Road | null;
  /** Every part that something else splits members into, also those that are trimmed. Null unless asked for. */
  parts: MemberPart[] | null;
}

/** What vehicles drive on, besides the ground. */
export interface Road {
  /** Indices of members. */
  members: number[];
  /** Whether the game picked them, because none is marked as road. */
  picked: boolean;
  /**
   * Ramps that the game adds to small steps, in pieces of six numbers: x and y of both ends of what
   * the piece lies on, and how high it is at each, in metres.
   */
  ramps: Float64Array<ArrayBuffer>;
}

/**
 * The mesh a structure was analysed on.
 *
 * Nodes are not shared between members, because stress jumps from one member to the next.
 */
export interface AnalysisMesh {
  /** Node positions in metres: x0, y0, x1, y1 and so on. */
  nodes: Float64Array<ArrayBuffer>;
  /** Three node indices each, anticlockwise. */
  triangles: Uint32Array<ArrayBuffer>;
  /** The nodes along every road surface, in pairs that lie next to each other. */
  road?: Uint32Array<ArrayBuffer>;
  /** For each member, how many triangles there are up to its last. A break does not change it. */
  members?: Uint32Array<ArrayBuffer>;
  /** The ground that slides, laid out like the nodes and triangles, with nodes of its own. */
  soilNodes?: Float64Array<ArrayBuffer>;
  soilTriangles?: Uint32Array<ArrayBuffer>;
  /** For each anchor of the site, how many triangles there are up to its last. */
  soilAnchors?: Uint32Array<ArrayBuffer>;
  /** The ground that can break, in the same way. */
  pilingNodes?: Float64Array<ArrayBuffer>;
  pilingTriangles?: Uint32Array<ArrayBuffer>;
  /** For each anchor of the site, how many triangles there are up to its last. */
  pilingAnchors?: Uint32Array<ArrayBuffer>;
}

/** What the analysis found for one position of the loads. */
export interface AnalysisResult {
  /**
   * Two per node, as shares of what the material can take: in tension, then in compression.
   * Neither is negative, and 1 is the limit. In shear the two are about equal, so blend each one
   * between nodes before choosing the larger.
   */
  stress: Float32Array<ArrayBuffer>;
  /**
   * How much longer, then how much shorter, the material around each node has become, in the
   * directions where each is most. Shares of its length as built, and never negative.
   */
  strain: Float32Array<ArrayBuffer>;
  /** How far each node moves, in metres, laid out like the nodes. Always true to scale. */
  displacements: Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer>;
  /**
   * The weight of each piece of a member, at its centre of mass. Six numbers each: its place on the
   * structure as built, x then y, how far that place has moved, and the force in newtons. There are
   * always as many on one mesh.
   */
  weights: Float32Array<ArrayBuffer>;
  /** What the ground does to each member joined to it, laid out like the weights. */
  ground: Float32Array<ArrayBuffer>;
  /**
   * Five for each node of the soil: how far it has moved in x and in y, in metres, how much the soil
   * there has sheared for good, and how much of its strength is used in tension, then in compression. There are always as many in one test.
   */
  soil?: Float32Array<ArrayBuffer>;
  /** How far each node of the pilings moves, laid out like the displacements. */
  pilingDisplacements?: Float32Array<ArrayBuffer>;
}

/** Where a vehicle is at one moment of a test. All in the design plane, in metres. */
export interface VehicleState {
  /** Its centre of mass. */
  position: Point;
  /** Radians, anticlockwise. */
  angle: number;
  /** One for each axle, always in the same order. */
  wheels: Wheel[];
}

export interface Wheel {
  /** Its lowest point. */
  bottom: Point;
  /** How far the surface there has moved from where it was built. Zero where there is none. */
  shift: Point;
  /** What it does to the structure, in newtons. Zero on fixed road and in the air. */
  onStructure: Point;
}

/** One saved moment of a test. Its arrays have their own buffers, so that dropping it frees them. */
export interface TestFrame extends AnalysisResult {
  /** Seconds since the test began. */
  time: number;
  /** Which of the recording's meshes this frame is on. */
  mesh: number;
  /** The indices of joints whose bolts or glue have let go, all over or in some places. */
  loose: Uint32Array<ArrayBuffer>;
  /** Left out when no vehicle takes part. */
  vehicle?: VehicleState;
}

/**
 * A test, or the next part of one.
 *
 * Frames are in time order. Where the structure breaks, a new mesh begins with two frames at one
 * moment: the last on the old mesh, and the first on the new one with its pieces still in place.
 */
export interface TestRecording {
  /** Every new mesh is added to those of earlier parts, and frames count from the first of all. */
  meshes: AnalysisMesh[];
  frames: TestFrame[];
}

/** What a test needs besides the structure. */
export interface TestSetting {
  site: Site;
  /** Out-of-plane width in metres. */
  width: number;
  challenge: Challenge;
}

export interface TestRequest extends TestSetting {
  structure: Structure;
}

/** What a running test sends. */
export type TestMessage =
  /** While the first part is worked out: how many seconds there are of it, and the vehicle by then. */
  | { type: 'begun'; time: number; vehicle: VehicleState | undefined }
  | {
      type: 'part';
      part: TestRecording;
      /** The score up to the end of this part. */
      report: TestReport;
      /** Whether this is the last part. */
      complete: boolean;
      /** Whether it ended early because the simulation could not follow it. */
      gaveUp: boolean;
    }
  /** Nothing follows this. */
  | {
      type: 'refused';
      reason: string;
      /** The index of the member at fault, or null if it is not one member. */
      member: number | null;
    };

/** What a material can do. Mirrors `Material` in `bh-model`. */
export interface MaterialEntry {
  id: MaterialId;
  /** kg/m³ */
  density: number;
  /** Pa */
  youngsModulus: number;
  poissonRatio: number;
  /** Pa */
  tensileStrength: number;
  /** Pa */
  compressiveStrength: number;
  /** Whether it goes slack when it is pushed. */
  onlyPulls: boolean;
  /** How much it stretches for good before it breaks, as a share of its length. */
  ductility: number;
  /** The shear stress at which it slides along itself, if it is soil. Pa */
  slidesAt: number | null;
  /** Game currency per m³ */
  costPerVolume: number;
}

/** The numbers behind materials and joints on a site, to look up. Mirrors `bh-model`, which explains each. */
export interface Handbook {
  /** What can be built with. */
  materials: MaterialEntry[];
  /** What only the ground is made of. */
  ground: MaterialEntry[];
  joints: { joint: JointType; costPerVolume: number; isAvailable: boolean }[];
  /** Pa */
  glueStrength: number;
  /** Pa */
  anchorBoltStrength: number;
  /** Metres. */
  fullStrengthOverlap: number;
}

/** Something heavy that the player puts on the structure. Mirrors `bh-model`. */
export interface TestLoad {
  /** Tells loads apart while they change. Only the app uses it. */
  readonly id: number;
  /** It stands on the surface nearest to this, straight above or below. */
  readonly position: Point;
  /** Kilograms. */
  readonly mass: number;
}

/** Where a load stands. */
export interface Standing {
  /** The position of the load that this answers. */
  asked: Point;
  /** On the structure as built. */
  position: Point;
  /** How far the surface there moves, in metres. */
  displacement: Point;
}

export interface AnalysisRequest {
  structure: Structure;
  loads: readonly TestLoad[];
  site: Site;
  /** Out-of-plane width in metres. */
  width: number;
  /** Decides what is road, and so what it weighs, if no member is marked. */
  route: Route;
}

/** Results, or why there are none. */
export type Analysis =
  | {
      possible: true;
      mesh: AnalysisMesh;
      result: AnalysisResult;
      /** The furthest that any point moves under own weight alone, in metres. */
      sag: number;
      /** By the load's `id`, or null if nothing is under it. Such a load is left out. */
      standing: Map<number, Standing | null>;
      /**
       * How much of what its bolts or glue can take is used where they are pulled hardest, by the
       * index of the joint. 1 is the limit. Joints that cannot give way are left out.
       */
      bonds: Map<number, number>;
    }
  | {
      possible: false;
      reason: string;
      /** The index of the member at fault, or null if it is not one member. */
      member: number | null;
    };

/** An `Analysis` from the worker. The mesh is null if it is that of the last possible one. */
export type AnalysisReply =
  | (Omit<Extract<Analysis, { possible: true }>, 'mesh'> & { mesh: AnalysisMesh | null })
  | Extract<Analysis, { possible: false }>;

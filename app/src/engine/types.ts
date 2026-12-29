// Point to Structure mirror the serde types in crates/bh-model. Change both together.

export interface Point {
  x: number;
  y: number;
}

export interface Station {
  position: Point;
  height: number;
}

export type MaterialId = 'steel' | 'concrete' | 'timber';

export type CurveType = 'straight' | 'smooth';

export interface Member {
  material: MaterialId;
  curve: CurveType;
  stations: Station[];
}

/** Fills in the height at every point of a member. Heights are in metres. */
export type HeightProfile =
  | { type: 'constant'; height: number }
  | { type: 'tapered'; start: number; end: number }
  | { type: 'arched'; ends: number; middle: number };

export interface Structure {
  members: Member[];
}

/** Closed outline in the design plane, in metres: x0, y0, x1, y1 and so on. */
export type Outline = Float64Array<ArrayBuffer>;

export interface EvaluationRequest {
  structure: Structure;
  /** Out-of-plane width in metres. */
  width: number;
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

export interface MemberShape extends MemberArea {
  material: MaterialId;
}

/** What the core works out from a structure alone. */
export interface Evaluation {
  /** One per member, in the same order. */
  members: MemberShape[];
  cost: number;
}

/**
 * The mesh a structure was analysed on. Nothing in the core returns this yet (#5).
 *
 * Nodes are not shared between members, because stress jumps from one member to the next.
 */
export interface AnalysisMesh {
  /** Node positions in metres: x0, y0, x1, y1 and so on. */
  nodes: Float64Array;
  /** Three node indices each, anticlockwise. */
  triangles: Uint32Array;
}

/** What the analysis found for one position of the loads. */
export interface AnalysisResult {
  /**
   * One per node, as a share of what the material can take: 1 is its limit in tension and -1 its
   * limit in compression. Where both act, the one closer to its limit.
   */
  stress: Float32Array;
  /** How far each node moves, in metres, laid out like the nodes. */
  displacements: Float64Array;
}

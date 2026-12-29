// Point to Site mirror the serde types in crates/bh-model. Change both together.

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

/** A part of the ground that members can be built into. */
export interface Anchor {
  body: Member;
}

/** What is there before the player builds. */
export interface Site {
  anchors: Anchor[];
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

export interface MemberShape {
  outline: Outline;
  material: MaterialId;
}

/** What the core works out from a structure alone. */
export interface Evaluation {
  /** One per member, in the same order. */
  members: MemberShape[];
  cost: number;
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
}

/** What the analysis found for one position of the loads. */
export interface AnalysisResult {
  /**
   * One per node, as a share of what the material can take: 1 is its limit in tension and -1 its
   * limit in compression. Where both act, the one closer to its limit.
   */
  stress: Float32Array<ArrayBuffer>;
  /** How far each node moves, in metres, laid out like the nodes. */
  displacements: Float64Array<ArrayBuffer>;
}

export interface AnalysisRequest {
  structure: Structure;
  site: Site;
  /** Out-of-plane width in metres. */
  width: number;
}

/** Results, or why there are none. */
export type Analysis =
  | { possible: true; mesh: AnalysisMesh; result: AnalysisResult }
  | {
      possible: false;
      reason: string;
      /** The index of the member at fault, or null if it is not one member. */
      member: number | null;
    };

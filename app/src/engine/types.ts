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

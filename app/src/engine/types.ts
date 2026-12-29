// Mirrors the serde types in crates/bh-model. Change both together.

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

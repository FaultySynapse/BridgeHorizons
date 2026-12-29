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

export interface Member {
  material: MaterialId;
  stations: Station[];
}

export interface Structure {
  members: Member[];
}

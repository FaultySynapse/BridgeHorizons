import init, { memberOutline, structureCost, withHeightProfile } from './pkg/bh_wasm.js';
import type { HeightProfile, Member, Point, Structure } from './types';

export type {
  CurveType,
  HeightProfile,
  MaterialId,
  Member,
  Point,
  Station,
  Structure,
} from './types';

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  /** Throws with a message for the player if the shape is not possible. */
  memberOutline(member: Member): Point[];
  /** May add a point: an arch needs one in the middle. */
  withHeightProfile(member: Member, profile: HeightProfile): Member;
  structureCost(structure: Structure, width: number): number;
}

export async function loadEngine(): Promise<Engine> {
  await init();
  return { memberOutline, withHeightProfile, structureCost };
}

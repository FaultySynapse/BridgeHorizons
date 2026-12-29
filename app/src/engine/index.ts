import init, { memberOutline, structureCost } from './pkg/bh_wasm.js';
import type { Member, Point, Structure } from './types';

export type { MaterialId, Member, Point, Station, Structure } from './types';

/** The Rust core as the app sees it. Only this folder touches WebAssembly. */
export interface Engine {
  memberOutline(member: Member): Point[];
  structureCost(structure: Structure, width: number): number;
}

export async function loadEngine(): Promise<Engine> {
  await init();
  return { memberOutline, structureCost };
}

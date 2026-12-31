import type { GroundMaterial, JointType, MaterialId, Supply } from '../engine';
import { formatPercent, formatTimes } from './format';
import { MATERIALS } from './goal-text';

// PLACEHOLDER: plain words until v has decided how a level tells the player (#250).

export const JOINTS: Record<JointType['type'], string> = {
  merged: 'merged joints',
  bolted: 'bolted joints',
  glued: 'glued joints',
  slide: 'sliding joints',
  separate: 'separate members',
};

/** What a level can offer, so that a new material cannot be forgotten. The rest is ground. */
const BUILT_WITH: Record<Exclude<MaterialId, GroundMaterial>, true> = {
  steel: true,
  concrete: true,
  timber: true,
  cable: true,
};

/** A line for everything that differs from what is usual, so none if nothing does. */
export function describeSupply(
  offered: readonly MaterialId[],
  { materials = {}, joints = {}, withoutJoints = [] }: Supply = {},
): string[] {
  const missing = keysOf(BUILT_WITH).filter((id) => !offered.includes(id));
  const without = [
    ...missing.map((id) => MATERIALS[id]),
    ...withoutJoints.map((type) => JOINTS[type]),
  ];
  return [
    ...without.map((name) => `No ${name}`),
    ...keysOf(materials)
      .filter((id) => offered.includes(id))
      .flatMap((id) => describePrice(MATERIALS[id], materials[id])),
    ...keysOf(joints).flatMap((type) => describePrice(JOINTS[type], joints[type])),
  ];
}

function describePrice(name: string, share = 1): string[] {
  if (share === 1) return [];
  const change = share < 1 ? `${formatPercent(1 - share)} off` : `${formatTimes(share)} the price`;
  return [`${capitalised(name)}: ${change}`];
}

export function capitalised(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function keysOf<K extends string>(record: Partial<Record<K, unknown>>): K[] {
  return Object.keys(record) as K[];
}

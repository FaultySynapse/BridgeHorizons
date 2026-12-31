import type { MaterialId } from './engine';

/**
 * Everything that a player learns to use, one at a time: the tools, what can be changed about a member,
 * the layers and the materials.
 */
const SKILLS = [
  'build',
  'joint',
  'shape',
  'pattern',
  'trim',
  'select',
  'load',
  /** Changes how thick a member is. */
  'height',
  /** Smooth curves, more points on a member, and moving all of it. */
  'bend',
  /** A thickness that differs along a member. */
  'profile',
  /** On which side of its line the thickness lies. */
  'side',
  'road',
  'remove',
  'layers',
  'timber',
  'concrete',
  'steel',
  'cable',
] as const;

export type Skill = (typeof SKILLS)[number];

/** What the player can use now. */
export type Offer = ReadonlySet<Skill>;

export const EVERYTHING: Offer = new Set(SKILLS);

/** Those of these materials that are on offer, in the same order. */
export function offeredMaterials(offer: Offer, materials: readonly MaterialId[]): MaterialId[] {
  // What only the ground is of is not a skill.
  const skills: ReadonlySet<string> = offer;
  return materials.filter((material) => skills.has(material));
}

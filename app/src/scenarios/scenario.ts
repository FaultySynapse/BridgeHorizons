import type { Achievement, Anchor, Challenge, MaterialId, Site } from '../engine';
import type { VehicleLook } from '../vehicle-look';

/** A place with something to carry, and what it takes to pass. */
export interface Scenario {
  /** Names it in saved progress, so it must never change. */
  readonly id: string;
  /** What the player calls it. */
  readonly name: string;
  readonly site: Site;
  /** What the player can build with. The first is selected at the start. */
  readonly materials: readonly [MaterialId, ...MaterialId[]];
  /** What crosses, where, and the main goal. */
  readonly task: Omit<Challenge, 'achievements'>;
  /** What the vehicle is drawn as. */
  readonly vehicleLook: VehicleLook;
  /**
   * What is optional, in the order that the player sees. The keys name them in saved progress, so
   * they must be words that never change, though the amounts may.
   */
  readonly achievements: Readonly<Record<string, Achievement>>;
}

/** The scenario as the core wants it, with achievements in the same order. */
export function challengeOf({ task, achievements }: Scenario): Challenge {
  return { ...task, achievements: Object.values(achievements) };
}

/**
 * A block of ground, held underneath, with a level top.
 *
 * PLACEHOLDER: the only kind of ground so far, 4 m deep.
 */
export function block(from: number, to: number, top = 0): Anchor {
  const height = 4;
  const stations = [from, to].map((x) => ({ position: { x, y: top - height / 2 }, height }));
  return { body: { material: 'concrete', curve: 'straight', stations } };
}

import type { MaterialId } from '../engine';

/** Where a member is across the bridge, on one side of it. The other side is its mirror image. */
export interface Place {
  /** Distances from the middle of the bridge, in metres. */
  readonly back: number;
  readonly front: number;
}

export interface Room {
  /** How far the front of the bridge is from its middle, in metres. */
  readonly front: number;
  /** The same for what vehicles need. No side comes closer to the middle than this. */
  readonly inner: number;
  /** How deep the layer is that all members share. */
  readonly thickness: number;
}

/** PLACEHOLDER (#159): how deep members are, as a share of the layer. */
const DEPTH: Record<MaterialId, number> = { concrete: 1, timber: 0.68, steel: 0.36 };
/** Of its share of the layer, for a member that passes others, so that they do not touch. */
const SLIM = 0.92;

/**
 * Puts every member in one layer, around the same middle. It is for looks only: the simulation knows
 * nothing of it.
 *
 * PLACEHOLDER (#167): only members that pass each other without any effect stand side by side. Each
 * pair in `passing` holds the indices of two. Those in `slim` are as thin as steel, so that one plate can
 * lie on both.
 */
export function layOut(
  materials: readonly MaterialId[],
  passing: readonly (readonly [number, number])[],
  { front, thickness }: Room,
  slim: ReadonlySet<number> = new Set(),
): Place[] {
  const layers = new Map<number, number>();
  for (const member of new Set(passing.flat())) {
    const taken = passing.flatMap(([a, b]) => {
      const other = a === member ? b : b === member ? a : null;
      return other === null ? [] : (layers.get(other) ?? []);
    });
    let layer = 0;
    while (taken.includes(layer)) layer++;
    layers.set(member, layer);
  }
  const count = Math.max(0, ...layers.values()) + 1;
  const middle = front - thickness / 2;
  return materials.map((material, member) => {
    const layer = layers.get(member);
    const half = (DEPTH[slim.has(member) ? 'steel' : material] * thickness) / 2;
    if (layer === undefined || count === 1) return { back: middle - half, front: middle + half };
    // Within its usual depth, so that whatever goes around it still does.
    const share = (2 * half) / count;
    const own = middle + half - (layer + 0.5) * share;
    return { back: own - (SLIM * share) / 2, front: own + (SLIM * share) / 2 };
  });
}

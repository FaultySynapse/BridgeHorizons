import type { AnalysisMesh, AnalysisResult } from '../engine';

/** Movement below this share of the structure's size is rounding, not something to enlarge. */
const NEGLIGIBLE = 1e-9;

/** How far the node that moves most has moved, in metres. */
export function largestMovement({ displacements }: AnalysisResult): number {
  let largest = 0;
  for (let i = 0; i < displacements.length; i += 2) {
    largest = Math.max(largest, Math.hypot(displacements[i] ?? 0, displacements[i + 1] ?? 0));
  }
  return largest;
}

/**
 * How many times to enlarge movement so that the largest is about `share` of the structure's size.
 *
 * Rounded down to 1, 2 or 5 times a power of ten, so that it reads well, and never below 1.
 * Choose it once per test, not per load position, or a bigger movement would not look bigger.
 */
export function chooseExaggeration(
  mesh: AnalysisMesh,
  result: AnalysisResult,
  share: number,
): number {
  return exaggerationFor(largestMovement(result), sizeOf(mesh), share);
}

/** Sizes of the largest movement on screen, as shares of the structure's size. */
export interface Shares {
  /** Under own weight, when the scale is chosen. */
  usual: number;
  /** Movement that would pass this stays there. */
  most: number;
}

/**
 * How many times to enlarge movement while the player changes loads and members.
 *
 * It is chosen by the movement under own weight, and then kept, so that a heavier load bends the
 * structure more on screen, and a thicker member less.
 */
export class MovementScale {
  private readonly shares: Shares;
  private chosen: number | null = null;

  constructor(shares: Shares) {
    this.shares = shares;
  }

  /** Chooses again at the next result. */
  reset(): void {
    this.chosen = null;
  }

  /** `sag` is the largest movement under own weight, in metres. */
  for(mesh: AnalysisMesh, sag: number, result: AnalysisResult): number {
    const { usual, most } = this.shares;
    const size = sizeOf(mesh);
    // Where own weight alone would reach the limit, loads could not show any more.
    if (this.chosen === null || sag * this.chosen > most * size) {
      this.chosen = exaggerationFor(sag, size, usual);
    }
    const largest = largestMovement(result);
    // Not rounded, or movement would shrink on screen at each step.
    return largest * this.chosen > most * size ? Math.max(1, (most * size) / largest) : this.chosen;
  }
}

/** From corner to corner. */
export function sizeOf({ nodes }: AnalysisMesh): number {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  for (let i = 0; i < nodes.length; i += 2) {
    for (const axis of [0, 1] as const) {
      const at = nodes[i + axis] ?? 0;
      min[axis] = Math.min(min[axis] ?? at, at);
      max[axis] = Math.max(max[axis] ?? at, at);
    }
  }
  return Math.hypot((max[0] ?? 0) - (min[0] ?? 0), (max[1] ?? 0) - (min[1] ?? 0));
}

function exaggerationFor(largest: number, size: number, share: number): number {
  // Written so that a result that is not a number also counts as no movement.
  if (!(largest > NEGLIGIBLE * size)) return 1;
  const ideal = (share * size) / largest;
  if (ideal <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(ideal));
  const digit = ideal / power;
  return (digit >= 5 ? 5 : digit >= 2 ? 2 : 1) * power;
}

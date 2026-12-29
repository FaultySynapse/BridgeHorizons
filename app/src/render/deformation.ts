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
  { nodes }: AnalysisMesh,
  result: AnalysisResult,
  share: number,
): number {
  const largest = largestMovement(result);
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  for (let i = 0; i < nodes.length; i += 2) {
    for (const axis of [0, 1] as const) {
      const at = nodes[i + axis] ?? 0;
      min[axis] = Math.min(min[axis] ?? at, at);
      max[axis] = Math.max(max[axis] ?? at, at);
    }
  }
  const size = Math.hypot((max[0] ?? 0) - (min[0] ?? 0), (max[1] ?? 0) - (min[1] ?? 0));
  // Written so that a result that is not a number also counts as no movement.
  if (!(largest > NEGLIGIBLE * size)) return 1;
  const ideal = (share * size) / largest;
  if (ideal <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(ideal));
  const digit = ideal / power;
  return (digit >= 5 ? 5 : digit >= 2 ? 2 : 1) * power;
}

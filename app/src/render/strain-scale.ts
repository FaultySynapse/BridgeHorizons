import type { AnalysisResult } from '../engine';

/** The least strain that fills the scale, so that rounding errors stay pale. */
const LEAST = 1e-6;

/** The most that anything has become longer or shorter, as a share of its length. */
export function largestStrain({ strain }: AnalysisResult): number {
  let largest = 0;
  for (const value of strain) largest = Math.max(largest, value);
  return largest;
}

/**
 * The strain at the ends of the scale, when this is the most that it has to show.
 *
 * Rounded up to 1, 2 or 5 times a power of ten, so that it reads well and seldom changes.
 */
export function fullStrain(largest: number): number {
  const least = Math.max(largest, LEAST);
  // Rounding must not take the next step up.
  const power = Math.floor(Math.log10(least) + 1e-9);
  const digit = least / 10 ** power - 1e-6;
  // Dividing by a whole power keeps numbers like 0.002 exact.
  return (digit <= 1 ? 1 : digit <= 2 ? 2 : digit <= 5 ? 5 : 10) / 10 ** -power;
}

import { NearestFilter, RepeatWrapping } from 'three';
import { expect, test } from 'vitest';
import { STRESS_TO_SCALE, stressSwatches, stressTexture, stripeCoordinate } from './stress-scale';

/** The colour the graphics card would pick for a stress, on a light or a dark stripe. */
function colourOf(stress: number, row: 0 | 1 = 0): string {
  const { data, width } = stressTexture().image;
  const column = Math.min(
    width - 1,
    Math.max(0, Math.floor((stress * STRESS_TO_SCALE + 0.5) * width)),
  );
  const [r, g, b] = (data as Uint8Array).subarray((row * width + column) * 4);
  return `rgb(${r} ${g} ${b})`;
}

/** Relative luminance, which is what remains when colours cannot be told apart. */
function luminance(css: string): number {
  const [r = 0, g = 0, b = 0] = (css.match(/\d+/g) ?? []).map((v) => (Number(v) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('the structure uses the colours the legend shows', () => {
  const { steps, overload } = stressSwatches();
  steps.forEach((colour, i) => {
    const middle = (i + 0.5) / (steps.length / 2) - 1;
    expect(colourOf(middle)).toBe(colour);
    expect(colourOf(middle, 1)).toBe(colour);
  });
  expect([colourOf(-1.01), colourOf(-1.01, 1)]).toEqual(overload.compression);
  expect([colourOf(5), colourOf(5, 1)]).toEqual(overload.tension);
});

test('stripes start at the limit and not before', () => {
  for (const sign of [-1, 1]) {
    expect(colourOf(sign * 0.999, 1)).toBe(colourOf(sign * 0.999, 0));
    expect(colourOf(sign * 1.001, 1)).not.toBe(colourOf(sign * 1.001, 0));
  }
});

test('more stress is always darker, in both directions', () => {
  const { steps } = stressSwatches();
  const half = steps.length / 2;
  for (const arm of [steps.slice(half), steps.slice(0, half).reverse()]) {
    const levels = arm.map(luminance);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(new Set(levels).size).toBe(half);
  }
});

test('stripes repeat across the structure with sharp edges', () => {
  const texture = stressTexture();
  expect(texture.wrapT).toBe(RepeatWrapping);
  expect([texture.magFilter, texture.minFilter]).toEqual([NearestFilter, NearestFilter]);
  const row = (x: number) => Math.floor((stripeCoordinate(x, 0, 0) % 1) * 2);
  const rows = Array.from({ length: 100 }, (_, i) => row(i * 0.05));
  const changes = rows.filter((r, i) => i > 0 && r !== rows[i - 1]).length;
  expect(changes).toBeGreaterThan(5);
});

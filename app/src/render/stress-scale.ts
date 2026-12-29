import { DataTexture, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';

type Rgb = readonly [number, number, number];

// Blue and red stay apart for colour-blind players, and both darken away from a neutral middle.
// Steps rather than a smooth blend, so that the eye can follow lines of equal stress.
const NEUTRAL: Rgb = [239, 239, 239];
const COMPRESSION: Rgb = [28, 92, 171];
const TENSION: Rgb = [200, 54, 46];
/** Stripes mark overload, so that it never depends on telling two colours apart. */
const STRIPE: Rgb = [29, 39, 51];

/** Steps from no stress to the limit. */
const STEPS = 10;
/** The steps in both directions, with an overload column at each end. */
const COLUMNS = 2 * STEPS + 2;
/** Share of the texture's width for a stress of 1. */
export const STRESS_TO_SCALE = STEPS / COLUMNS;
/**
 * Size of one light and one dark stripe together, in metres along x + y + z, which changes along
 * every face. `StressMaterial` also draws a dark rim, for spots too small to hold a stripe.
 */
const STRIPE_PERIOD = 0.6;

export interface StressSwatches {
  /** CSS colours from the limit in compression to the limit in tension, in equal steps. */
  steps: string[];
  /** The two colours of the overload stripes, for each direction. */
  overload: { compression: [string, string]; tension: [string, string] };
}

/** The colours of the scale, for a legend. */
export function stressSwatches(): StressSwatches {
  return {
    steps: Array.from({ length: 2 * STEPS }, (_, i) => css(columnColour(i + 1))),
    overload: {
      compression: [css(COMPRESSION), css(STRIPE)],
      tension: [css(TENSION), css(STRIPE)],
    },
  };
}

/** Where a stress falls across the texture, with compression negative. The limits fall on the edges of the overload columns. */
export function stressCoordinate(stress: number): number {
  return stress * STRESS_TO_SCALE + 0.5;
}

/** Where a point falls across the overload stripes. */
export function stripeCoordinate(x: number, y: number, z: number): number {
  return (x + y + z) / STRIPE_PERIOD;
}

/**
 * The scale as a texture: stress across, stripes up. Looking colours up per pixel, not per node,
 * keeps the steps sharp inside each triangle.
 */
export function stressTexture(): DataTexture {
  const pixels = new Uint8Array(COLUMNS * 2 * 4);
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const overload = column === 0 || column === COLUMNS - 1;
      const colour = overload && row === 1 ? STRIPE : columnColour(column);
      pixels.set([...colour, 255], (row * COLUMNS + column) * 4);
    }
  }
  const texture = new DataTexture(pixels, COLUMNS, 2);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function columnColour(column: number): Rgb {
  // The middle of the column, so that the two steps next to zero look alike in strength.
  const stress = (column + 0.5 - COLUMNS / 2) / STEPS;
  const share = Math.min(1, Math.abs(stress));
  const limit = stress < 0 ? COMPRESSION : TENSION;
  const mix = (i: 0 | 1 | 2) => Math.round(NEUTRAL[i] + (limit[i] - NEUTRAL[i]) * share);
  return [mix(0), mix(1), mix(2)];
}

function css([r, g, b]: Rgb): string {
  return `rgb(${r} ${g} ${b})`;
}

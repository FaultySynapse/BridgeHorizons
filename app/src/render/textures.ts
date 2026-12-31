import {
  type ColorSpace,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';

type Rgb = readonly [number, number, number];

/** Pixels along each side. Small, so that phones make them quickly. */
export const SIZE = 256;

/** Always the same numbers from the same seed, so that a bridge looks the same every time. */
export function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/**
 * Smooth noise from 0 to 1, about 0.5 on average, for every pixel. It has no seams when repeated.
 * `cells` are how many bumps there are across and down, and each octave adds finer ones.
 */
export function noise(
  seed: number,
  cells: readonly [number, number],
  octaves: number,
  size = SIZE,
) {
  const next = random(seed);
  const values = new Float32Array(size * size);
  let [across, down] = cells;
  let strength = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const grid = Float32Array.from({ length: across * down }, next);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * down;
      const row = Math.floor(v);
      const below = ((row + 1) % down) * across;
      const b = ease(v - row);
      for (let x = 0; x < size; x++) {
        const u = (x / size) * across;
        const column = Math.floor(u);
        const right = (column + 1) % across;
        const a = ease(u - column);
        const upper = mix(grid[row * across + column], grid[row * across + right], a);
        const lower = mix(grid[below + column], grid[below + right], a);
        const pixel = y * size + x;
        values[pixel] = (values[pixel] ?? 0) + strength * mix(upper, lower, b);
      }
    }
    total += strength;
    strength *= 0.55;
    across = Math.min(size, 2 * across);
    down = Math.min(size, 2 * down);
  }
  return values.map((value) => value / total);
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a = 0, b = 0, t: number) => a + (b - a) * t;

/**
 * A picture that repeats every `metres` across and up. `paint` gives each pixel its colour, from 0
 * to 255. Colours are for looking at, and values for the renderer to work with.
 */
export function texture(
  metres: readonly [number, number],
  use: 'colours' | 'values',
  paint: (pixel: number, x: number, y: number) => Rgb,
  size = SIZE,
): DataTexture {
  const data = new Uint8ClampedArray(4 * size * size);
  for (let pixel = 0; pixel < size * size; pixel++) {
    data.set(paint(pixel, pixel % size, Math.floor(pixel / size)), 4 * pixel);
    data[4 * pixel + 3] = 255;
  }
  const made = new DataTexture(new Uint8Array(data.buffer), size, size);
  const space: ColorSpace = use === 'colours' ? SRGBColorSpace : NoColorSpace;
  made.colorSpace = space;
  made.wrapS = RepeatWrapping;
  made.wrapT = RepeatWrapping;
  made.repeat.set(1 / metres[0], 1 / metres[1]);
  made.magFilter = LinearFilter;
  made.minFilter = LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}

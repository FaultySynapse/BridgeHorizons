import { expect, test } from 'vitest';
import { GEOLOGY, type Layer, MOST, patterns } from './geology';

test('layers go down from the land, and fit into the shader', () => {
  for (const layers of Object.values(GEOLOGY) as (readonly Layer[])[]) {
    expect(layers.length).toBeLessThanOrEqual(MOST);
    expect(layers[0]?.from).toBe(0);
    layers.slice(1).forEach(({ from }, i) => {
      expect(from).toBeGreaterThan(layers[i]?.from ?? 0);
    });
  }
});

test('the patterns have no seams where they repeat', () => {
  const { data, width } = patterns().image;
  const pixels = data as Uint8Array;
  /** The mean difference between two columns or rows, for one of the patterns. */
  const apart = (a: number, b: number, channel: number, isRow: boolean) => {
    const at = (line: number, i: number) =>
      pixels[4 * (isRow ? line * width + i : i * width + line) + channel] ?? 0;
    let sum = 0;
    for (let i = 0; i < width; i++) sum += Math.abs(at(a, i) - at(b, i));
    return sum / width;
  };
  for (const channel of [0, 1, 2, 3]) {
    for (const isRow of [true, false]) {
      const inside = [];
      for (let line = 1; line < width; line++) {
        inside.push(apart(line - 1, line, channel, isRow));
      }
      const most = Math.max(...inside);
      expect(most).toBeGreaterThan(0);
      expect(apart(width - 1, 0, channel, isRow)).toBeLessThanOrEqual(1.2 * most);
    }
  }
});

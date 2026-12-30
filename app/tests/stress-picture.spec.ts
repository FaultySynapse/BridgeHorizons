import { expect, type Page, test } from '@playwright/test';
import { build } from 'vite';
import type { StressSwatches } from '../src/render/stress-scale';
import type { Picture } from './harness/stress-picture';

// What the graphics card makes of a structure cannot be told without one. These draw small made-up
// structures with the game's own view and look at the pixels.

let script = '';
test.beforeAll(async () => {
  const entry = new URL('harness/stress-picture.ts', import.meta.url).pathname;
  const output = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['iife'], name: 'harness' } },
  });
  for (const { output: files } of [output].flat() as { output: { code?: string }[] }[]) {
    script = files[0]?.code ?? '';
  }
});

test.beforeEach(async ({ page }) => {
  await page.setContent('<!doctype html>');
  await page.addScriptTag({ content: script });
});

interface Harness {
  draw(picture: Picture): string[];
  swatches: StressSwatches;
}

const draw = (page: Page, picture: Picture) =>
  page.evaluate((asked) => (window as unknown as Harness).draw(asked), picture);
const swatches = (page: Page) => page.evaluate(() => (window as unknown as Harness).swatches);

/** The colour of the legend for a share from -1 to 1. */
const legend = ({ steps }: StressSwatches, share: number) =>
  steps[Math.floor(((share + 1) / 2) * steps.length)];

/** A square of 1 m, as two triangles. */
const SQUARE = { nodes: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3] };
const SIZE = { width: 100, height: 100 };

/** The same shares in tension and compression at every corner. */
const even = (tension: number, compression: number) =>
  Array.from({ length: 4 }, () => [tension, compression]).flat();

test('draws the colours of the legend', async ({ page }) => {
  const colours = await swatches(page);
  for (const [stress, share] of [
    [even(0.65, 0.1), 0.65],
    [even(0.1, 0.35), -0.35],
  ] as const) {
    const seen = await draw(page, { ...SIZE, mesh: SQUARE, stress });
    expect(new Set(seen)).toEqual(new Set([legend(colours, share)]));
  }
});

test('never shows shear as no stress', async ({ page }) => {
  const colours = await swatches(page);
  // Pull is a little stronger on the left, and push on the right.
  const [left, right] = [
    [0.86, 0.84],
    [0.84, 0.86],
  ] as const;
  const stress = [...left, ...right, ...right, ...left];
  const seen = await draw(page, { ...SIZE, mesh: SQUARE, stress });
  expect(new Set(seen)).toEqual(new Set([legend(colours, 0.85), legend(colours, -0.85)]));
});

test('shows the worse of two members that overlap, whichever is first', async ({ page }) => {
  const colours = await swatches(page);
  const mesh = {
    nodes: [...SQUARE.nodes, ...SQUARE.nodes],
    triangles: [...SQUARE.triangles, ...SQUARE.triangles.map((node) => node + 4)],
  };
  const [mild, severe] = [even(0.25, 0), even(0, 0.65)];
  for (const stress of [
    [...mild, ...severe],
    [...severe, ...mild],
  ]) {
    // Also where each has a layer of its own.
    for (const layers of [{}, { members: [2, 4] }]) {
      const seen = await draw(page, { ...SIZE, mesh, stress, ...layers });
      expect(new Set(seen)).toEqual(new Set([legend(colours, -0.65)]));
    }
  }
});

test('looks at stress between the nodes to find the worse member', async ({ page }) => {
  const colours = await swatches(page);
  const mesh = {
    nodes: [...SQUARE.nodes, ...SQUARE.nodes],
    triangles: [...SQUARE.triangles, ...SQUARE.triangles.map((node) => node + 4)],
  };
  // One goes from push to pull and has none in the middle. The other is pulled evenly.
  const turning = [0, 0.85, 0.85, 0, 0.85, 0, 0, 0.85];
  const seen = await draw(page, { ...SIZE, mesh, stress: [...turning, ...even(0.55, 0)] });
  const row = 50 * SIZE.width;
  expect(seen[row + 50]).toBe(legend(colours, 0.55));
  expect(seen[row + 1]).toBe(legend(colours, -0.85));
  expect(seen[row + 98]).toBe(legend(colours, 0.85));
});

test('keeps a test load in front of stressed members', async ({ page }) => {
  const colours = await swatches(page);
  const picture = { ...SIZE, mesh: SQUARE, stress: even(0, 3) };
  const seen = await draw(page, { ...picture, load: { x: 0.5, y: 0 } });
  const overload: string[] = colours.overload.compression;
  expect(seen.filter((colour) => overload.includes(colour))).toEqual([]);
});

test('lets no ground through between its triangles', async ({ page }) => {
  // A long beam of many small triangles, seen as in the game, with stress that varies a little.
  const [along, across] = [104, 4];
  const nodes: number[] = [];
  const triangles: number[] = [];
  const stress: number[] = [];
  for (let i = 0; i <= along; i++) {
    for (let j = 0; j <= across; j++) {
      nodes.push((i / along - 0.5) * 26, (j / across - 0.5) * 4);
      stress.push(0.0001 * i, 0.01 * j);
      const a = i * (across + 1) + j;
      const b = a + across + 1;
      if (i < along && j < across) triangles.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const [width, height] = [844, 390];
  const picture = { width, height, mesh: { nodes, triangles }, stress, ground: true };
  const seen = await draw(page, picture);
  const middle = seen.filter((_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return Math.abs(x - width / 2) < 100 && Math.abs(y - height / 2) < 15;
  });
  expect(middle).toContain(legend(await swatches(page), -0.05));
  const green = middle.filter((colour) => {
    const [r = 0, g = 0, b = 0] = (colour.match(/\d+/g) ?? []).map(Number);
    return g > Math.max(r, b);
  });
  expect(green).toEqual([]);
});

test('marks a spot over the limit that is too small for a stripe, and none below it', async ({
  page,
}) => {
  const colours = await swatches(page);
  const [, dark] = colours.overload.tension;
  // Stress falls away from a peak in the middle, which is over the limit within about 5 pixels.
  const fan = (x: number) => ({
    nodes: [x + 0.5, 0.5, x, 0, x + 1, 0, x + 1, 1, x, 1],
    triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1],
  });
  const peak = (tension: number) => [tension, 0, ...even(0, 0)];
  // Stripes are longer than this, so that at some of these places the peak misses the dark ones.
  for (const x of [0, 0.15, 0.3, 0.45]) {
    const picture = { width: 160, height: 100, mesh: fan(x) };
    expect(await draw(page, { ...picture, stress: peak(1.1) })).toContain(dark);
    expect(await draw(page, { ...picture, stress: peak(0.99) })).not.toContain(dark);
  }
});

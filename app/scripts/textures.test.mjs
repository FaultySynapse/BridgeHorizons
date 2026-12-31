import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { KEPT } from '../src/render/pictures';
import { evened, joinAcross, normalsOf, SPARE, turned } from './picture-maths.mjs';
import { listOf, problemsOf, ROOT, sorted, textures } from './texture-tree.mjs';

/** A grey picture. */
function picture(width, height, value) {
  const data = Float32Array.from({ length: 4 * width * height }, (_, i) =>
    value(Math.floor(i / 4) % width, Math.floor(i / 4 / width)),
  );
  return { width, height, data };
}
const at = ({ width, data }, x, y = 0) => data[4 * (y * width + x)];

test('every texture has what its status says', () => {
  expect(textures().flatMap(problemsOf)).toEqual([]);
});

test('finds a texture whose folder contradicts its status', () => {
  const clay = { name: 'clay', maps: ['colour'], rounds: [], pending: 'Clay.', files: [] };
  expect(problemsOf({ ...clay, status: 'needs generation run' })).toEqual([]);
  expect(problemsOf({ ...clay, status: 'in use' })).toHaveLength(2);
  const files = ['original.webp'];
  expect(problemsOf({ ...clay, status: 'needs generation run', files })).toHaveLength(1);
});

test('the list is up to date. If not, run `npm run textures`', () => {
  expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).toBe(listOf(textures()));
});

test('a texture says that it waits if nothing in the game shows it', () => {
  const code = ['materials.ts', 'scenery/surfaces.ts']
    .map((file) => readFileSync(join(import.meta.dirname, '../src/render', file), 'utf8'))
    .join();
  for (const { name, waitsFor } of textures())
    expect([name, code.includes(`'${name}'`)]).toEqual([name, waitsFor === undefined]);
});

test('sorts the files of a round, and takes nothing that does not fit', () => {
  const known = [
    { name: 'clay', maps: ['colour', 'height'], pending: 'Clay.' },
    { name: 'asphalt', maps: ['colour'], pending: 'Asphalt.' },
    { name: 'sand', maps: ['colour'], pending: null },
  ];
  const kinds = (files, partial) =>
    [...sorted(files, known, partial)].map(([name, some]) => [name, some.map(({ kind }) => kind)]);
  expect(kinds(['Clay.PNG', 'clay-height.jpg', 'asphalt.jpeg', 'notes.txt'])).toEqual([
    ['clay', ['colour', 'height']],
    ['asphalt', ['colour']],
  ]);
  expect(kinds(['clay.png'], true)).toEqual([['clay', ['colour']]]);
  for (const files of [
    [],
    ['clya.png'],
    ['clay.png'],
    ['clay-height.png'],
    ['clay.png', 'clay.jpg', 'clay-height.png'],
    ['clay.png', 'clay-height-2.png'],
    ['asphalt.png', 'asphalt-height.png'],
    ['sand.png'],
  ])
    expect(() => sorted(files, known), files.join()).toThrow();
});

test('a slope repeats without a seam, across and up', () => {
  const across = joinAcross(
    picture(80, 4, (x) => x),
    64,
  );
  expect(across.width).toBe(64);
  // The last pixel is followed by nearly what came after it.
  expect(at(across, 63)).toBe(63);
  expect(at(across, 0)).toBe(62);
  expect(at(across, 40)).toBe(40);
  const up = turned(joinAcross(turned(picture(4, 80, (_, y) => y)), 64));
  expect([up.width, up.height]).toEqual([4, 64]);
  expect(at(up, 0, 0)).toBe(62);
});

test('the game knows how much of a picture the import keeps', () => {
  expect(KEPT * SPARE).toBeCloseTo(1, 12);
});

test('evens out light but keeps detail and the average', () => {
  const lit = picture(64, 64, (x) => 100 + 40 * Math.sin((x / 64) * 2 * Math.PI) + 10 * (x % 2));
  const even = evened(lit, [8, 8]);
  const mean = ({ data }) => data.reduce((sum, value) => sum + value, 0) / data.length;
  const spread = (from) => Math.abs(at(from, 16) - at(from, 48));
  expect(spread(lit)).toBeCloseTo(80);
  expect(spread(even)).toBeLessThan(30);
  expect(at(even, 17) - at(even, 16)).toBeGreaterThan(8);
  expect(mean({ data: even.data.filter((_, i) => i % 4 < 3) })).toBeCloseTo(105, 0);
});

test('normals lean away from what is higher', () => {
  const ridge = normalsOf(
    picture(
      64,
      64,
      (x, y) => 128 + 60 * Math.sin((x / 64) * 2 * Math.PI) + 60 * Math.cos((y / 64) * 2 * Math.PI),
    ),
    0.1,
  );
  const [red, green, blue] = ridge.data.slice(4 * (48 * 64 + 0));
  // Higher to the right, and higher below.
  expect(red).toBeLessThan(120);
  // Halfway down it is lowest, so at three quarters it rises further down.
  expect(green).toBeGreaterThan(135);
  expect(blue).toBeGreaterThan(200);
  const flat = normalsOf(
    picture(8, 8, () => 90),
    0.1,
  );
  expect([...flat.data.slice(0, 3)]).toEqual([127.5, 127.5, 255]);
});

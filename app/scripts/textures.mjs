// `npm run textures` updates the list in textures/README.md. `npm run textures -- add <folder>` first
// takes in the pictures of a round, named like clay.png, clay-height.png and clay-roughness.png.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from '@playwright/test';
import { IN_USE, listOf, PENDING, problemsOf, ROOT, textures } from './texture-tree.mjs';

/** Pixels along each side. Colour matters most, and four times the pixels take four times the memory. */
const SIZES = { colour: 1024, height: 512, roughness: 512 };
const QUALITY = { colour: 0.8, height: 0.85, roughness: 0.8 };
/** Of the width of a picture, how much higher white is than black. Image generators exaggerate. */
const RELIEF = 0.012;
const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Runs in the browser, which can read and write every kind of picture. Answers with a WebP. */
async function convert({ source, maths, kind, size, moves, relief, quality }) {
  const { SPARE, joinAcross, turned, evened, normalsOf } = await import(maths);
  const image = new Image();
  image.src = source;
  await image.decode();
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const wide = Math.round(size * SPARE);
  const high = moves[1] ? wide : size;
  const canvas = new OffscreenCanvas(wide, high);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, 0, 0, side, side, 0, 0, wide, high);
  let picture = pen.getImageData(0, 0, wide, high);
  // Rows differ on purpose, so those are only evened out along their length.
  if (kind !== 'roughness') picture = evened(picture, moves[1] ? [8, 8] : [8, 1]);
  picture = joinAcross(picture, size);
  if (moves[1]) picture = turned(joinAcross(turned(picture), size));
  if (kind === 'height') picture = normalsOf(picture, relief);
  const result = new OffscreenCanvas(size, size);
  const pixels = new ImageData(new Uint8ClampedArray(picture.data), size, size);
  result.getContext('2d').putImageData(pixels, 0, 0);
  const blob = await result.convertToBlob({ type: 'image/webp', quality });
  let text = '';
  for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte);
  return { webp: btoa(text), side };
}

async function add(folder) {
  const known = new Map(textures().map((texture) => [texture.name, texture]));
  const given = new Map();
  for (const file of readdirSync(folder)) {
    const type = TYPES[extname(file).toLowerCase()];
    if (!type) continue;
    const [name, kind = 'colour'] = file.slice(0, -extname(file).length).toLowerCase().split('-');
    if (!known.has(name) || !(kind in SIZES)) throw new Error(`Which texture is ${file}?`);
    given.set(name, [...(given.get(name) ?? []), { kind, type, path: join(folder, file) }]);
  }
  // All of them are checked before any is changed.
  for (const [name, files] of given) {
    const kinds = files.map(({ kind }) => kind);
    if (!kinds.includes('colour')) throw new Error(`${name} has no colour picture`);
    if (new Set(kinds).size < kinds.length) throw new Error(`${name} has two pictures of a kind`);
    if (!known.get(name).pending) throw new Error(`${name} has no ${PENDING} to file with it`);
  }
  if (given.size === 0) throw new Error(`There are no pictures in ${folder}`);
  const maths = `data:text/javascript;base64,${readFileSync(join(import.meta.dirname, 'picture-maths.mjs')).toString('base64')}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [name, files] of given) await take(page, maths, known.get(name), files);
  } finally {
    await browser.close();
  }
}

async function take(page, maths, { name, pending: _, files: old, ...about }, files) {
  const made = [];
  for (const { kind, type, path } of files) {
    const { webp, side } = await page.evaluate(convert, {
      source: `data:${type};base64,${readFileSync(path).toString('base64')}`,
      maths,
      kind,
      size: SIZES[kind],
      moves: about.moves,
      relief: about.relief ?? RELIEF,
      quality: QUALITY[kind],
    });
    if (side < SIZES[kind]) console.warn(`${path} is only ${side} pixels wide`);
    made.push([kind === 'height' ? 'normal' : kind, Buffer.from(webp, 'base64')]);
  }
  const home = join(ROOT, name);
  // Pictures of another round would not line up with these.
  for (const file of old.filter((file) => file.endsWith('.webp'))) rmSync(join(home, file));
  for (const [kind, webp] of made) {
    writeFileSync(join(home, `${kind}.webp`), webp);
    console.log(`${name}/${kind}.webp: ${Math.round(webp.length / 1024)} KB`);
  }
  const round = about.rounds.length + 1;
  mkdirSync(join(home, 'rounds'), { recursive: true });
  renameSync(join(home, PENDING), join(home, 'rounds', `${round}.txt`));
  const today = new Date().toISOString().slice(0, 10);
  const next = { ...about, status: IN_USE, rounds: [...about.rounds, { round, added: today }] };
  writeFileSync(join(home, 'about.json'), `${JSON.stringify(next, null, 2)}\n`);
}

const [command, folder] = process.argv.slice(2);
if (command === 'add' && folder) await add(folder);
else if (command) throw new Error('Use `npm run textures` or `npm run textures -- add <folder>`');
const all = textures();
const wrong = all.flatMap(problemsOf);
writeFileSync(join(ROOT, 'README.md'), listOf(all));
if (wrong.length > 0) throw new Error(wrong.join('\n'));

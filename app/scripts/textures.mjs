// `npm run textures` updates the list in textures/README.md. `npm run textures -- add <folder>` first
// takes in the pictures of a round, named like clay.png, clay-height.png and clay-roughness.png.

import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { SPARE } from './picture-maths.mjs';
import {
  IN_USE,
  KINDS,
  listOf,
  PENDING,
  problemsOf,
  ROOT,
  sorted,
  textures,
  WAITS,
} from './texture-tree.mjs';

/** Pixels along each side. Colour matters most, and four times the pixels take four times the memory. */
const SIZES = { colour: 1024, height: 512, roughness: 512 };
const QUALITY = { colour: 0.8, height: 0.85, roughness: 0.8 };
/** Of the width of a picture, how much higher white is than black. Image generators exaggerate. */
const RELIEF = 0.012;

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

async function add(folder, partial) {
  const all = textures();
  const given = sorted(readdirSync(folder), all, partial);
  const script = readFileSync(join(import.meta.dirname, 'picture-maths.mjs')).toString('base64');
  const maths = `data:text/javascript;base64,${script}`;
  const browser = await chromium.launch();
  const made = [];
  try {
    const page = await browser.newPage();
    for (const [name, files] of given) {
      const texture = all.find((texture) => texture.name === name);
      made.push([texture, await converted(page, maths, texture, folder, files)]);
    }
  } finally {
    await browser.close();
  }
  // Only once all of them could be read, so that a round is never half done.
  for (const [texture, pictures] of made) file(texture, pictures);
}

/** The pictures that the game gets from these files, by what they show. */
async function converted(page, maths, { moves, relief = RELIEF }, folder, files) {
  const pictures = new Map();
  for (const { file, kind, type } of files) {
    const source = `data:${type};base64,${readFileSync(join(folder, file)).toString('base64')}`;
    const [size, quality] = [SIZES[kind], QUALITY[kind]];
    const job = { source, maths, kind, size, moves, relief, quality };
    const { webp, side } = await page.evaluate(convert, job).catch((cause) => {
      throw new Error(`${file} could not be read`, { cause });
    });
    if (side < size) console.warn(`${file} is only ${side} pixels wide`);
    pictures.set(kind, Buffer.from(webp, 'base64'));
  }
  return pictures;
}

/** Puts a round in the folder of its texture, with the prompts that were used. */
function file({ name, pending: _, files: old, ...about }, pictures) {
  const home = join(ROOT, name);
  // Pictures of another round would not line up with these.
  for (const other of old.filter((other) => other.endsWith('.webp'))) rmSync(join(home, other));
  const round = about.rounds.length + 1;
  const prompts = join(home, 'rounds', `${round}`);
  mkdirSync(prompts, { recursive: true });
  renameSync(join(home, PENDING), join(prompts, 'prompt.txt'));
  for (const [kind, webp] of pictures) {
    writeFileSync(join(home, KINDS[kind]), webp);
    console.log(`${name}/${KINDS[kind]}: ${Math.round(webp.length / 1024)} KB`);
    // Those are shared, and may change before the next round.
    if (kind !== 'colour')
      copyFileSync(join(ROOT, `${kind}-prompt.txt`), join(prompts, `${kind}-prompt.txt`));
  }
  const next = {
    ...about,
    // Less than was generated, because the edges now lie over each other.
    span: about.moves.map((moves) => (moves ? about.metres / SPARE : about.metres)),
    status: about.waitsFor ? WAITS : IN_USE,
    rounds: [...about.rounds, { round, added: new Date().toISOString().slice(0, 10) }],
  };
  writeFileSync(join(home, 'about.json'), `${JSON.stringify(next, null, 2)}\n`);
}

const [command, folder, option] = process.argv.slice(2);
if (command === 'add' && folder) await add(folder, option === '--partial');
else if (command) throw new Error('Use `npm run textures` or `npm run textures -- add <folder>`');
const all = textures();
const wrong = all.flatMap(problemsOf);
writeFileSync(join(ROOT, 'README.md'), listOf(all));
if (wrong.length > 0) throw new Error(wrong.join('\n'));

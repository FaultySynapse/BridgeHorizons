// The tree of textures in `textures/`, and the list in its README that is made from it.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

export const ROOT = join(import.meta.dirname, '../textures');
export const PENDING = 'pending-prompt.txt';
export const NEEDS_RUN = 'needs generation run';
export const IN_USE = 'in use';
/** It has pictures, but nothing in the game shows them yet. `waitsFor` says what has to come first. */
export const WAITS = 'waiting for the game';
/** What can be handed in, and the file that the game gets from it. */
export const KINDS = { colour: 'colour.webp', height: 'normal.webp', roughness: 'roughness.webp' };
export const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const read = (...path) => readFileSync(join(ROOT, ...path), 'utf8').trim();

/** Every texture, the most valuable first. */
export function textures() {
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      name,
      ...JSON.parse(read(name, 'about.json')),
      pending: existsSync(join(ROOT, name, PENDING)) ? read(name, PENDING) : null,
      files: readdirSync(join(ROOT, name)),
    }))
    .sort((a, b) => a.order - b.order);
}

/** What is wrong with a texture's folder, in words. */
export function problemsOf({ name, status, rounds, pending, files, maps, waitsFor }) {
  const wrong = [];
  const say = (isWrong, what) => isWrong && wrong.push(`${name}: ${what}`);
  const pictures = files.filter((file) => file.endsWith('.webp'));
  const hasPicture = pictures.includes(KINDS.colour);
  say(![NEEDS_RUN, IN_USE, WAITS].includes(status), `unknown status "${status}"`);
  say((status === NEEDS_RUN) !== (pending !== null), 'a prompt is pending if it needs a run');
  say(status !== NEEDS_RUN && !hasPicture, `is ${status} without a picture`);
  say(status === (waitsFor ? IN_USE : WAITS), 'waits for the game if it says what for');
  say(hasPicture !== rounds.length > 0, 'has a picture if there was a round');
  const known = maps.map((map) => KINDS[map]);
  // The game would download these.
  for (const file of pictures) say(!known.includes(file), `${file} is not one of its pictures`);
  rounds.forEach(({ round }, i) => {
    say(round !== i + 1, 'rounds count up from 1');
    const prompt = join(ROOT, name, 'rounds', `${round}`, 'prompt.txt');
    say(!existsSync(prompt), `round ${round} has no prompt`);
  });
  return wrong;
}

/**
 * Which texture each file of a round is for, as a map from names to files. Throws if anything does not
 * fit, or is missing unless it may be `partial`.
 */
export function sorted(files, all, partial = false) {
  const given = new Map();
  for (const file of files) {
    const type = TYPES[extname(file).toLowerCase()];
    if (!type) continue;
    const [name, kind = 'colour', ...more] = file
      .slice(0, -extname(file).length)
      .toLowerCase()
      .split('-');
    const texture = all.find((texture) => texture.name === name);
    if (!texture || more.length > 0) throw new Error(`Which texture is ${file}?`);
    if (!texture.maps.includes(kind)) throw new Error(`${name} has no use for ${file}`);
    const others = given.get(name) ?? [];
    if (others.some((other) => other.kind === kind)) throw new Error(`${name} has two for ${kind}`);
    given.set(name, [...others, { file, kind, type }]);
  }
  for (const [name, some] of given) {
    const { maps, pending } = all.find((texture) => texture.name === name);
    if (!pending) throw new Error(`${name} has no ${PENDING} to file with it`);
    const missing = maps.filter((map) => !some.some(({ kind }) => kind === map));
    if (missing.includes('colour')) throw new Error(`${name} has no colour picture`);
    if (missing.length > 0 && !partial)
      throw new Error(`${name} lacks ${missing.join(' and ')}. Add --partial to go on without`);
  }
  if (given.size === 0) throw new Error('There are no pictures');
  return given;
}

const code = (text) => `\`\`\`text\n${text}\n\`\`\``;

/** The README, for v to paste prompts from. */
export function listOf(all) {
  const waiting = all.filter(({ pending }) => pending);
  const row = ({ name, use, metres, maps, status, rounds, files, waitsFor }) => {
    const picture = files.includes('colour.webp')
      ? `<img src="${name}/colour.webp" width="96" alt="${name}">`
      : 'none yet';
    const missing = maps.filter((map) => rounds.length > 0 && !files.includes(KINDS[map]));
    const pictures = maps.map((map) => (missing.includes(map) ? `${map} (missing)` : map));
    const where = waitsFor ? `${use}. Not in the game before ${waitsFor}` : use;
    return `| [${name}](${name}) | ${picture} | ${status} | ${rounds.length} | ${where} | ${metres} m | ${pictures.join(', ')} |`;
  };
  const request = ({ name, pending, maps, rounds, moves }) => {
    const names = maps.map((map) => (map === 'colour' ? `${name}.png` : `${name}-${map}.png`));
    const last = rounds.at(-1)?.verdict;
    return [
      `### ${name}`,
      `Round ${rounds.length + 1}. Hand back ${names.map((file) => `\`${file}\``).join(', ')}.${last ? ` Last round: ${last}` : ''}${moves[1] ? '' : ' Its rows have to meet at the top and bottom edge, because the import only hides seams at the sides.'}`,
      code(pending),
    ].join('\n\n');
  };
  return `${[
    '<!-- Made by `npm run textures` from the folders here. Do not edit. -->',
    '# Textures',
    'Textures that pictures can replace, the most valuable first. The game makes up the others in code, and these too until they have a picture. Each folder has `about.json` with its use and status, its current pictures, the prompt that is pending, and the prompts of each earlier round in `rounds/`.',
    '| Texture | Now | Status | Rounds | Use | Covers | Pictures |\n| --- | --- | --- | --- | --- | --- | --- |\n' +
      all.map(row).join('\n'),
    '## Running a round',
    [
      '1. Paste a prompt from below into an image generator. Ask for a square picture of 2048 × 2048, or at least 1024 × 1024.',
      '2. In the same chat, paste the height prompt, and the roughness prompt where the texture asks for it.',
      '3. Name the files as listed. PNG is best, and JPEG works.',
      '4. Attach them in the project thread about textures, with anything you noticed. A few at a time is fine.',
    ].join('\n'),
    'Pass over a picture with one thing you notice at once, such as a big stone. It would stand out every time the picture repeats. Edges that do not quite match are fine.',
    '### Height prompt',
    code(read('height-prompt.txt')),
    '### Roughness prompt',
    code(read('roughness-prompt.txt')),
    '## Prompts to run',
    ...(waiting.length > 0 ? waiting.map(request) : ['None.']),
    '## Adding a round',
    'Put the files in a folder, and run `npm run textures -- add <folder>` in `app/`. It evens out the light, hides the seams, shrinks the pictures, calculates normal maps from heights, files the prompts in `rounds/`, and updates this list. It refuses a round without all pictures the list asks for, unless you add `--partial`. Originals stay out of the repository. They go to `textures/<name>/round-<n>/` in the project files.',
    'To ask for another round, write `pending-prompt.txt`, set the status to `needs generation run`, say in `verdict` of the last round what was wrong with it, and run `npm run textures`.',
  ].join('\n\n')}\n`;
}

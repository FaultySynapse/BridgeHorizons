// The tree of textures in `textures/`, and the list in its README that is made from it.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '../textures');
export const PENDING = 'pending-prompt.txt';
export const NEEDS_RUN = 'needs generation run';
export const IN_USE = 'in use';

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
export function problemsOf({ name, status, rounds, pending, files }) {
  const wrong = [];
  const say = (isWrong, what) => isWrong && wrong.push(`${name}: ${what}`);
  const hasPicture = files.includes('colour.webp');
  say(![NEEDS_RUN, IN_USE].includes(status), `unknown status "${status}"`);
  say((status === NEEDS_RUN) !== (pending !== null), 'a prompt is pending if it needs a run');
  say(status === IN_USE && !hasPicture, 'is in use without a picture');
  say(hasPicture !== rounds.length > 0, 'has a picture if there was a round');
  rounds.forEach(({ round }, i) => {
    say(round !== i + 1, 'rounds count up from 1');
    say(!existsSync(join(ROOT, name, 'rounds', `${round}.txt`)), `round ${round} has no prompt`);
  });
  return wrong;
}

const code = (text) => `\`\`\`text\n${text}\n\`\`\``;

/** The README, for v to paste prompts from. */
export function listOf(all) {
  const waiting = all.filter(({ pending }) => pending);
  const row = ({ name, use, metres, maps, status, rounds, files }) => {
    const picture = files.includes('colour.webp')
      ? `<img src="${name}/colour.webp" width="96" alt="${name}">`
      : 'none yet';
    return `| [${name}](${name}) | ${picture} | ${status} | ${rounds.length} | ${use} | ${metres} m | ${maps.join(', ')} |`;
  };
  const request = ({ name, pending, maps, rounds }) => {
    const names = maps.map((map) => (map === 'colour' ? `${name}.png` : `${name}-${map}.png`));
    const last = rounds.at(-1)?.verdict;
    return [
      `### ${name}`,
      `Round ${rounds.length + 1}. Hand back ${names.map((file) => `\`${file}\``).join(', ')}.${last ? ` Last round: ${last}` : ''}`,
      code(pending),
    ].join('\n\n');
  };
  return `${[
    '<!-- Made by `npm run textures` from the folders here. Do not edit. -->',
    '# Textures',
    'Every texture of the game, the most valuable first. Each folder has `about.json` with its use and status, the pictures the game uses now, the prompt that is pending, and the prompts of all earlier rounds in `rounds/`.',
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
    'Put the files in a folder, and run `npm run textures -- add <folder>` in `app/`. It evens out the light, hides the seams, shrinks the pictures, calculates normal maps from heights, moves the pending prompt to `rounds/`, and updates this list. Originals stay out of the repository. They go to `textures/<name>/round-<n>/` in the project files.',
    'To ask for another round, write `pending-prompt.txt`, set the status to `needs generation run`, say in `verdict` of the last round what was wrong with it, and run `npm run textures`.',
  ].join('\n\n')}\n`;
}

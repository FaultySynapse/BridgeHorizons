// Looks for the cheapest bridges that pass the scenarios. Not part of the game.
//
//   npm run optimize -- [scenario ids] [--looks 400] [--seed 1] [--out finds.jsonl]
//
// See docs/tech/optimizer.md.

import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    looks: { type: 'string', default: '400' },
    seed: { type: 'string', default: '1' },
    out: { type: 'string', default: '../target/optimize.jsonl' },
  },
});

// Vite reads the scenarios as the game does.
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { TREE, challengeOf, testSiteOf } = await vite.ssrLoadModule('/src/scenarios/index.ts');
const { STRUCTURE_WIDTH, GRID_STEP, heightsOf } = await vite.ssrLoadModule('/src/placeholders.ts');
await vite.close();

const scenarios = TREE.map(({ scenario }) => scenario);
const unknown = positionals.filter((id) => !scenarios.some((scenario) => scenario.id === id));
if (unknown.length > 0) {
  console.error(
    `No scenario ${unknown.join(', ')}. There are: ${scenarios.map(({ id }) => id).join(', ')}`,
  );
  process.exit(1);
}
const briefs = scenarios
  .filter(({ id }) => positionals.length === 0 || positionals.includes(id))
  .map((scenario) => ({
    id: scenario.id,
    name: scenario.name,
    site: testSiteOf(scenario),
    challenge: challengeOf(scenario),
    stocks: scenario.materials.map((material) => ({ material, ...heightsOf(material) })),
    width: STRUCTURE_WIDTH,
    grid: GRID_STEP,
  }));

mkdirSync(dirname(values.out), { recursive: true });
const cargo = spawn('cargo', ['run', '--release', '--quiet', '-p', 'bh-optimize'], {
  cwd: '..',
  stdio: ['pipe', 'pipe', 'inherit'],
});
cargo.stdout.pipe(createWriteStream(values.out));
cargo.stdin.end(JSON.stringify({ briefs, looks: Number(values.looks), seed: Number(values.seed) }));
cargo.on('close', (code) => {
  if (code === 0) console.log(`\nThe designs are in ${values.out}`);
  process.exitCode = code ?? 1;
});

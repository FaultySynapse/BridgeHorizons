// Takes pictures of the scenes in look.ts: `node trials/shoot.mjs jobs.json`, with `npm run dev -- --port 5199` running.
// Jobs are { scale?, shots: [{ out, scene, view?, run? }] }.

import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: jobs.scale ?? 1,
});
page.on('pageerror', (e) => console.log('ERR', e.message));
page.on('console', (e) => e.type() === 'error' && console.log(e.text()));
await page.goto('http://localhost:5199/trials/look.html');
await page.waitForFunction(() => document.title === 'ready');
for (const { out, scene, run, ...rest } of jobs.shots) {
  try {
    const built = await page.evaluate(([s, r]) => window.show(s, r), [scene, rest]);
    const moved =
      run && (await page.evaluate(([s, r]) => window.run(s, r.at ?? null, r.layers), [scene, run]));
    await page.screenshot({ path: out });
    console.log(
      scene,
      'ms:',
      built.toFixed(1),
      moved?.toFixed?.(1) ?? '',
      await page.evaluate(() => window.cost()),
    );
  } catch (error) {
    console.log(scene, error.message);
  }
}
await browser.close();

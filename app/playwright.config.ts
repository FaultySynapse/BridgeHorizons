import { defineConfig, devices } from '@playwright/test';
import { OPEN_LEVELS } from './tests/open-levels';

// The public site lives under this path, so the tests catch links that only work from the root.
const base = '/BridgeHorizons/';
const url = `http://localhost:4173${base}`;

const SAVED = JSON.stringify({ passed: OPEN_LEVELS, bought: {} });

export default defineConfig({
  testDir: 'tests',
  forbidOnly: true,
  // Also the tests within a file, so that CI can split them into parts of about the same size.
  fullyParallel: true,
  workers: 2,
  // Well above the defaults, because machines without a graphics card draw slowly. Several tests take 20
  // to 30 s on a usual one, and some machines of CI are 2.5 times slower.
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: url,
    // The surroundings, shadows and reflections take long to draw without a graphics card. One test
    // turns them on. Most tests need every tool, so they start in the first challenge, as a player who has
    // passed the levels that bring one.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(url).origin,
          localStorage: [
            { name: 'bridge-horizons.surroundings', value: 'plain' },
            { name: 'bridge-horizons.scenario.1', value: 'first-crossing' },
            { name: 'bridge-horizons.progress.1', value: SAVED },
          ],
        },
      ],
    },
  },
  webServer: { command: `npx vite preview --port 4173 --strictPort --base ${base}`, url },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'phone-webkit', use: { ...devices['iPhone 15'] } },
  ],
});

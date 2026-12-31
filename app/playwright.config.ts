import { defineConfig, devices } from '@playwright/test';

// The public site lives under this path, so the tests catch links that only work from the root.
const base = '/BridgeHorizons/';
const url = `http://localhost:4173${base}`;

const PAST_LESSONS = JSON.stringify({
  passed: { 'prop-it-up': { achievements: [] } },
  bought: {},
});

export default defineConfig({
  testDir: 'tests',
  forbidOnly: true,
  workers: 2,
  // Twice the defaults, because machines without a graphics card draw slowly.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: url,
    // The surroundings, shadows and reflections take long to draw without a graphics card. One test
    // turns them on. Most tests need every tool, so they start in the first challenge, as a player who is
    // past the lessons.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(url).origin,
          localStorage: [
            { name: 'bridge-horizons.surroundings', value: 'plain' },
            { name: 'bridge-horizons.scenario.1', value: 'first-crossing' },
            { name: 'bridge-horizons.progress.1', value: PAST_LESSONS },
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

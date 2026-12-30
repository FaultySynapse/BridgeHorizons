import { defineConfig, devices } from '@playwright/test';

// The public site lives under this path, so the tests catch links that only work from the root.
const base = '/BridgeHorizons/';
const url = `http://localhost:4173${base}`;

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
    // turns them on.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(url).origin,
          localStorage: [{ name: 'bridge-horizons.surroundings', value: 'plain' }],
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

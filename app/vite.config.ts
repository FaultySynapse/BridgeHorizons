import { defineConfig } from 'vite';

export default defineConfig({
  // So that unit tests can run the core, through `run-in-place.ts`.
  assetsInclude: ['**/*.wasm'],
  // Relative paths let the same build run from any web path or inside a mobile app shell.
  base: './',
  build: { target: 'es2023' },
  worker: { format: 'es' },
});

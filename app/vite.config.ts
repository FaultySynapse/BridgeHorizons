import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the same build run from any web path or inside a mobile app shell.
  base: './',
  build: { target: 'es2023' },
  worker: { format: 'es' },
});

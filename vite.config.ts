import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { specPlugin } from './vite-plugins/spec.ts';

// Pin the root to this file's folder (drive letter upper-cased on Windows), so
// dev, build and tests resolve paths the same way whatever the shell's cwd.
// Run tests through `npm test` (scripts/test.mjs): under Git Bash, Node starts
// with a lowercase drive letter and a bare `npx vitest` loads Vitest twice.
const root = fileURLToPath(new URL('.', import.meta.url)).replace(/^[a-z]:/, (d) => d.toUpperCase());

export default defineConfig({
  root,
  base: './',
  plugins: [specPlugin()],
  server: { port: 5173, open: false },
  // Scan every source file up front so three.js and its addons are pre-bundled
  // before the first Bench opens (otherwise Vite re-optimizes and reloads the page).
  optimizeDeps: {
    // test files contribute no browser dependencies, and an agent's half-written one must not break the scan
    entries: ['index.html', 'src/**/*.ts', '!src/**/*.test.ts'],
    include: ['three', 'marked'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
  test: {
    root,
    environment: 'node',
    // many agents test at once on one machine: heavy station tests need room, not a 5 s limit
    testTimeout: 60_000,
    hookTimeout: 120_000,
    include: ['src/**/*.test.ts'],
  },
});

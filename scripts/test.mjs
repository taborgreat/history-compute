#!/usr/bin/env node
/**
 * Run the tests: `npm test` or `npm test -- src/stations/a2`.
 *
 * Why a launcher: on Windows a shell like Git Bash (cd /c/Users/...) starts Node
 * with a lowercase drive letter ('c:\...'). Vitest loads its own modules from
 * that path but resolves the test files against 'C:/...', so two copies of
 * Vitest load and every suite fails with "Cannot read properties of undefined
 * (reading 'config')". Starting Vitest with the drive letter upper-cased avoids
 * it, whatever shell you use.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..').replace(/^[a-z]:/, (d) => d.toUpperCase());
const args = process.argv.slice(2);
const r = spawnSync(process.execPath, [resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', ...args], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);

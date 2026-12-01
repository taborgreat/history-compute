/**
 * Exposes the two documents to the app as a virtual module, parsed at build time:
 *   import { stations, branches, readingLinks, learnOrder, readingMarkdown } from 'virtual:spec'
 * Owned by the lead. Editing either .md file hot-reloads the app.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { parseReadingLinks, parseSpec, readingOrder } from '../src/spec/parse.ts';

const VIRTUAL = 'virtual:spec';
const RESOLVED = '\0virtual:spec';

export function specPlugin(): Plugin {
  let root = process.cwd();
  return {
    name: 'bench-spec',
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : undefined;
    },
    load(id) {
      if (id !== RESOLVED) return undefined;
      const specPath = resolve(root, 'history-of-computing-sim.md');
      const readingPath = resolve(root, 'history-of-computing.md');
      this.addWatchFile(specPath);
      this.addWatchFile(readingPath);
      const spec = parseSpec(readFileSync(specPath, 'utf8'));
      const reading = readFileSync(readingPath, 'utf8');
      return [
        `export const branches = ${JSON.stringify(spec.branches)};`,
        `export const stations = ${JSON.stringify(spec.stations)};`,
        `export const readingLinks = ${JSON.stringify(parseReadingLinks(reading))};`,
        `export const learnOrder = ${JSON.stringify(readingOrder(reading))};`,
        `export const readingMarkdown = ${JSON.stringify(reading)};`,
      ].join('\n');
    },
    handleHotUpdate(ctx) {
      if (ctx.file.endsWith('.md')) {
        const mod = ctx.server.moduleGraph.getModuleById(RESOLVED);
        if (mod) {
          ctx.server.moduleGraph.invalidateModule(mod);
          ctx.server.ws.send({ type: 'full-reload' });
        }
      }
    },
  };
}

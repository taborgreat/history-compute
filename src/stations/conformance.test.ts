/**
 * Every built station, checked against the contracts automatically. Owned by
 * the lead. A station that fails here doesn't pass its gate, whatever else it does.
 *
 *  - it loads, its id matches its folder, and the spec knows it (dev benches '_x' excepted)
 *  - every spec version mounts headless without throwing
 *  - the adapter says who does each of the ten steps, and its code round-trips
 *  - auto-carry really moves the message (unless it is a side station)
 *  - missions exist (unless side station), point at real stations and versions
 *  - the Then panel has sources, and versions only glow names, for real versions
 *
 * Each station is loaded on its own, so one station that doesn't compile (an
 * agent mid-way through) fails only its own checks, never everyone else's.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { STEPS } from '../contracts/thread';
import type { StationDef, StationModel } from '../contracts/station';
import { days } from '../core/time';
import { mountHeadless } from '../testing/harness';
import { ThreadStore } from '../thread/store';
import { STATIONS, station as metaOf } from './catalog';

const loaders = import.meta.glob<{ default: StationDef<StationModel> }>('./*/index.ts');
const folders = Object.keys(loaders).map((p) => /^\.\/([^/]+)\//.exec(p)![1]);
const DOERS = new Set(['machine', 'person', 'none']);

describe('station conformance', () => {
  it('finds the built stations', () => {
    expect(folders.length).toBeGreaterThan(0);
    const real = folders.filter((f) => !f.startsWith('_'));
    console.info(`built: ${real.length} of ${STATIONS.length} stations${real.length ? ' (' + real.join(', ') + ')' : ''}`);
  });

  for (const folder of folders) {
    const dev = folder.startsWith('_');
    const meta = metaOf(folder);
    const versions: (string | null)[] = meta && meta.versions.length ? meta.versions.map((v) => v.id) : [null];

    describe(folder, () => {
      let def: StationDef<StationModel> | null = null;
      let loadError: unknown = null;
      beforeAll(async () => {
        try {
          def = (await loaders[`./${folder}/index.ts`]()).default;
        } catch (err) {
          loadError = err;
        }
      }, 120_000);

      it('loads', () => {
        if (loadError) throw loadError;
        expect(def, 'index.ts has no default export').toBeTruthy();
      });

      it('is the station its folder says, and the spec knows it', (t) => {
        if (!def) return t.skip();
        expect(def.id).toBe(folder);
        if (!dev) expect(meta, `no spec entry for ${folder}`).toBeDefined();
      });

      it('names its sources and simplifications', (t) => {
        if (!def) return t.skip();
        expect(Array.isArray(def.then.simplifications)).toBe(true);
        if (!dev) expect(def.then.sources.length, 'then.sources is empty').toBeGreaterThan(0);
      });

      it('only glows real versions', (t) => {
        if (!def) return t.skip();
        const known = new Set(meta?.versions.map((v) => v.id) ?? []);
        for (const v of Object.keys(def.versions ?? {})) expect(known.has(v), `versions.${v} is not in the spec`).toBe(true);
      });

      for (const v of versions) {
        it(`mounts headless${v ? ' at ' + v : ''} with an honest adapter`, (t) => {
          if (!def) return t.skip();
          const b = mountHeadless(def, { version: v, message: 'Meet me at noon.' });
          const a = b.model.adapter;
          expect(a, 'model.adapter').toBeDefined();
          for (const s of STEPS) expect(DOERS.has(a.does[s]), `does.${s} = ${a.does[s]}`).toBe(true);
          expect(typeof a.code).toBe('string');
          expect(a.code.length).toBeGreaterThan(0);
          const once = a.decode(a.encode('Meet me at noon.'));
          expect(a.decode(a.encode(once)), 'decode(encode(x)) should be stable').toBe(once);
          expect(typeof b.model.state()).toBe('object');
          b.dispose();
        });
      }

      it('auto-carry moves the message with the real machine', (t) => {
        if (!def || def.sideStation) return t.skip();
        const thread = new ThreadStore(null);
        const b = mountHeadless(def, { version: versions[versions.length - 1], thread, message: 'SOS' });
        const msg = b.message;
        expect(b.model.adapter.carry, 'adapter.carry is required for stations that carry the message').toBeTypeOf('function');
        b.model.adapter.carry!({ maxChars: 3 });
        b.sim.runUntilTrue(() => msg.sent > 0 || msg.received.length > 0, { maxTime: days(60), maxEvents: 2_000_000 });
        expect(msg.sent + msg.received.length, 'nothing moved').toBeGreaterThan(0);
        expect(msg.trail.some((e) => e.station === folder), 'no trail entry from this station').toBe(true);
        b.dispose();
      });

      it('has a mission that points somewhere real', (t) => {
        if (!def || def.sideStation || dev) return t.skip();
        expect(def.missions?.length ?? 0, 'no mission').toBeGreaterThan(0);
        for (const m of def.missions ?? []) {
          expect(metaOf(m.next), `mission ${m.id}: next '${m.next}' is not a station`).toBeDefined();
          if (m.version) expect(versions, `mission ${m.id}: version ${m.version}`).toContain(m.version);
          expect(m.goals.length).toBeGreaterThan(0);
        }
      });
    });
  }
});

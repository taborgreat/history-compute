/** Temporary: the shared conformance checks, for A3 only (the shared suite cannot load while other stations are mid-build). */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { days } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { station as metaOf } from '../catalog';
import def from './index';

const folder = 'a3';
describe(`conformance (local) ${folder}`, () => {
  const meta = metaOf(folder);
  const versions: (string | null)[] = meta && meta.versions.length ? meta.versions.map((v) => v.id) : [null];
  it('is the station its folder says, and the spec knows it', () => {
    expect(def.id).toBe(folder);
    expect(meta).toBeDefined();
  });
  it('names its sources and simplifications', () => {
    expect(def.then.sources.length).toBeGreaterThan(0);
  });
  for (const v of versions)
    it(`mounts headless${v ? ' at ' + v : ''} with an honest adapter`, () => {
      const b = mountHeadless(def, { version: v, message: 'Meet me at noon.' });
      const a = b.model.adapter;
      for (const s of STEPS) expect(['machine', 'person', 'none']).toContain(a.does[s]);
      const once = a.decode(a.encode('Meet me at noon.'));
      expect(a.decode(a.encode(once))).toBe(once);
      expect(typeof b.model.state()).toBe('object');
      b.dispose();
    });
  it('auto-carry moves the message with the real machine', () => {
    const thread = new ThreadStore(null);
    const b = mountHeadless(def, { version: versions[versions.length - 1], thread, message: 'SOS' });
    const msg = b.message;
    b.model.adapter.carry!({ maxChars: 3 });
    b.sim.runUntilTrue(() => msg.sent > 0 || msg.received.length > 0, { maxTime: days(60), maxEvents: 2_000_000 });
    expect(msg.sent + msg.received.length).toBeGreaterThan(0);
    expect(msg.trail.some((t) => t.station === folder)).toBe(true);
  });
  it('has a mission that points somewhere real', () => {
    for (const m of def.missions ?? []) {
      expect(metaOf(m.next)).toBeDefined();
      if (m.version) expect(versions).toContain(m.version);
      expect(m.goals.length).toBeGreaterThan(0);
    }
    expect(def.missions?.length ?? 0).toBeGreaterThan(0);
  });
});

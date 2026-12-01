/**
 * Part 6: "One message can be started at M2 and carried, station by station,
 * all the way to H9, keeping its place at every switch, with its whole trail
 * visible." Owned by the lead.
 *
 * Runs over every BUILT station that carries the message, in Reading order,
 * sharing ONE thread: each station sends a few more characters of the same
 * message from where the last one stopped. It grows as stations are built.
 * A station that doesn't load (an agent mid-way through) is left out of the
 * chain and named, rather than breaking it for everyone.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { StationDef, StationModel } from '../contracts/station';
import { days } from '../core/time';
import { mountHeadless } from '../testing/harness';
import { chars, ThreadStore } from '../thread/store';
import { learnOrder, station as metaOf } from './catalog';

const loaders = import.meta.glob<{ default: StationDef<StationModel> }>('./*/index.ts');
const built = learnOrder.filter((id) => loaders[`./${id}/index.ts`]);

const TEXT = 'WHAT HATH GOD WROUGHT';
const PER_STATION = 3;

describe('one message through every built station (Part 6)', () => {
  const defs = new Map<string, StationDef<StationModel>>();
  const broken: string[] = [];
  beforeAll(async () => {
    for (const id of built) {
      try {
        defs.set(id, (await loaders[`./${id}/index.ts`]()).default);
      } catch {
        broken.push(id);
      }
    }
  }, 300_000); // loads every station: grows with the build, and runs beside other agents

  it('carries one message across every built station, keeping its place at each switch', () => {
    const chain = built.filter((id) => defs.has(id) && !defs.get(id)!.sideStation);
    if (broken.length) console.warn(`left out of the chain (they don't load yet): ${broken.join(', ')}`);
    if (!chain.length) return;
    console.info(`chain: ${chain.join(' → ')}`);
    const thread = new ThreadStore(null);
    const msg = thread.write(TEXT);
    const total = chars(TEXT).length;
    for (let i = 0; i < chain.length; i++) {
      const id = chain[i];
      const def = defs.get(id)!;
      const versions = metaOf(id)?.versions ?? [];
      const last = i === chain.length - 1;
      // the last station finishes the message; the others send a few characters each
      const want = last ? total - msg.sent : Math.min(PER_STATION, total - msg.sent);
      if (want <= 0) break;
      const b = mountHeadless(def, { thread, version: versions.length ? versions[versions.length - 1].id : null });
      expect(b.courier.peek(), `${id} picks up where the last station stopped`).toBe(chars(TEXT)[msg.sent]);
      const before = msg.sent;
      b.model.adapter.carry!({ maxChars: want });
      b.sim.runUntilTrue(() => msg.sent >= before + want, { maxTime: days(60), maxEvents: 5_000_000 });
      b.sim.runFor(days(1), 1_000_000); // let the far end finish decoding and delivering
      expect(msg.sent, `${id} sent its share`).toBe(before + want);
      expect(msg.trail.some((t) => t.station === id), `${id} left a trail entry`).toBe(true);
      b.dispose();
    }
    expect(msg.sent).toBe(total);
    expect(msg.received.replace(/\s+/g, ' ').trim().length).toBeGreaterThan(0);
  }, 300_000); // every built station runs its real machine: this grows with the build
});

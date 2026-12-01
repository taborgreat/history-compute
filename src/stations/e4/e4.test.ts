/**
 * E4's Done-when list, headless:
 *  - finding record 900 on tape shows the full wind, and on disk a single seek
 *  - an update on tape needs a whole new tape written; on disk, one record is
 *    rewritten in place
 * plus: the same archive on both; the bits really are on the magnetic surfaces;
 * the message typed in, written to the archive and read back (both versions);
 * the adapter; auto-carry mid-message; the mission and its wall.
 */
import { describe, expect, it } from 'vitest';
import { minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { blockItems, dateAddress, ITEMS_PER_BLOCK, parseRecord, recordText, RECORDS } from './archive';
import station from './index';
import type { E4Model, Job } from './model';

function bench(version: string, message = 'MEET ME AT NOON') {
  const b = mountHeadless(station, { version, message });
  return { b, m: b.model as E4Model };
}

describe('E4 · the same archive on the tape and the disk', () => {
  it('1,000 records, six to a block on tape, each at its date’s address on the disk; the bits are magnetized cells', () => {
    const { m } = bench('v1');
    expect(m.records.length).toBe(RECORDS);
    expect(m.tape.reel!.blocks.length).toBe(Math.ceil(RECORDS / ITEMS_PER_BLOCK));
    for (const n of [0, 437, 900, 999]) {
      const fromTape = blockItems(m.tape.reel!.blocks[Math.floor(n / ITEMS_PER_BLOCK)].text())[n % ITEMS_PER_BLOCK];
      const fromDisk = m.disk.peek(m.addressOf(n));
      expect(fromTape).toBe(recordText(m.records[n]));
      expect(fromDisk).toBe(recordText(m.records[n]));
    }
    // the disk's record really is spots on a track: seven places a character
    expect(m.disk.cells(m.addressOf(5))!.length).toBe(700);
    expect(dateAddress({ year: 1953, month: 3, day: 14 }, m.firstYear)).toBe(20314);
  });
});

describe('E4 · finding record 900: on tape the full wind, on disk a single seek', () => {
  it('the tape reads block after block from the start, every one, a tenth of a second each; the disk moves its arm once', () => {
    const { b, m } = bench('v1');
    let tape: Job | null = null;
    let disk: Job | null = null;
    m.find('tape', 900, (j) => (tape = j));
    m.find('disk', 900, (j) => (disk = j));
    b.sim.runUntilTrue(() => tape !== null && disk !== null, { maxTime: minutes(2) });
    const t = tape as unknown as Job;
    const d = disk as unknown as Job;
    // the full wind: blocks 0 to 150 read, in order
    expect(t.blocksRead).toBe(Math.floor(900 / ITEMS_PER_BLOCK) + 1);
    expect(t.found).toBe(recordText(m.records[900]));
    const tapeTime = t.doneAt! - t.startedAt;
    expect(tapeTime).toBeGreaterThan(sec(15));
    expect(tapeTime).toBeLessThan(sec(18));
    const rows = b.paper.rows.filter((r) => r.cells.drive === 'Uniservo 1' && r.cells.op === 'read');
    expect(rows.map((r) => r.cells.where)).toEqual(Array.from({ length: 151 }, (_, i) => `block ${i}`));
    // the disk: one seek, at most one turn's wait, one record read
    expect(d.seeks).toBe(1);
    expect(d.found).toBe(recordText(m.records[900]));
    const diskTime = d.doneAt! - d.startedAt;
    expect(diskTime).toBeLessThan(sec(1));
    expect(b.paper.rows.filter((r) => r.cells.drive === 'the 350').length).toBe(1);
    expect(tapeTime / diskTime).toBeGreaterThan(15);
  });
});

describe('E4 · an update: on tape a whole new tape; on disk one record in place', () => {
  it('the tape is copied block by block onto the blank reel, the record changed on the way; the old tape is untouched', () => {
    const { b, m } = bench('v1');
    const total = m.tape.reel!.blocks.length;
    let done: Job | null = null;
    m.update('tape', 500, 'THE SPOOLS NOW SHIP ON 9 MAY', (j) => (done = j));
    b.sim.runUntilTrue(() => done !== null, { maxTime: minutes(3) });
    const j = done as unknown as Job;
    expect(j.blocksRead).toBe(total);
    expect(j.blocksWritten).toBe(total);
    expect(m.tape2.reel!.blocks.length).toBe(total);
    expect(m.tape2.blocksWritten).toBe(total);
    const newItems = blockItems(m.tape2.reel!.blocks[Math.floor(500 / ITEMS_PER_BLOCK)].text());
    expect(parseRecord(newItems[500 % ITEMS_PER_BLOCK]).text).toBe('THE SPOOLS NOW SHIP ON 9 MAY');
    // every other record copied as it was
    for (const n of [0, 499, 501, 999]) expect(blockItems(m.tape2.reel!.blocks[Math.floor(n / 6)].text())[n % 6]).toBe(recordText(m.records[n]));
    // the old tape keeps the old record
    expect(parseRecord(blockItems(m.tape.reel!.blocks[Math.floor(500 / 6)].text())[500 % 6]).text).toBe(m.records[500].text);
    expect(j.doneAt! - j.startedAt).toBeGreaterThan(sec(15));
  });

  it('the disk reads the record, lets the disk turn once, and writes it back where it lies; nothing else changes', () => {
    const { b, m } = bench('v2');
    const before = new Map([499, 500, 501].map((n) => [n, m.disk.peek(m.addressOf(n))]));
    const version = m.disk.version;
    let done: Job | null = null;
    m.update('disk', 500, 'THE SPOOLS NOW SHIP ON 9 MAY', (j) => (done = j));
    b.sim.runUntilTrue(() => done !== null, { maxTime: minutes(1) });
    const j = done as unknown as Job;
    expect(j.seeks).toBe(1);
    expect(parseRecord(m.disk.peek(m.addressOf(500))).text).toBe('THE SPOOLS NOW SHIP ON 9 MAY');
    expect(m.disk.peek(m.addressOf(499))).toBe(before.get(499));
    expect(m.disk.peek(m.addressOf(501))).toBe(before.get(501));
    expect(m.disk.version).toBe(version + 1);
    expect(j.doneAt! - j.startedAt).toBeLessThan(sec(1.1));
  });
});

describe('E4 · the message: typed in, written to the archive, read back', () => {
  for (const v of ['v1', 'v2']) {
    it(`${v}: auto-carry keys it in, writes it, finds it again and delivers it (capitals)`, () => {
      const { b, m } = bench(v, 'Meet me at noon');
      m.adapter.carry!();
      b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: minutes(5) });
      expect(b.message.received).toBe('MEET ME AT NOON');
      const steps = b.message.trail.filter((x) => x.station === 'e4').map((x) => x.step);
      for (const s of ['encode', 'send', 'hold', 'deliver', 'decode', 'understand'] as const) expect(steps, s).toContain(s);
      const enc = b.message.trail.find((x) => x.station === 'e4' && x.step === 'encode')!;
      expect(enc.by).toBe('person');
    });
  }

  it('the adapter round-trips through the codes, and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const first = mountHeadless(station, { thread, version: 'v2' });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.received.length > 0, { maxTime: minutes(2) });
    expect(first.message.sent).toBe(5);
    const second = mountHeadless(station, { thread, version: 'v1' });
    expect(second.courier.peek()).toBe('h');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21 && second.message.received.length > 5, { maxTime: minutes(5) });
    expect(thread.current!.received.replace(/\s+/g, ' ')).toBe('WHAT HATH GOD WROUGHT');
  });
});

describe('E4 · the mission', () => {
  it('finding last March’s message on tape and on disk completes it; the wall has the numbers', () => {
    const b = mountHeadless(station, { mission: 'last-march', version: 'v2' });
    const run = b.mission('last-march');
    const m = b.model as E4Model;
    const n = m.recordOf({ year: m.today.year, month: 3, day: 14 });
    expect(m.wanted).toBe(n);
    m.findBoth(n);
    b.sim.runUntilTrue(() => m.jobs.every((j) => j.doneAt !== null), { maxTime: minutes(2) });
    run.check();
    expect(run.state.goals).toEqual([true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/record \d+ of 1000/);
    expect(wall).toMatch(/reading \d+ blocks one after another/);
    expect(wall).toMatch(/one seek of the arm to disk 20, track 31/);
    expect(wall).toMatch(/times faster/);
  });
});

/**
 * A6's Done-when list, headless:
 *  - every printable character and control shows its 7 bits
 *  - CR and LF move the carriage and the paper separately
 *  - a flipped bit is caught by parity
 * plus: 1963 has no small letters (they go as capitals) and no backspace;
 * 1967 has both; the adapter round-trips through the real code; auto-carry
 * picks up mid-message; both missions complete; and the checks of
 * src/stations/conformance.test.ts, for this station.
 */
import { describe, expect, it } from 'vitest';
import { asciiBits, asciiCell, asciiEntry, asciiTable, type AsciiVersion } from '../../codes';
import { STEPS } from '../../contracts/thread';
import { charTime } from '../../core/serial';
import { days, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { station as metaOf } from '../catalog';
import { formatFor } from './common';
import station from './index';
import { arrives, MESSAGE } from './missions';
import type { AsciiModel } from './model';

function mount(version: 'v1' | 'v2', message = '', params: Record<string, unknown> = {}, thread?: ThreadStore) {
  const b = mountHeadless(station, { version, message, params, thread });
  return { ...b, m: b.model as AsciiModel };
}

/** Let the line and the printer finish what they have. */
function settle(b: ReturnType<typeof mount>) {
  b.sim.runUntilTrue(() => b.m.tx.idle && !b.m.rx.busy && !b.m.carriage.moving, { maxTime: b.sim.now + sec(60) });
  b.sim.runFor(ms(400));
}

describe('A6 · every printable character and control shows its 7 bits', () => {
  for (const [v, year] of [
    ['v1', 1963],
    ['v2', 1967],
  ] as const) {
    it(`${year}: each of the 128 codes, sent from the chart, shows its seven bits and arrives as itself`, () => {
      const b = mount(v);
      for (const e of asciiTable(year as AsciiVersion)) {
        b.m.sendCode(e.code);
        settle(b);
        // your terminal's code bars: b7 first, as the standard writes them
        const shown = b.m.bitsShown()!;
        expect(shown, `${e.abbr || e.code}`).toEqual([...asciiBits(e.code)].reverse());
        expect(shown.length).toBe(7);
        // the chart: column = b7 b6 b5, row = b4 b3 b2 b1
        const cell = asciiCell(e.code);
        expect(cell.column).toBe(parseInt(shown.slice(0, 3).join(''), 2));
        expect(cell.row).toBe(parseInt(shown.slice(3).join(''), 2));
        // and the far end got the same seven bits, checked
        expect(b.m.lastReceived!.code).toBe(e.code);
        expect(b.m.lastReceived!.parityOk).toBe(true);
      }
      // one Paper row per character, its bits written b7 first
      expect(b.paper.rows.length).toBe(128);
      expect(b.paper.rows.find((r) => r.cells.code === '0x52')!.cells.bits).toBe('101 0010'); // the standard's own example: R
    });
  }

  it('typed characters too: every printable character of 1967 prints as itself', () => {
    const b = mount('v2');
    const printable = asciiTable(1967).filter((e) => e.kind === 'graphic').map((e) => e.char!);
    const lines = [printable.slice(0, 48).join(''), printable.slice(48).join('')];
    for (const ch of lines[0]) b.m.type(ch);
    settle(b);
    b.m.type('\n');
    settle(b);
    for (const ch of lines[1]) b.m.type(ch);
    settle(b);
    expect(b.m.carriage.lines()).toEqual(lines);
  });
});

describe('A6 · CR and LF move the carriage and the paper separately', () => {
  it('CR draws the carriage back without turning the paper; LF turns the paper without moving the carriage', () => {
    const b = mount('v2');
    for (const ch of 'HELLO') b.m.type(ch);
    settle(b);
    expect(b.m.carriage.column).toBe(5);
    expect(b.m.carriage.line).toBe(0);
    const feed0 = b.m.carriage.feed.at();

    b.m.sendCode(0x0d); // CR
    settle(b);
    expect(b.m.carriage.column).toBe(0);
    expect(b.m.carriage.position()).toBeCloseTo(0, 6);
    expect(b.m.carriage.line).toBe(0);
    expect(b.m.carriage.feed.at()).toBe(feed0);

    b.m.sendCode(0x0a); // LF
    settle(b);
    expect(b.m.carriage.line).toBe(1);
    expect(b.m.carriage.feed.at()).toBeCloseTo(1, 6);
    expect(b.m.carriage.column).toBe(0);
    expect(b.m.carriage.position()).toBeCloseTo(0, 6);
  });

  it('LF alone: the paper goes up but the carriage stays, so the next line starts where the last one ended', () => {
    const b = mount('v2');
    for (const ch of 'ABC') b.m.type(ch);
    b.m.sendCode(0x0a);
    for (const ch of 'DEF') b.m.type(ch);
    settle(b);
    expect(b.m.carriage.lines()).toEqual(['ABC', '   DEF']);
  });

  it('CR alone: the carriage goes back and the new letters strike over the old ones', () => {
    const b = mount('v2');
    for (const ch of 'ABC') b.m.type(ch);
    b.m.sendCode(0x0d);
    settle(b); // the return takes longer than one character time: wait for it, as a teleprinter needs fill
    for (const ch of 'XY') b.m.type(ch);
    settle(b);
    expect(b.m.carriage.lines()).toEqual(['XYC']);
    expect(b.m.carriage.line).toBe(0);
  });

  it('BS moves the carriage back a space in 1967; in 1963 position 0/8 (format effector 0) moves nothing', () => {
    const v2 = mount('v2');
    for (const ch of 'e') v2.m.type(ch);
    v2.m.sendCode(0x08);
    v2.m.type("'");
    settle(v2);
    expect(v2.m.carriage.strikesOn().map((s) => [s.ch, s.column])).toEqual([
      ['e', 0],
      ["'", 0],
    ]);
    const v1 = mount('v1');
    v1.m.type('E');
    v1.m.sendCode(0x08);
    settle(v1);
    expect(v1.m.carriage.column).toBe(1);
    expect(v1.m.lastReceived!.action).toMatch(/format effector 0/);
  });

  it('BEL rings the bell', () => {
    const b = mount('v1');
    b.m.sendCode(0x07);
    settle(b);
    expect(b.m.bells).toBe(1);
    expect(asciiEntry(0x07, 1963).abbr).toBe('BELL');
  });
});

describe('A6 · a flipped bit is caught by parity', () => {
  for (const parity of ['even', 'odd'] as const) {
    it(`${parity} parity: any one of the eight bits turned over on the line is caught, and not printed`, () => {
      const b = mount('v2', '', { parity });
      for (let bit = 0; bit < 8; bit++) {
        const before = b.m.caught;
        b.m.flipNext(bit);
        b.m.type('C');
        settle(b);
        expect(b.m.caught, `bit ${bit}`).toBe(before + 1);
        expect(b.m.lastReceived!.parityOk).toBe(false);
      }
      expect(b.m.carriage.strikes.length).toBe(0);
      // and a clean one goes through
      b.m.type('C');
      settle(b);
      expect(b.m.carriage.lines()[0]).toBe('C');
    });
  }

  it('with no parity bit the same noise goes unseen: C (100 0011) prints as B (100 0010)', () => {
    const b = mount('v2', '', { parity: 'none' });
    b.m.flipNext(0);
    b.m.type('C');
    settle(b);
    expect(b.m.caught).toBe(0);
    expect(b.m.missed).toBe(1);
    expect(b.m.carriage.lines()[0]).toBe('B');
  });

  it('the Wire lens shows the turned-over unit, and the paper sheet the failed check', () => {
    const b = mount('v2');
    b.m.flipNext(2);
    b.m.type('A');
    settle(b);
    const line = b.wire.tracks.find((t) => t.def.id === 'line')!;
    expect(line.marks.some((mk) => mk.text === '⚡')).toBe(true);
    expect(b.paper.rows[b.paper.rows.length - 1].cells.check).toBe('ERROR');
  });
});

describe('A6 · the two versions', () => {
  it('1963: small letters go as capitals; 1967: they go as themselves, one bit (b6) away', () => {
    const v1 = mount('v1');
    expect(v1.m.type('a')).toEqual([0x41]);
    const v2 = mount('v2');
    expect(v2.m.type('a')).toEqual([0x61]);
    expect(0x61 ^ 0x41).toBe(0x20); // b6
    settle(v1);
    settle(v2);
    expect(v1.m.carriage.lines()[0]).toBe('A');
    expect(v2.m.carriage.lines()[0]).toBe('a');
  });

  it('1963: a code in the unassigned columns prints nothing; the digits carry their value in b4…b1', () => {
    const b = mount('v1');
    b.m.sendCode(0x61);
    settle(b);
    expect(b.m.lastReceived!.action).toMatch(/unassigned/);
    expect(b.m.carriage.strikes.length).toBe(0);
    for (let d = 0; d <= 9; d++) expect(b.m.type(String(d))[0] & 0x0f).toBe(d);
  });
});

describe('A6 · the shared message', () => {
  it('the adapter is honest and round-trips text through the code of its year', () => {
    for (const [v, year] of [
      ['v1', 1963],
      ['v2', 1967],
    ] as const) {
      const b = mount(v);
      const a = b.m.adapter;
      for (const s of STEPS) expect(['machine', 'person', 'none']).toContain(a.does[s]);
      expect(a.code).toBe(`ASCII (${year})`);
      const once = a.decode(a.encode(MESSAGE));
      expect(once).toBe(arrives(MESSAGE, year));
      expect(a.decode(a.encode(once))).toBe(once);
    }
    expect(arrives(MESSAGE, 1963)).toBe("MEET ME AT THE CAFE AT 5:30, TRACK 4. DON'T BE LATE!");
    expect(arrives(MESSAGE, 1967)).toBe("Meet me at the cafe at 5:30, Track 4. Don't be late!");
  });

  it('auto-carry types the message at the line’s pace and the far end receives it', () => {
    const b = mount('v2', MESSAGE);
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: sec(30) });
    settle(b);
    expect(b.message.received).toBe(arrives(MESSAGE, 1967));
    // eleven units a character at 110 baud: a character takes 100 ms on the line, and the typist cannot beat it
    const t = b.m.log[b.m.log.length - 1].t - b.m.log[0].t;
    const each = t / (b.m.log.length - 1);
    expect(each).toBeGreaterThanOrEqual(100_000 - 1);
    expect(each).toBeLessThan(125_000);
    expect(charTime(formatFor(b.m.config))).toBeCloseTo(100_000, 0);
  });

  it('auto-carry picks up mid-message on the same thread', () => {
    const thread = new ThreadStore(null);
    const first = mount('v1', 'Hello there', {}, thread);
    first.m.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { maxTime: sec(10) });
    settle(first);
    expect(first.message.received).toBe('HELLO');
    first.dispose();
    const second = { ...mountHeadless(station, { version: 'v2', thread }) } as ReturnType<typeof mount>;
    second.m = second.model as AsciiModel;
    expect(second.courier.peek()).toBe(' ');
    second.m.adapter.carry!();
    second.sim.runUntilTrue(() => second.courier.allSent, { maxTime: sec(10) });
    settle(second);
    expect(second.message.received).toBe('HELLO there');
  });

  it('a newline goes as RETURN and LINE FEED', () => {
    const b = mount('v2', 'ab\ncd');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: sec(10) });
    settle(b);
    expect(b.m.carriage.lines()).toEqual(['ab', 'cd']);
    expect(b.message.received).toBe('ab\ncd');
  });
});

describe('A6 · the missions', () => {
  it('1963: the message goes, every character prints, and the small letters arrive as capitals', () => {
    const b = mountHeadless(station, { version: 'v1', thread: new ThreadStore(null) });
    const run = b.mission('capitals-1963');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: sec(60) });
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.wallText('')).toMatch(/no place for them/);
  });

  it('1967: the small letters arrive, and a flipped bit is caught', () => {
    const b = mountHeadless(station, { version: 'v2', thread: new ThreadStore(null) });
    const run = b.mission('lowercase-1967');
    const m = b.model as AsciiModel;
    m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: sec(30) });
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals.slice(0, 2)).toEqual([true, true]);
    m.flipNext(4);
    m.type('!');
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/é arrived without its accent/);
  });
});

describe('A6 · conformance (mirrors src/stations/conformance.test.ts)', () => {
  it('is the station its folder says, with sources, versions that exist, missions that point somewhere real', () => {
    expect(station.id).toBe('a6');
    const meta = metaOf('a6')!;
    expect(meta).toBeDefined();
    expect(meta.versions.map((v) => v.id)).toEqual(['v1', 'v2']);
    for (const v of Object.keys(station.versions ?? {})) expect(['v1', 'v2']).toContain(v);
    expect(station.then.sources.length).toBeGreaterThan(0);
    for (const mi of station.missions ?? []) {
      expect(metaOf(mi.next)).toBeDefined();
      if (mi.version) expect(['v1', 'v2']).toContain(mi.version);
    }
  });

  it('auto-carry moves the message with the real machine and leaves a trail', () => {
    const thread = new ThreadStore(null);
    const b = mountHeadless(station, { version: 'v2', thread, message: 'SOS' });
    const msg = b.message;
    b.model.adapter.carry!({ maxChars: 3 });
    b.sim.runUntilTrue(() => msg.sent > 0 || msg.received.length > 0, { maxTime: days(60), maxEvents: 2_000_000 });
    expect(msg.sent + msg.received.length).toBeGreaterThan(0);
    expect(msg.trail.some((t) => t.station === 'a6')).toBe(true);
    b.dispose();
  });
});

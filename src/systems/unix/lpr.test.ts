/**
 * The line printer spooler on 4.3BSD, and the lab's driver: lpr spools,
 * lpd prints a banner and the file, lpq shows the queue; without spl the
 * printer's interrupt can land between lpwrite's read and write of the
 * count and its decrements are lost; with spl4 it is held until splx.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { DEC_LP26_96, LinePrinter } from '../../parts/line-printer';
import { TerminalLine } from '../terminal';
import { GlassTerminal, GlassTypist, glassFormat } from '../terminal/glass';
import { UnixSystem } from './index';
import { lprPackage, lpSource, type LpStep } from './lpr';

/** A listing about 4 KB long: 64 numbered lines of C-ish text. */
const LISTING = Array.from({ length: 64 }, (_, i) => `/* ${String(i + 1).padStart(2, '0')} */\tcount = count + table[${i}];   /* the running total */`).join('\n') + '\n';

function lab(spl: boolean) {
  const sim = new Sim({ seed: 6 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 13;
  const printer = new LinePrinter(sim, DEC_LP26_96);
  const lp = lprPackage(printer, { spl });
  const unix = new UnixSystem(sim, {
    hostname: 'labvax',
    edition: '4.3bsd',
    users: [{ name: 'ann', uid: 20, files: { 'main.c': LISTING, '.profile': 'PATH=:/usr/ucb:/bin:/usr/bin\n' } }],
    lines: 1,
    packages: [lp.pkg],
  });
  const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty00') });
  unix.attach(0, vt.port);
  const typist = new GlassTypist(sim, vt, { cps: 20 });
  let out = '';
  vt.port.sentByte.on(({ byte }) => (out += String.fromCharCode(byte)));
  const steps: LpStep[] = [];
  lp.driver.trace.on((s) => steps.push(s));
  const line = (text: string) => {
    const t = unix.tty(0);
    sim.runUntilTrue(() => t.wantsLine && !typist.busy, { maxTime: sim.now + minutes(5) });
    typist.type(text + '\r');
    sim.runUntilTrue(() => !typist.busy, { maxTime: sim.now + minutes(1) });
    sim.runUntilTrue(() => t.wantsLine, { maxTime: sim.now + minutes(5) });
  };
  return { sim, unix, printer, driver: lp.driver, steps, line, transcript: () => out.replace(/\r/g, '') };
}

const printed = (p: LinePrinter) => p.pages.flat().join('\n');

describe('lpr, lpd and lpq', () => {
  it('lpr spools the file and starts lpd; lpq shows it active; lpd prints a banner and the file, then the spool is empty', () => {
    const m = lab(true);
    m.line('ann');
    m.line('lpr main.c');
    m.line('lpq');
    const t = m.transcript();
    expect(t).toMatch(/lp is ready and printing\nRank   Owner      Job  Files {34}Total Size\nactive ann        0    main\.c {33}\d+ bytes\n/);
    m.sim.runUntilTrue(() => !m.driver.open && m.printer.count > 60, { maxTime: m.sim.now + minutes(3) });
    m.sim.runFor(sec(5));
    const paper = printed(m.printer);
    expect(paper).toMatch(/^ann {2}Job: main\.c {2}Date: Tue Oct 14 13:\d\d:\d\d 1986/);
    // the listing as typed, its tabs set to spaces
    expect(paper).toContain('/* 01 */        count = count + table[0];   /* the running total */');
    expect(paper).toContain('/* 64 */        count = count + table[63];   /* the running total */');
    expect(m.unix.fs.list('/usr/spool/lpd')?.filter((n) => n.startsWith('cf') || n.startsWith('df'))).toEqual([]);
    m.line('lpq');
    expect(m.transcript().trimEnd().endsWith('no entries\n$'.trimEnd())).toBe(true);
  });
});

describe('the lab\'s printer driver: the race', () => {
  it('without spl, an interrupt lands between cnt = lp_count and lp_count = cnt, and its decrements are lost', () => {
    const m = lab(false);
    m.line('ann');
    m.line('lpr main.c');
    m.sim.runUntilTrue(() => !m.driver.open && m.printer.count > 60, { maxTime: m.sim.now + minutes(3) });
    expect(m.driver.stats.lostUpdates).toBeGreaterThan(0);
    // the sheet alone shows it: a read, an interrupt that sends characters, a write that disagrees with the ring
    const s = m.steps;
    let found = false;
    for (let i = 0; i < s.length && !found; i++) {
      if (s[i].line !== 'cnt = lp_count;') continue;
      const j = s.findIndex((x, k) => k > i && x.line === 'lp_count = cnt;');
      const between = s.slice(i + 1, j).filter((x) => x.who === 'interrupt' && (x.sent ?? 0) > 0);
      if (between.length && s[j].count !== s[j].ring) {
        found = true;
        const sent = between.reduce((a, x) => a + (x.sent ?? 0), 0);
        // the store puts back the register: the characters the interrupt took are counted again
        expect(s[j].count - s[j].ring).toBe(sent + (s[i].count - s[i].ring));
        expect(s[i].ipl).toBe(0);
        expect(between[0].ipl).toBe(0x14);
      }
    }
    expect(found).toBe(true);
  });

  it('with spl4 round the count, the interrupt is held until splx; nothing is lost and the listing prints exactly', () => {
    const m = lab(true);
    m.line('ann');
    m.line('lpr main.c');
    m.sim.runUntilTrue(() => !m.driver.open && m.printer.count > 60, { maxTime: m.sim.now + minutes(3) });
    m.sim.runFor(sec(5));
    expect(m.driver.stats.lostUpdates).toBe(0);
    expect(m.driver.stats.held).toBeGreaterThan(0);
    expect(m.driver.stats.ghosts).toBe(0);
    for (const x of m.steps) if (x.line === 'lp_count = cnt;') expect(x.count).toBe(x.ring);
    const held = m.steps.findIndex((x) => x.held);
    expect(m.steps[held].ipl).toBe(0x14);
    expect(m.steps.slice(held).find((x) => x.line === 'splx(s);')).toBeDefined();
    const lines = printed(m.printer).split('\n').filter((l) => l.startsWith('/*'));
    expect(lines.length).toBe(64);
  });

  it('the Code lens source has the spl only in the fixed driver', () => {
    expect(lpSource(false)).not.toContain('s = spl4();\t\t\t/* hold');
    expect(lpSource(true)).toContain('s = spl4();');
    expect(lpSource(true)).toContain('splx(s);');
  });
});

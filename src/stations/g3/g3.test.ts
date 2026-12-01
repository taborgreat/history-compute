/**
 * G3's Done-when list, headless:
 *  - four users each run their own program and see only their own output
 *  - adding a heavy user visibly slows everyone else
 * plus: the commands and their messages in both versions, the scheduler's
 * Paper rows and the four lines on the Wire lens, the message carried by MAIL
 * to a colleague who logs in later, auto-carry from mid-message, the mission.
 */
import { describe, expect, it } from 'vitest';
import { minutes, sec, type Time } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { toBcd } from '../../codes/ibm-bcd';
import station from './index';
import { MAIL_MESSAGE } from './missions';
import type { G3Model, Seat } from './model';
import { line, type Step } from '../../systems/timeshare';
import { LEIBNZ, PRIMES, ROOTS, SORT, type UserProgram } from './programs';

const mount = (version: 'v1' | 'v2', message = 'HELLO', params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { version, message, params });
  // keep the harness's getters (b.message follows the thread's current message)
  return Object.assign(b, { m: b.model as G3Model });
};

const loginSteps = (m: G3Model, seat: Seat): Step[] =>
  m.version === 'v2' ? [line(`LOGIN ${seat.account.probn} ${seat.account.name}`), line(seat.account.password)] : [line(`LOGIN ${seat.account.probn} ${seat.account.progn}`)];
const runSteps = (m: G3Model, seat: Seat): Step[] => (m.version === 'v2' ? [line(`LOADGO ${seat.program.name}`)] : [line(`LOAD ${seat.program.name}`), line('START')]);

/** The output lines a program prints. */
function outputOf(p: UserProgram, m: G3Model): string[] {
  const out = { lines: [] as string[] };
  const gen = p.run(m.machine, out);
  for (let r = gen.next(); !r.done; r = gen.next()) {
    /* run it through */
  }
  return out.lines;
}

describe('G3 · four users each run their own program and see only their own output', () => {
  for (const version of ['v2', 'v1'] as const) {
    it(`${version}: every terminal prints its own program's results and nobody else's`, () => {
      const b = mount(version);
      const seats = b.m.seats.filter((s) => s.s);
      expect(seats.length).toBe(version === 'v2' ? 4 : 3); // 1961: three typewriter lines
      b.m.runFour();
      const t0 = b.sim.now;
      const names = seats.map((s) => s.program.name);
      b.sim.runUntilTrue(() => names.every((n) => b.m.sup.records.some((r) => r.name === n && r.accepted >= t0)), { maxTime: minutes(30) });
      b.sim.runFor(minutes(2)); // let the last lines print
      const programs = [PRIMES, ROOTS, LEIBNZ, SORT];
      for (const seat of seats) {
        const paper = seat.tty.paperText();
        // its own results
        for (const l of outputOf(seat.program, b.m)) expect(paper, `${seat.label} printed ${l}`).toContain(l);
        // and nothing of the others'
        for (const other of programs.filter((p) => p !== seat.program)) for (const l of outputOf(other, b.m)) expect(paper, `${seat.label} must not print ${l}`).not.toContain(l);
        // all of them shared one processor: each ran in several bursts or waited while others ran
        expect(seat.s!.history.some((h) => h.name === seat.program.name)).toBe(true);
      }
      // the processor really switched between them
      const ran = new Set(b.m.sup.timeline.filter((g) => g.kind === 'run' && g.session && !g.session.synthetic).map((g) => g.session!.label));
      for (const seat of seats) expect(ran.has(seat.label)).toBe(true);
    });
  }
});

describe('G3 · adding a heavy user visibly slows everyone else', () => {
  /** Each user runs their program once, one after another; returns each run's time from command to end. */
  function staggered(version: 'v1' | 'v2', heavy: boolean, rounds = 1): number[] {
    const b = mount(version);
    const m = b.m;
    const seats = m.seats.filter((s) => s.s);
    for (const s of seats) {
      s.present = true;
      s.op.run(loginSteps(m, s));
    }
    b.sim.runFor(sec(40));
    if (heavy) {
      m.setHeavy(true);
      b.sim.runFor(sec(30));
    }
    const gap = version === 'v2' ? sec(20) : sec(90);
    const t0 = b.sim.now;
    for (let r = 0; r < rounds; r++) seats.forEach((s, i) => b.sim.at(t0 + (r * seats.length + i) * gap, () => s.op.run(runSteps(m, s))));
    const want = seats.length * rounds;
    const done = () => m.sup.records.filter((x) => x.accepted >= t0 && seats.some((s) => s.program.name === x.name)).length >= want;
    b.sim.runUntilTrue(done, { maxTime: t0 + minutes(90) });
    const times = m.sup.records.filter((x) => x.accepted >= t0 && seats.some((s) => s.program.name === x.name)).map((x) => x.ended - x.accepted);
    b.dispose();
    return times;
  }
  const mean = (xs: Time[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

  it('1961, round robin on the 709 with tape swapping: every user takes more than twice as long', () => {
    const alone = staggered('v1', false);
    const loaded = staggered('v1', true);
    expect(alone.length).toBe(3);
    expect(loaded.length).toBe(3);
    alone.forEach((t, i) => expect(loaded[i], `user ${i + 1}`).toBeGreaterThan(2 * t));
  });

  it('1965, the multi-level queue on the 7094: the others still slow down, though it shields short work', () => {
    const alone = staggered('v2', false, 2);
    const loaded = staggered('v2', true, 2);
    expect(mean(loaded)).toBeGreaterThan(1.15 * mean(alone));
  });

  it('and as users are added on campus, everyone slows further (Scherr’s users, 1965)', () => {
    const b = mount('v2');
    const m = b.m;
    const seat = m.seats[0];
    seat.op.run(loginSteps(m, seat));
    b.sim.runFor(sec(40));
    const timeRuns = (n: number) => {
      const t0 = b.sim.now;
      for (let k = 0; k < n; k++) b.sim.at(t0 + k * sec(25), () => seat.op.run(runSteps(m, seat)));
      b.sim.runFor(sec(25) * n + sec(30));
      return mean(m.sup.records.filter((r) => r.name === 'PRIMES' && r.accepted >= t0).map((r) => r.ended - r.accepted));
    };
    const quiet = timeRuns(6);
    m.setLoad(26);
    b.sim.runFor(minutes(2));
    const busy = timeRuns(6);
    expect(busy).toBeGreaterThan(1.3 * quiet);
  });
});

describe('G3 · the commands, as the Programmer’s Guides printed them', () => {
  it('v2 (1965): W and R lines, PASSWORD not printed, LISTF, LOADGO, LOGOUT', () => {
    const b = mount('v2');
    const seat = b.m.seats[0];
    seat.op.run([...loginSteps(b.m, seat), line('LISTF'), line('LOADGO PRIMES'), line('LOGOUT')]);
    b.sim.runUntilTrue(() => !seat.op.busy, { maxTime: minutes(5) });
    b.sim.runFor(sec(30));
    const p = seat.tty.paperText();
    expect(p).toMatch(/^LOGIN T0204 ADAMS\nW \d{4}\.\d\nPASSWORD\n/);
    expect(p).not.toContain('ROSE'); // the computer doesn't print the password back
    expect(p).toContain('T0204 2962 LOGGED IN 10/12/65');
    expect(p).toMatch(/R \d*\.\d{3}\+\d*\.\d{3}/);
    expect(p).toContain('PRIMES    BSS');
    expect(p).toContain('EXECUTION.');
    expect(p).toContain('COUNT = 430, LAST = 2999');
    expect(p).toContain('EXIT CALLED. PM MAY BE TAKEN.');
    expect(p).toContain('T0204 2962 LOGGED OUT');
    expect(p).toMatch(/TOTAL TIME USED = \d\d\.\d MIN\./);
  });

  it('v1 (1961): WAIT, and READY., LOGIN by problem and programmer number, LOAD and START; no MAIL yet', () => {
    const b = mount('v1');
    const seat = b.m.seats[0];
    seat.op.run([...loginSteps(b.m, seat), line('LOAD PRIMES'), line('START'), line('MAIL NOTE BCD T0204 2970')]);
    b.sim.runUntilTrue(() => !seat.op.busy, { maxTime: minutes(10) });
    b.sim.runFor(sec(30));
    const p = seat.tty.paperText();
    expect(p).toMatch(/^LOGIN T0204 2962\nWAIT,\nT0204 2962 LOGGED IN 11\/14 \d{4}\.\d\nREADY\.\n/);
    expect(p).toContain('COUNT = 430, LAST = 2999');
    expect(p).toContain('MAIL NOT FOUND.');
    expect(p).not.toMatch(/\nR \.\d/);
  });
});

describe('G3 · the lenses', () => {
  it('Paper: one row per clock interrupt while the bench is busy: who runs, who waits, who is ready', () => {
    const b = mount('v2');
    b.m.runFour();
    b.sim.runFor(sec(60));
    const rows = b.paper.rows;
    expect(rows.length).toBeGreaterThan(50);
    expect(b.paper.columns.map((c) => c.key)).toEqual(['tick', 'running', 'tty1', 'tty2', 'tty3', 'tty4', 'others', 'core']);
    // consecutive ticks are 200 ms apart while everyone is busy
    const ticks = rows.map((r) => Number(r.cells.tick));
    expect(ticks.slice(1).some((t, i) => t === ticks[i] + 1)).toBe(true);
    expect(rows.some((r) => /^RUNS L\d$/.test(r.cells.tty1))).toBe(true);
    expect(rows.some((r) => /ready L\d/.test(Object.values(r.cells).join(' ')))).toBe(true);
    expect(rows.some((r) => r.cells.running.startsWith('swap'))).toBe(true);
  });

  it('Wire: four serial lines at once', () => {
    const b = mount('v2');
    b.m.runFour();
    b.sim.runFor(sec(20));
    const labels = b.wire.tracks.map((t) => t.def.label);
    for (const t of ['tty1', 'tty2', 'tty3', 'tty4']) {
      expect(labels.some((l) => l.startsWith(`${t}: Send loop`))).toBe(true);
      expect(labels.some((l) => l.startsWith(`${t}: Receive loop`))).toBe(true);
    }
    expect(b.wire.byteLogs.length).toBe(4);
    for (const log of b.wire.byteLogs) expect(log.events.length).toBeGreaterThan(10);
  });
});

describe('G3 · the message: MAIL to a colleague who logs in later', () => {
  it('auto-carry writes it with EDL, MAILs it, and your colleague prints it on tty4', () => {
    const b = mount('v2', 'Meet me at noon.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
    b.sim.runUntilTrue(() => b.m.stats().readAt !== null, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('MEET ME AT NOON.');
    const steps = b.message.trail.filter((t) => t.station === 'g3').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    expect(b.m.seats[3].tty.paperText()).toContain('YOU HAVE MAIL BOX');
    expect(b.m.seats[3].tty.paperText()).toContain('FROM T0204 2962 10/12/65');
  });

  it('CTSS keeps six-bit BCD: a character with no code (the colon) is typed but never reaches the file', () => {
    expect(toBcd('Lunch at 12:15? Bring it.')).toBe('LUNCH AT 1215 BRING IT.');
    const b = mount('v2', 'At 12:15.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.stats().readAt !== null, { maxTime: minutes(30) });
    b.sim.runFor(sec(10));
    expect(b.message.received.trim()).toBe('AT 1215.');
    expect(b.m.stats().dropped).toBe(':');
    expect(b.m.adapter.decode(b.m.adapter.encode('At 12:15.'))).toBe('AT 1215.');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('ARRIVED SAFELY');
    thread.current!.sent = 4;
    const b = mountHeadless(station, { version: 'v2', thread });
    expect(b.courier.peek()).toBe('V');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => (b.message.sent ?? 0) >= 8, { maxTime: minutes(10) });
    expect(b.message.sent).toBe(8);
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('VED');
  });

  it('1961: no MAIL; the file is printed back and handed over', () => {
    const b = mount('v1', 'Back at four.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length >= 12, { maxTime: minutes(30) });
    b.sim.runFor(minutes(3));
    expect(b.message.received.trim()).toBe('BACK AT FOUR.');
    expect(b.model.adapter.does.route).toBe('none');
    expect(b.message.trail.find((t) => t.station === 'g3' && t.step === 'deliver')?.by).toBe('person');
  });
});

describe('G3 · the mission', () => {
  it('leave a message for a colleague who logs in later: done with the machine as it was', () => {
    const b = mount('v2');
    const run = b.mission('leave-a-message');
    expect(b.message.text).toBe(MAIL_MESSAGE);
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: hoursFrom(1) });
    expect(run.state.complete).toBe(true);
    // the colleague came at 11:40, after it was mailed
    expect(b.m.stats().toldAt!).toBeGreaterThanOrEqual(minutes(25));
    const wall = run.wallText('');
    expect(wall).toMatch(/waited \d+ min/);
    expect(wall).toContain('only people on the same computer could reach each other');
    expect(wall).toContain('The : you typed never reached the file');
  });
});

function hoursFrom(h: number): Time {
  return h * 3.6e9;
}

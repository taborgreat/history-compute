/**
 * The time-sharing system, headless: the scheduler's rules, the onion skin,
 * the swap costs, consoles on real Model 33 lines, blocked users not being
 * scheduled, and everyone slowing down as users are added.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, ms, sec } from '../../core/time';
import { Model33, Typist } from '../terminal';
import { OnionSkinCore, SingleImageCore, type Image } from './core';
import { DISK_1301, DRUM_7320A, TAPE_729_II } from './devices';
import { compute, exit, print, read, type JobSpec, type Program } from './job';
import { LoadUsers } from './load';
import { ctssSupervisorOptions } from './machines';
import { CtssMultiLevel, ExperimentalRoundRobin, ilog2 } from './policy';
import { Supervisor, type Session } from './supervisor';

function img(id: number, words: number, low = words): Image {
  return { id, label: `u${id}`, words, low, device: null, lastRan: 0 };
}

/** A tiny system on top: 'RUN n' computes n seconds and prints DONE; anything else echoes back. */
function tinySystem(sim: Sim, era: 1961 | 1965 = 1965) {
  const sup = new Supervisor(sim, {
    ...ctssSupervisorOptions(era),
    messages: { accepted: () => 'W\n', ready: () => 'R\n' },
    command(_s, line) {
      const m = /^RUN\s+([\d.]+)/.exec(line.trim());
      if (m) {
        const cpu = sec(Number(m[1]));
        const program = (function* (): Program {
          yield compute(cpu);
          yield print('DONE\n');
          yield exit();
        })();
        return { name: 'RUN', words: 2000, program };
      }
      const echo = (function* (): Program {
        yield print(`${line}\n`);
        yield exit();
      })();
      return { name: 'ECHO', words: 500, program: echo };
    },
  });
  return sup;
}

function terminal(sim: Sim, sup: Supervisor, name: string) {
  const tty = new Model33(sim, { set: 'KSR', duplex: 'full', name });
  const s = sup.attach(tty.port, { label: name, echo: true, render: (t) => t.toUpperCase() });
  sup.login(s, name);
  const typist = new Typist(sim, tty, { cps: 10 });
  return { tty, s, typist };
}

const spec = (name: string, words: number, program: Program): JobSpec => ({ name, words, program });

describe('timeshare · the CTSS scheduler (Saltzer 1965: QUANTM 30/60 s, MAXLVL 8, FULLEN 4096, FULLVL 3, EMPLVL 2)', () => {
  it('enters programs at a level by length, and runs a level for 2^level quanta', () => {
    const p = new CtssMultiLevel();
    expect(ilog2(0)).toBe(0);
    expect(ilog2(1)).toBe(0);
    expect(ilog2(5)).toBe(2);
    expect(p.levelFor(500)).toBe(2);
    expect(p.levelFor(2048)).toBe(2);
    expect(p.levelFor(4095)).toBe(2);
    expect(p.levelFor(4096)).toBe(3);
    expect(p.levelFor(30_000)).toBe(3);
    expect(p.runTime(0)).toBe(ms(500));
    expect(p.runTime(2)).toBe(sec(2));
    expect(p.runTime(3)).toBe(sec(4));
    expect(p.runTime(8)).toBe(sec(128));
  });

  it('a program that runs out its time drops a level; one that waits 60 s without running rises one', () => {
    const p = new CtssMultiLevel();
    const a = { id: 1, label: 'a', level: 0, words: 1000, lastRan: 0, levelSince: 0 };
    p.enter(a, 'command', 0);
    expect(a.level).toBe(2);
    p.take(a);
    p.expired(a, sec(2));
    expect(a.level).toBe(3);
    p.tick(sec(30));
    expect(a.level).toBe(3);
    p.tick(sec(62.1));
    expect(a.level).toBe(2);
  });

  it('a newcomer preempts only a user who has already run longer than the newcomer would be allowed', () => {
    const p = new CtssMultiLevel();
    const big = { id: 1, label: 'big', level: 5, words: 20_000, lastRan: 0, levelSince: 0 };
    const small = { id: 2, label: 'small', level: 2, words: 1000, lastRan: 0, levelSince: 0 };
    expect(p.preempts(small, big, sec(1))).toBe(false);
    expect(p.preempts(small, big, sec(2.2))).toBe(true);
    expect(p.preempts(big, small, sec(10))).toBe(false);
  });

  it('the 1961 round robin gives waiting commands the next quantum, then the working programs in turn', () => {
    const p = new ExperimentalRoundRobin();
    const a = { id: 1, label: 'a', level: 0, words: 1000, lastRan: 0, levelSince: 0 };
    const b = { id: 2, label: 'b', level: 0, words: 1000, lastRan: 0, levelSince: 0 };
    const c = { id: 3, label: 'c', level: 0, words: 1000, lastRan: 0, levelSince: 0 };
    p.enter(a, 'resume', 0);
    p.enter(b, 'resume', 0);
    p.enter(c, 'command', 0);
    expect(p.peek()).toBe(c);
    p.take(c);
    expect(p.peek()).toBe(a);
    expect(p.allotment()).toBe(ms(200));
  });
});

describe('timeshare · core and swapping', () => {
  it('the onion skin dumps only as much of the others as the next program needs', () => {
    const core = new OnionSkinCore({ size: 32_768, swapTo: [DRUM_7320A, DISK_1301], commands: DISK_1301, statusWords: 0 });
    const sim = new Sim();
    const a = img(1, 20_000, 0); // A in core
    const b = img(2, 5_000, 5_000); // B fresh
    const plan = core.plan(b, [a, b], a, sim.rng);
    const dumpA = plan.transfers.find((t) => t.image === a && t.dir === 'dump')!;
    expect(dumpA.words).toBe(5_000);
    expect(dumpA.device).toBe(DRUM_7320A);
    core.commit(plan);
    expect(a.low).toBe(5_000); // the rest of A stays in core above B
    expect(b.low).toBe(0);
    // A comes back: only its missing 5,000 words come from the drum, and all of B goes
    const back = core.plan(a, [a, b], b, sim.rng);
    expect(back.transfers.find((t) => t.image === a && t.dir === 'load')!.words).toBe(5_000);
    expect(back.transfers.find((t) => t.image === b && t.dir === 'dump')!.words).toBe(5_000);
  });

  it('the 1961 core holds one program: the whole of each goes to tape and back, both at once', () => {
    const core = new SingleImageCore({ size: 27_000, swapTo: [TAPE_729_II], commands: TAPE_729_II, overlap: true });
    const sim = new Sim();
    const a = img(1, 10_000, 0);
    const b = img(2, 4_000, 4_000);
    b.device = TAPE_729_II;
    const plan = core.plan(b, [a, b], a, sim.rng);
    // 10,000 words at 144 µs plus a 10 ms start: about 1.45 s; the 4,000-word load overlaps it
    expect(plan.time).toBeGreaterThan(sec(1.4));
    expect(plan.time).toBeLessThan(sec(1.5));
  });

  it('a drum is about eight times faster than the disk for the same program', () => {
    const sim = new Sim({ seed: 3 });
    let drum = 0;
    let disk = 0;
    for (let i = 0; i < 200; i++) {
      drum += DRUM_7320A.transfer(4096, sim.rng);
      disk += DISK_1301.transfer(4096, sim.rng);
    }
    expect(disk / drum).toBeGreaterThan(6);
    expect(drum / 200).toBeLessThan(ms(45));
  });
});

describe('timeshare · terminals, blocking and sharing', () => {
  it('a command typed on a Model 33 runs, prints on that terminal only, and ends with the ready message', () => {
    const sim = new Sim();
    const sup = tinySystem(sim);
    const t1 = terminal(sim, sup, 'tty1');
    const t2 = terminal(sim, sup, 'tty2');
    t1.typist.type('RUN 1\r');
    sim.runFor(sec(20));
    expect(t1.tty.paperText()).toContain('RUN 1');
    expect(t1.tty.paperText()).toContain('DONE');
    expect(t1.tty.paperText().trim().endsWith('R')).toBe(true);
    expect(t2.tty.printedChars()).toBe('');
    const rec = sup.records.find((r) => r.name === 'RUN')!;
    expect(rec.cpu).toBeGreaterThanOrEqual(sec(1));
  });

  it('a program waiting for its terminal is not scheduled until a line is typed', () => {
    const sim = new Sim();
    const sup = tinySystem(sim);
    const t1 = terminal(sim, sup, 'tty1');
    let got = '';
    sup.startJob(
      t1.s,
      spec(
        'ASK',
        1000,
        (function* (): Program {
          yield print('NAME?\n');
          got = (yield read()) ?? '';
          yield compute(ms(50));
          yield exit();
        })(),
      ),
    );
    sim.runFor(sec(5));
    expect(t1.s.state).toBe('input-wait');
    const ranBefore = sup.timeline.filter((g) => g.kind === 'run' && g.session === t1.s).length;
    sim.runFor(sec(30));
    // thirty seconds later it still hasn't run again
    expect(sup.timeline.filter((g) => g.kind === 'run' && g.session === t1.s).length).toBe(ranBefore);
    t1.typist.type('ADA\r');
    sim.runFor(sec(5));
    expect(got).toBe('ADA');
    expect(t1.s.state).toBe('dead');
  });

  it('a program printing more than its buffers hold waits for the ten-a-second terminal', () => {
    const sim = new Sim();
    const sup = tinySystem(sim);
    const t1 = terminal(sim, sup, 'tty1');
    const line = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG';
    sup.startJob(
      t1.s,
      spec(
        'TALK',
        1000,
        (function* (): Program {
          for (let i = 0; i < 10; i++) yield print(`${line}\n`);
          yield exit();
        })(),
      ),
    );
    const waits: number[] = [];
    sup.stateChanged.on((e) => e.to === 'output-wait' && waits.push(e.s.id));
    sim.runFor(minutes(2));
    expect(waits.length).toBeGreaterThan(0);
    expect(t1.tty.paperText().split('\n').filter((l) => l === line).length).toBe(10);
    // 10 lines of 45 characters at ten a second: the program ends only when all but its last 216 have gone out
    const rec = sup.records.find((r) => r.name === 'TALK')!;
    expect(rec.ended - rec.accepted).toBeGreaterThan(sec((450 - 216) / 10));
  });

  it('two BREAK pushes quit a running program; it goes dormant', () => {
    const sim = new Sim();
    const sup = tinySystem(sim);
    const t1 = terminal(sim, sup, 'tty1');
    t1.typist.type('RUN 100\r');
    sim.runFor(sec(5));
    expect(t1.s.state === 'working' || t1.s.state === 'waiting-command').toBe(true);
    for (let i = 0; i < 2; i++) {
      t1.tty.breakKey(true);
      sim.runFor(ms(300));
      t1.tty.breakKey(false);
      sim.runFor(ms(700));
    }
    sim.runFor(sec(1));
    expect(t1.s.state).toBe('dormant');
    expect(sup.records.at(-1)!.how).toBe('quit');
  });
});

describe('timeshare · the load: everyone slows down as users are added', () => {
  /** Mean time from accepting a 1-second command to its end, with `others` users elsewhere. */
  function meanResponse(others: number, era: 1961 | 1965 = 1965): number {
    const sim = new Sim({ seed: 11 });
    const sup = tinySystem(sim, era);
    const load = new LoadUsers(sup);
    load.setCount(others);
    const s = sup.addUser('probe');
    sup.login(s, 'probe');
    const times: number[] = [];
    sup.finished.on((r) => r.session === s.id && times.push(r.ended - r.accepted));
    const run = () =>
      sup.startJob(
        s,
        spec(
          'PROBE',
          2000,
          (function* (): Program {
            yield compute(sec(1));
            yield exit();
          })(),
        ),
      );
    // warm up, then one probe every 20 s for 20 minutes
    sim.runFor(minutes(2));
    sim.every(sec(20), () => s.atCommandLevel && run(), 'the probe');
    sim.runFor(minutes(20));
    return times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  }

  it('a 1-second command takes longer as more users share the machine (CTSS, 1965)', () => {
    const alone = meanResponse(0);
    const ten = meanResponse(10);
    const thirty = meanResponse(28);
    expect(alone).toBeLessThan(sec(2));
    expect(ten).toBeGreaterThan(alone);
    expect(thirty).toBeGreaterThan(ten * 1.3);
  });

  it('on the 709 with tape swapping, one heavy user slows everyone a great deal', () => {
    const sim = new Sim({ seed: 5 });
    const sup = tinySystem(sim, 1961);
    const users = [1, 2, 3].map(() => {
      const s = sup.addUser('u');
      sup.login(s, 'u');
      return s;
    });
    const run = (withHeavy: boolean) => {
      const t0 = sim.now;
      const ends: number[] = [];
      const off = sup.finished.on((r) => r.name === 'SMALL' && ends.push(r.ended - t0));
      let heavy: Session | null = null;
      if (withHeavy) {
        heavy = sup.addUser('heavy');
        sup.login(heavy, 'heavy');
        sup.startJob(
          heavy,
          spec(
            'HEAVY',
            20_000,
            (function* (): Program {
              yield compute(minutes(30));
              yield exit();
            })(),
          ),
        );
      }
      for (const s of users)
        sup.startJob(
          s,
          spec(
            'SMALL',
            2000,
            (function* (): Program {
              yield compute(sec(1));
              yield exit();
            })(),
          ),
        );
      sim.runUntilTrue(() => ends.length === 3, { maxTime: sim.now + minutes(30) });
      off();
      if (heavy) sup.removeUser(heavy);
      sim.runFor(sec(5));
      return Math.max(...ends);
    };
    const without = run(false);
    const withHeavy = run(true);
    expect(withHeavy).toBeGreaterThan(without * 2);
  });
});

describe('timeshare · the README example', () => {
  it('runs as written', () => {
    const sim = new Sim();
    const sup = new Supervisor(sim, {
      ...ctssSupervisorOptions(1965),
      messages: { accepted: () => 'W\n', ready: (s) => `R ${(s.cpu / 1e6).toFixed(3)}\n` },
      command(_s, text) {
        if (text.trim() !== 'HELLO') return null;
        const program = (function* (): Program {
          yield compute(sec(1));
          yield print('HELLO, WORLD\n');
          yield exit();
        })();
        return { name: 'HELLO', words: 2000, program };
      },
    });
    const tty = new Model33(sim, { set: 'KSR', duplex: 'full' });
    const s = sup.attach(tty.port, { echo: true, render: (t) => t.toUpperCase() });
    sup.login(s, 'T0204 2962');
    new Typist(sim, tty).type('HELLO\n');
    sim.runFor(sec(30));
    expect(tty.paperText()).toMatch(/^HELLO\nW\nHELLO, WORLD\nR 1\.0\d\d$/);
  });
});

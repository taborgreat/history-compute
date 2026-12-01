/**
 * G3 · CTSS, the Compatible Time-Sharing System (MIT, 1961–1965), headless.
 *
 *   four Teletype Model 33s ══ four lines ══ the supervisor (src/systems/timeshare) ── CTSS commands (ctss.ts)
 *       tty1  you                                clock interrupt every 200 ms
 *       tty2  GREEN                              scheduler (v1 round robin, v2 multi-level queue)
 *       tty3  LANE                               core: one program at a time (v1) / onion skin (v2)
 *       tty4  your colleague (logs in later)     swapping: tape (v1) / drum and disk (v2)
 *                                                + users elsewhere on campus (v2), + a heavy user
 *
 * v1, the 1961 demonstration: the IBM 709, three typewriter lines (the fourth
 * Model 33 stands unconnected), programs swapped whole to tape, a simple round
 * robin, and the background batch job when nobody is ready.
 * v2, daily service (1963–65): the IBM 7094 with the supervisor in A-core and
 * users in B-core, the 7320 drum and 1301 disk, the multi-level scheduler, up
 * to about 30 users, and from 1965 MAIL.
 *
 * The message: you write it into a file at your Model 33 (EDL, or the 1961
 * INPUT); v2's MAIL command puts it in your colleague's MAIL BOX file, where
 * it waits on the disk until they log in, are told YOU HAVE MAIL BOX, and
 * PRINT it on their own Model 33. In 1961 there was no mail: you print the
 * file and hand your colleague the paper.
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import { Model33, traceModel33, Typist } from '../../systems/terminal';
import { ctssSupervisorOptions, exit, LoadUsers, Session, Supervisor, type JobRecord, type JobSpec, type MachineSpec, type Program } from '../../systems/timeshare';
import { droppedByBcd, toBcd } from '../../codes/ibm-bcd';
import { Ctss, type CtssAccount, type CtssFile } from './ctss';
import { MessageDesk } from './desk';
import { act, line, Operator, think, until, type Step as OpStep } from '../../systems/timeshare';
import { LEIBNZ, ORBIT, PRIMES, ROOTS, SORT, type UserProgram } from './programs';

export type G3Version = 'v1' | 'v2';

export function versionOf(v: string | null): G3Version {
  return v === 'v1' ? 'v1' : 'v2';
}

/** One terminal on the bench and the person who sits at it. */
export interface Seat {
  index: number;
  /** 'tty1' */
  label: string;
  /** The console's unit id, printed at LOGIN (v2). */
  unit: string;
  tty: Model33;
  typist: Typist;
  op: Operator;
  /** Its session in the supervisor (null when the line isn't connected: tty4 in 1961). */
  s: Session | null;
  account: CtssAccount;
  /** The account's own program. */
  program: UserProgram;
  /** Someone is sitting at it. */
  present: boolean;
  color: string;
}

export interface G3Stats {
  /** Users logged in (the bench and elsewhere), and users ready to run now. */
  loggedIn: number;
  ready: number;
  /** Users elsewhere on campus (v2). */
  others: number;
  /** The heavy user is running ORBIT. */
  heavy: boolean;
  /** Share of the processor over the last minute. */
  util: { run: number; swap: number; idle: number; background: number };
  /** The last run of each seat's own program: elapsed from the command to its end, and its processor time. */
  lastRun: (JobRecord | null)[];
  /** Mean of the programs' elapsed / processor time over the last runs (the stretch). */
  stretch: number | null;
  /** The message: characters typed into the file, characters BCD dropped, when it was mailed and read. */
  composed: number;
  dropped: string;
  filedAt: Time | null;
  mailedAt: Time | null;
  /** Your colleague logged in and was told YOU HAVE MAIL BOX. */
  toldAt: Time | null;
  /** The message printed on your colleague's terminal. */
  readAt: Time | null;
  /** Users logged in when it was mailed. */
  usersAtMail: number;
}

export interface G3Model extends StationModel {
  readonly version: G3Version;
  readonly machine: MachineSpec;
  readonly ctss: Ctss;
  readonly sup: Supervisor;
  readonly seats: Seat[];
  readonly you: CtssAccount;
  readonly colleague: CtssAccount;
  readonly load: LoadUsers | null;
  readonly changed: Emitter<void>;
  /** The terminal your own keyboard types on (0–3). */
  active: number;
  /** Bring the bench to life: the users elsewhere on campus log in (v2), GREEN and LANE work at their terminals. */
  wake(): void;
  readonly awake: boolean;
  /** Users elsewhere on campus (v2), 0–26. */
  setLoad(n: number): void;
  /** A heavy user (HALE, elsewhere) running ORBIT, a long computation. */
  setHeavy(on: boolean): void;
  readonly heavyOn: boolean;
  /** The four users at the bench each run their own program. */
  runFour(): void;
  /** Your colleague walks in at time t (or now) and logs in at tty4. */
  colleagueComes(at?: Time | null): void;
  readonly colleagueAt: Time | null;
  stats(): G3Stats;
  /** Anyone at the bench typing for you (auto-carry, the colleague, the demo). */
  readonly operatorBusy: boolean;
  stopOperators(): void;
}

const SEAT_COLORS = ['#e8b04a', '#5fb0e0', '#79d08a', '#e07a9a'];
export const HEAVY_COLOR = '#b392f0';

function programFiles(p: UserProgram, date: string): CtssFile[] {
  return [
    { name1: p.name, name2: 'BSS', lines: [], date, time: '1640.2', program: p.name },
    { name1: p.name, name2: 'MAD', lines: p.source.split('\n'), date, time: '1631.7' },
  ];
}

function makeAccount(probn: string, progn: string, name: string, password: string, who: string, p: UserProgram, date: string): CtssAccount {
  return { probn, progn, name, password, who, files: programFiles(p, date), on: null, lastLogout: null, input: [], loaded: null };
}

export function createG3(ctx: ModelContext): G3Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const v2 = version === 'v2';
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };

  // ---- the day ------------------------------------------------------------------------------------------------
  // v1: a demonstration in November 1961; v2: a weekday afternoon in October 1965, MAIL two months old
  sim.calendar = v2 ? { year: 1965, month: 10, day: 12 } : { year: 1961, month: 11, day: 14 };
  sim.clockStart = typeof params.clockStart === 'number' ? params.clockStart : 14;

  const era = ctssSupervisorOptions(v2 ? 1965 : 1961);
  const machine = era.machine;
  const filed = v2 ? '10/11/65' : '11/13';

  // ---- the accounts (made up, in CTSS's form) -------------------------------------------------------------------
  const you = makeAccount('T0204', '2962', 'ADAMS', 'ROSE', 'you', PRIMES, filed);
  const green = makeAccount('T0204', '2967', 'GREEN', 'FERN', 'GREEN', ROOTS, filed);
  const lane = makeAccount('T0207', '3001', 'LANE', 'MAPLE', 'LANE', LEIBNZ, filed);
  const colleague = makeAccount('T0204', '2970', 'COLE', 'IRIS', 'your colleague', SORT, filed);
  const hale = makeAccount('T0211', '3104', 'HALE', 'OAK', 'HALE', ORBIT, filed);
  const accounts = [you, green, lane, colleague, hale];

  const ctss = new Ctss(sim, { version, machine, accounts });
  const background = params.background === false ? null : era.background;
  const sup = new Supervisor(sim, { ...era, background, ...ctss.hooks() });
  ctss.sup = sup;

  // ---- four Model 33s on four lines ------------------------------------------------------------------------------
  const cps = typeof params.cps === 'number' ? params.cps : 3.3;
  const people = [
    { account: you, program: PRIMES, present: true },
    { account: green, program: ROOTS, present: false },
    { account: lane, program: LEIBNZ, present: false },
    { account: colleague, program: SORT, present: false },
  ];
  const seats: Seat[] = people.map((p, i) => {
    const label = `tty${i + 1}`;
    const tty = new Model33(sim, { set: 'KSR', ascii: 1963, duplex: 'full', name: label });
    const typist = new Typist(sim, tty, { cps });
    // 1961: Teager's rack had three typewriter lines; the fourth terminal stands unconnected
    const wired = v2 || i < 3;
    let s: Session | null = null;
    if (wired) {
      s = sup.attach(tty.port, { label, color: SEAT_COLORS[i], echo: true, render: (t) => t.toUpperCase() });
      ctss.setUnit(s, `80020${i + 1}`);
    } else tty.setMode('off');
    // an unconnected terminal's typist has no session to wait for: a stand-in that never wants a line
    const op = new Operator(sim, tty, typist, s ?? new Session(-1 - i, label, null, SEAT_COLORS[i], true), { reaction: sec(1.2) });
    return { index: i, label, unit: `80020${i + 1}`, tty, typist, op, s, account: p.account, program: p.program, present: p.present, color: SEAT_COLORS[i] };
  });

  // ---- Wire lens: four serial lines at once --------------------------------------------------------------------
  wire.span = sec(3);
  for (const seat of seats) if (seat.s) offs.push(traceModel33(wire, seat.tty, { prefix: `${seat.label}: `, host: v2 ? 'CTSS (7750)' : 'the 709', selector: false }));

  // ---- Paper lens: one row per clock interrupt --------------------------------------------------------------------
  paper.define(`The scheduler at each clock interrupt (every ${sup.clockPeriod / 1000} ms)`, [
    { key: 'tick', label: 'Tick', hint: 'clock interrupts since the start (one every 200 ms)', predict: false },
    { key: 'running', label: 'Running', hint: 'whose program has the processor after the interrupt, or is being swapped into core' },
    ...seats.map((s) => ({ key: s.label, label: `${s.label}${s.index === 0 ? ' (you)' : ''}`, hint: 'state (and queue level): ready, command waiting, waiting for typing or printing, at command level' })),
    { key: 'others', label: 'Others', hint: 'users elsewhere: ready to run / at their consoles', predict: false },
    { key: 'core', label: 'In core', hint: v2 ? 'B-core from location 0 up: whose words are there (the onion skin)' : 'the one program in core', predict: false },
  ]);
  const cell = (s: Session | null): string => {
    if (!s) return 'no line';
    if (!s.user && s.atCommandLevel) return '—';
    if (sup.running === s) return v2 ? `RUNS L${s.level}` : 'RUNS';
    if (sup.swapping === s) return 'swapping in';
    switch (s.state) {
      case 'dead':
        return 'command level';
      case 'dormant':
        return 'dormant';
      case 'working':
        return v2 ? `ready L${s.level}` : 'ready';
      case 'waiting-command':
        return v2 ? `cmd L${s.level}` : 'cmd';
      case 'input-wait':
        return 'waits: typing';
      case 'output-wait':
        return 'waits: printing';
      default:
        return s.state;
    }
  };
  let lastSig = '';
  offs.push(
    sup.ticked.on((info) => {
      const benchBusy = seats.some((st) => st.s && (st.s.job || sup.running === st.s || sup.swapping === st.s));
      const r = sup.running;
      const sw = sup.swapping;
      const running = sw ? `swap → ${sw.label}` : r ? (r === sup.background ? 'background' : r.label) : 'idle';
      const cells: Record<string, string> = {};
      for (const st of seats) cells[st.label] = cell(st.s);
      const others = sup.sessions.filter((x) => x.synthetic);
      const ready = others.filter((x) => x.state === 'working' || x.state === 'waiting-command').length;
      const core = sup.core
        .map(sup.images())
        .map((m) => `${(m.image as Session).label}${m.lo > 0 ? `(${m.lo}–${m.hi})` : ''}`)
        .join(' ');
      const sig = `${running}|${Object.values(cells).join('|')}`;
      if (!benchBusy && sig === lastSig) return;
      lastSig = sig;
      paper.row({ tick: info.n, running, ...cells, others: others.length ? `${ready} ready / ${others.length - ready} at console` : '—', core });
    }),
  );

  // ---- the people at the other terminals, and elsewhere -------------------------------------------------------------
  let awake = false;
  const load = v2 ? new LoadUsers(sup, { prefix: 'user', color: '#8d96a0' }) : null;
  const loginSteps = (seat: Seat): OpStep[] => {
    if (!seat.s || seat.s.user) return [];
    return v2
      ? [line(`LOGIN ${seat.account.probn} ${seat.account.name}`), line(seat.account.password)]
      : [line(`LOGIN ${seat.account.probn} ${seat.account.progn}`)];
  };
  const runSteps = (seat: Seat): OpStep[] => (v2 ? [line(`LOADGO ${seat.program.name}`)] : [line(`LOAD ${seat.program.name}`), line('START')]);
  /** A user at work: every minute or two, run their program again. */
  const work = (seat: Seat) => {
    const cycle = () => {
      if (!awake || !seat.present) return;
      const wait = sim.rng.range(sec(25), sec(90));
      seat.op.run([...loginSteps(seat), think(wait), ...runSteps(seat)], () => later(ms(10), cycle, `${seat.label}: the next run`));
    };
    cycle();
  };

  // the heavy user: HALE, elsewhere on campus, running ORBIT over and over
  let heavyS: Session | null = null;
  const heavySpec = (): JobSpec => ({
    name: ORBIT.name,
    words: ORBIT.words,
    program: (function* (): Program {
      yield* ORBIT.run(machine);
      yield exit({ dormant: true });
    })(),
  });
  offs.push(
    sup.finished.on((r) => {
      if (heavyS && r.session === heavyS.id && heavyS.user) {
        const s = heavyS;
        later(sec(2), () => s === heavyS && s.atCommandLevel && sup.startJob(s, heavySpec()), 'HALE starts ORBIT again');
      }
    }),
  );
  const setHeavy = (on: boolean) => {
    if (on && !heavyS) {
      const s = sup.addUser('HALE', HEAVY_COLOR);
      heavyS = s;
      hale.on = s;
      sup.login(s, `${hale.probn} ${hale.progn}`);
      sup.startJob(s, heavySpec());
    } else if (!on && heavyS) {
      const s = heavyS;
      heavyS = null;
      hale.on = null;
      sup.removeUser(s);
    }
    changed.emit();
  };

  const wake = () => {
    if (awake) return;
    awake = true;
    if (load) load.setCount(typeof params.load === 'number' ? params.load : 20);
    for (const i of [1, 2]) {
      const seat = seats[i];
      if (!seat.s) continue;
      seat.present = true;
      later(sec(3 + 7 * i), () => work(seat), `${seat.label}: ${seat.account.who} sits down`);
    }
    changed.emit();
  };

  // ---- your colleague, who logs in later --------------------------------------------------------------------------
  const tty4 = seats[3];
  let colleagueAt: Time | null = null;
  let colleagueTimer: EventHandle | null = null;
  const colleagueSession = () => tty4.s;
  const colleagueSteps = (): OpStep[] => [
    ...loginSteps(tty4),
    // told YOU HAVE MAIL BOX, they print it, read it, and throw it away (as the guide advised)
    until(() => !!colleague.on, sec(60)),
    act(() => {
      if (v2 && ctss.file(colleague, 'MAIL', 'BOX')) tty4.op.run([line('PRINT MAIL BOX'), think(sec(20)), line('DELETE MAIL BOX')]);
    }),
  ];
  const colleagueComes = (at: Time | null = null) => {
    sim.cancel(colleagueTimer);
    colleagueTimer = null;
    if (!tty4.s) return;
    const t = at === null ? sim.now : Math.max(sim.now, at);
    colleagueAt = t;
    colleagueTimer = later(
      t - sim.now,
      () => {
        colleagueTimer = null;
        tty4.present = true;
        changed.emit();
        // sits down, reads the roll, logs in
        tty4.op.run([think(sec(4)), ...colleagueSteps()]);
      },
      'your colleague arrives at tty4',
    );
    changed.emit();
  };

  // ---- the four users each run their own program -------------------------------------------------------------------
  const runFour = () => {
    for (const seat of seats) {
      if (!seat.s) continue;
      seat.present = true;
      seat.op.stop();
    }
    sim.cancel(colleagueTimer);
    colleagueTimer = null;
    for (const seat of seats) if (seat.s) seat.op.run([...loginSteps(seat), ...runSteps(seat)]);
    changed.emit();
  };

  // ---- the message ----------------------------------------------------------------------------------------------
  const desk = new MessageDesk(courier, seats[0].tty);
  let composed = 0;
  let filedAt: Time | null = null;
  let mailedAt: Time | null = null;
  let toldAt: Time | null = null;
  let readAt: Time | null = null;
  let usersAtMail = 0;
  let typedText = '';
  let mailLines: string[] | null = null;
  let msgFile: CtssFile | null = null;
  const youSeat = seats[0];
  offs.push(
    youSeat.tty.port.received.on((c) => {
      if (c.framingError || !youSeat.s?.data.composing) return;
      if (!desk.typed(c.code)) return;
      composed++;
      typedText += c.code === 0x0d ? '\n' : String.fromCharCode(c.code);
      const sample = Array.from(courier.message?.text ?? '')
        .slice(0, 3)
        .join('');
      const asc = encodeAscii(sample, { version: 1963, parity: 'even', lowercase: 'fold' })
        .map((u) => `${u.char === ' ' ? 'SP' : u.char.toUpperCase()} ${(u.bits ?? []).slice(0, 7).reverse().join('')}`)
        .join(' · ');
      courier.record('encode', 'machine', 'the Model 33’s keyboard (ASCII), then CTSS (six-bit BCD)', `on the line ASCII, capitals only: ${asc}; in the file six-bit BCD: ${toBcd(typedText).slice(-40)}`);
      courier.record('send', 'machine', 'your Model 33’s distributor', '11 units a character at 110 baud, 10 characters a second');
      courier.record('carry', 'machine', v2 ? 'your line to the 7750 and the 7094' : 'your line to the 709’s typewriter channel', v2 ? 'a Teletype line into the 7750 communications channel' : 'a line into Teager’s typewriter rack on the 709');
      changed.emit();
    }),
  );
  offs.push(
    ctss.filed.on(({ account, file, t }) => {
      if (account !== you || !typedText) return;
      filedAt = t;
      msgFile = file;
      if (!v2) courier.record('hold', 'machine', 'your private file tape on the 709', `${file.name1} ${file.name2}: ${file.lines.join(' / ').slice(0, 80)}`);
      changed.emit();
    }),
  );
  offs.push(
    ctss.mailed.on((m) => {
      if (m.from !== you || m.to !== colleague) return;
      mailedAt = m.t;
      mailLines = [...m.lines];
      usersAtMail = sup.loggedIn.length;
      courier.record('route', 'machine', 'the MAIL command', `MAIL ${m.file} ${colleague.probn} ${colleague.progn}: to the file directory of problem ${colleague.probn}, programmer ${colleague.progn}`);
      courier.record('hold', 'machine', 'the MAIL BOX file on the 1301 disk', `MAIL BOX of ${colleague.probn} ${colleague.progn}: FROM ${you.probn} ${you.progn} … ${m.lines.join(' / ').slice(0, 80)}`);
      changed.emit();
    }),
  );
  offs.push(
    ctss.logins.on((e) => {
      if (e.on && e.account === colleague && e.mail && mailLines && toldAt === null) {
        toldAt = sim.now;
        courier.record('deliver', 'machine', 'LOGIN, then PRINT MAIL BOX', 'YOU HAVE MAIL BOX');
        changed.emit();
      }
    }),
  );

  // the far end: bytes handed to each terminal, and bytes through its typing unit
  const sentCount = seats.map(() => 0);
  const recvCount = seats.map(() => 0);
  const watches: ({ start: number; end: number; got: string; onDone: (got: string) => void } | null)[] = seats.map(() => null);
  seats.forEach((seat, i) => {
    offs.push(seat.tty.port.sentByte.on(() => sentCount[i]++));
    offs.push(
      seat.tty.received.on((cyc) => {
        const k = recvCount[i]++;
        const w = watches[i];
        if (!w || k < w.start || k >= w.end) return;
        const code = cyc.code & 0x7f;
        const ch = code === 0x0d ? '' : code === 0x0a ? '\n' : String.fromCharCode(code);
        if (ch) {
          w.got += ch;
          courier.receive(ch);
        }
        if (k === w.end - 1) {
          watches[i] = null;
          w.onDone(w.got);
        }
      }),
    );
  });
  const handed = (i: number) => {
    const p = seats[i].tty.port;
    return sentCount[i] + p.queued + (p.idle ? 0 : 1);
  };
  const watchBlock = (i: number, before: string[], block: string[], onDone: (got: string) => void) => {
    const len = (ls: string[]) => ls.reduce((a, l) => a + l.length + 2, 0);
    const start = handed(i) + len(before);
    watches[i] = { start, end: start + len(block), got: '', onDone };
  };
  offs.push(
    ctss.printing.on(({ s, file, lines }) => {
      if (v2 && s === colleagueSession() && file.name1 === 'MAIL' && file.name2 === 'BOX' && mailLines) {
        // find the last copy of your message in their MAIL BOX
        let at = -1;
        for (let k = lines.length - mailLines.length; k >= 0; k--) if (mailLines.every((l, j) => lines[k + j] === l)) {
          at = k;
          break;
        }
        if (at < 0) return;
        watchBlock(3, lines.slice(0, at), mailLines, (got) => {
          readAt = sim.now;
          courier.record('decode', 'machine', 'your colleague’s Model 33', got.trim());
          later(sec(4) + got.length * ms(60), () => courier.record('understand', 'person', 'your colleague, reading the roll', got.replace(/\n/g, ' ').trim()), 'your colleague reads it');
          changed.emit();
        });
      } else if (!v2 && s === youSeat.s && msgFile && file === msgFile) {
        watchBlock(0, [], lines, (got) => {
          readAt = sim.now;
          courier.record('decode', 'machine', 'your Model 33, printing the file back', got.trim());
          courier.record('deliver', 'person', 'you, tearing the printout off and walking it over', 'a printout on Teletype paper');
          later(minutes(2), () => courier.record('understand', 'person', 'your colleague, reading the printout', got.replace(/\n/g, ' ').trim()), 'your colleague reads the printout');
          changed.emit();
        });
      }
    }),
  );

  // ---- auto-carry: the way it was done ---------------------------------------------------------------------------
  /** Split the text into lines of at most 60 characters at spaces (a Model 33 line is 72). */
  const lines = (text: string): string[] => {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        if (cur && cur.length + 1 + word.length > 60) {
          out.push(cur);
          cur = word;
        } else cur = cur ? `${cur} ${word}` : word;
      }
      out.push(cur);
    }
    return out;
  };
  const freeName = (): string => {
    for (let k = 1; ; k++) {
      const n = k === 1 ? 'NOTE' : `NOTE${k}`;
      if (!ctss.file(you, n, 'BCD')) return n;
    }
  };
  const carry = (opts: { maxChars?: number } = {}) => {
    if (youSeat.op.busy) return;
    const rest = Array.from(desk.remainingText());
    if (!rest.length || !youSeat.s) return;
    const chunk = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    const name = freeName();
    const body = lines(chunk);
    youSeat.present = true;
    const steps: OpStep[] = [...loginSteps(youSeat)];
    if (v2) {
      steps.push(line(`EDL ${name} BCD`), ...body.map((l) => line(l)), line(''), line('FILE'), line(`MAIL ${name} BCD ${colleague.probn} ${colleague.progn}`), line('LOGOUT'));
    } else {
      steps.push(line('INPUT'), ...body.map((l) => line(l)), line(''), line(`FILE ${name} BCD`), line(`PRINTF ${name} BCD`), line('LOGOUT'));
    }
    youSeat.op.run(steps, () => {
      // your colleague comes in a few minutes later, if nobody has asked them already
      if (v2 && colleagueAt === null && !tty4.present) colleagueComes(sim.now + minutes(3));
    });
    changed.emit();
  };

  // ---- the adapter ------------------------------------------------------------------------------------------------
  const does: Record<Step, Doer> = v2
    ? { write: 'none', encode: 'machine', send: 'machine', carry: 'machine', route: 'machine', hold: 'machine', deliver: 'machine', decode: 'machine', understand: 'person', reply: 'person' }
    : { write: 'none', encode: 'machine', send: 'machine', carry: 'machine', route: 'none', hold: 'machine', deliver: 'person', decode: 'machine', understand: 'person', reply: 'none' };
  const encode = (text: string): Unit[] => {
    const units: Unit[] = [];
    for (const ch of text) {
      if (ch === '\n') units.push(...encodeAscii('\r\n', { version: 1963, parity: 'even' }).map((u) => ({ ...u, char: u.char === '\n' ? '\n' : '' })));
      else if (/[`{|}~]/.test(ch)) continue;
      else units.push(...encodeAscii(ch, { version: 1963, parity: 'even', lowercase: 'fold' }));
    }
    return units;
  };
  // what reaches the far end: ASCII capitals on the line, kept in CTSS's six-bit BCD (characters without a BCD code are dropped)
  const decode = (units: Unit[]): string =>
    decodeAscii(units, { version: 1963, parity: 'even' })
      .replace(/\r/g, '')
      .split('\n')
      .map(toBcd)
      .join('\n');
  const adapter: StationAdapter = { does, code: 'ASCII on the line (the Model 33), six-bit BCD in CTSS’s files', encode, decode, carry };

  // ---- readouts ------------------------------------------------------------------------------------------------
  const ownRuns = (seat: Seat): JobRecord | null => {
    if (!seat.s) return null;
    const h = seat.s.history;
    for (let k = h.length - 1; k >= 0; k--) if (h[k].name === seat.program.name) return h[k];
    return null;
  };
  const stats = (): G3Stats => {
    const recent = sup.records.filter((r) => PROGRAM_NAMES.has(r.name) && r.name !== ORBIT.name && r.ended > sim.now - minutes(10) && r.cpu > 0);
    const stretch = recent.length ? recent.reduce((a, r) => a + (r.ended - r.accepted) / r.cpu, 0) / recent.length : null;
    return {
      loggedIn: sup.loggedIn.length,
      ready: sup.readyCount,
      others: load?.count ?? 0,
      heavy: !!heavyS,
      util: sup.utilization(),
      lastRun: seats.map(ownRuns),
      stretch,
      composed,
      dropped: droppedByBcd(typedText),
      filedAt,
      mailedAt,
      toldAt,
      readAt,
      usersAtMail,
    };
  };

  const state = (): Record<string, unknown> => ({
    version,
    machine: machine.name,
    scheduler: sup.policy.name,
    'logged in': sup.loggedIn.map((s) => s.label),
    running: sup.running?.label ?? (sup.swapping ? `swapping ${sup.swapping.label}` : 'idle'),
    seats: seats.map((s) => ({ tty: s.label, user: s.s?.user ?? null, state: s.s?.state ?? 'no line', printed: s.tty.printedChars().length })),
    others: load?.count ?? 0,
    heavy: !!heavyS,
    mailBox: ctss.file(colleague, 'MAIL', 'BOX')?.lines ?? [],
    sent: courier.message?.sent ?? 0,
  });

  offs.push(sup.changed.on(() => changed.emit()));

  const model: G3Model = {
    version,
    machine,
    ctss,
    sup,
    seats,
    you,
    colleague,
    load,
    changed,
    active: 0,
    wake,
    get awake() {
      return awake;
    },
    setLoad(n: number) {
      load?.setCount(Math.max(0, Math.min(26, n)));
      changed.emit();
    },
    setHeavy,
    get heavyOn() {
      return !!heavyS;
    },
    runFour,
    colleagueComes,
    get colleagueAt() {
      return colleagueAt;
    },
    stats,
    get operatorBusy() {
      return seats.some((s) => s.op.busy);
    },
    stopOperators() {
      for (const s of seats) s.op.stop();
    },
    adapter,
    state,
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      sim.cancel(colleagueTimer);
      for (const s of seats) {
        s.op.dispose();
        s.typist.dispose();
      }
      load?.dispose();
      sup.dispose();
      for (const s of seats) s.tty.dispose();
      changed.clear();
    },
  };
  return model;
}

const PROGRAM_NAMES = new Set([PRIMES.name, ROOTS.name, LEIBNZ.name, SORT.name, ORBIT.name]);

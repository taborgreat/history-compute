/**
 * D4 · Relay computers: Zuse's Z3 and the Harvard Mark I (1941, 1944). The
 * headless bench: a small model of each machine running the day's tally.
 *
 *  v1  the Z1 (1938): Zuse's architecture in sliding plates and pins, a cycle a second
 *  v2  the Z3 (1941): the same in relays, 5.33 cycles a second, binary floating point
 *  v3  the Harvard Mark I (1944): decimal counter wheels, a 24-hole control tape, 0.3 s a line
 *
 * machine-zuse.ts and machine-mark1.ts are the machines; office.ts the day's
 * sheet, the programs and the operator; sender.ts the teleprinter that sends
 * your telegram on once the day is tallied.
 */
import { ita2Codec } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { buildMechanicalGate, type MechanicalGate } from '../../parts/logic/mechanical-face';
import { holesOf, MarkOne, type MarkLine } from './machine-mark1';
import { Z1, Z3, ZuseMachine, type ZuseInstruction } from './machine-zuse';
import { CITIES, DaySheet, markTally, PEOPLE, toEntry, ZuseOperator, zuseTally, type MarkProgram, type ZuseProgram } from './office';
import { createSender, type TeleprinterSender } from './sender';

export type D4Version = 'v1' | 'v2' | 'v3';
export function versionOf(v: string | null): D4Version {
  return v === 'v1' || v === 'v3' ? v : v === 'v2' ? 'v2' : 'v1';
}

export type OfficePhase = 'waiting' | 'setting the registers' | 'running the tally' | 'tallied' | 'sending' | 'sent';

export interface TallyStats {
  /** From the people starting to the last total typed. */
  seconds: number;
  /** Time the machine itself spent computing (its cycles). */
  machineSeconds: number;
  cycles: number;
  additions: number;
  /** Seconds a single addition took on this machine (its cycles). */
  perAddition: number;
  instructions: number;
}

export interface D4Model extends StationModel {
  readonly version: D4Version;
  readonly machineName: string;
  readonly zuse: ZuseMachine | null;
  readonly mark: MarkOne | null;
  readonly zprog: ZuseProgram | null;
  readonly mprog: MarkProgram | null;
  readonly sheet: DaySheet;
  readonly operator: ZuseOperator | null;
  /** v1: one elementary gate of plates, to work by hand. */
  readonly gate: MechanicalGate | null;
  readonly gateInputs: Signal<boolean>[];
  readonly sender: TeleprinterSender;
  readonly office: { phase: OfficePhase; startedAt: Time | null; endedAt: Time | null; registersSet: number };
  readonly changed: Emitter<void>;
  /** The people and the machine run the day's tally (and then `then`). */
  runTally(then?: () => void): void;
  stats(): TallyStats;
  /** The program as text, one line a row, for the Code lens. */
  listing(): { text: string; holes: string; note: string }[];
  /** The row the machine is on (−1 before it starts). */
  readonly row: number;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the office
  encode: 'machine', // the office teleprinter, from its keys
  send: 'machine', // its start-stop transmitter
  carry: 'machine', // the line
  route: 'none', // one line out
  hold: 'person', // the clerk keeps it while the day's traffic is tallied; the machine only counts it
  deliver: 'none', // beyond the far office, off the bench
  decode: 'machine', // the far office's teleprinter prints it
  understand: 'none',
  reply: 'none',
};

export function createD4(ctx: ModelContext): D4Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  if (sim.clockStart === null) sim.clockStart = 17;
  const changed = new Emitter<void>();
  const cityName = typeof params.city === 'string' && (CITIES as readonly string[]).includes(params.city) ? params.city : 'New York';
  const telegramCity = params.telegram === false ? null : CITIES.indexOf(cityName as (typeof CITIES)[number]);
  const sheet = new DaySheet(telegramCity);
  const sender = createSender(sim, courier);
  const office: D4Model['office'] = { phase: 'waiting', startedAt: null, endedAt: null, registersSet: 0 };
  const timers: EventHandle[] = [];
  let then: (() => void) | null = null;

  // ---- the machine ---------------------------------------------------------------------------------------
  let zuse: ZuseMachine | null = null;
  let mark: MarkOne | null = null;
  let zprog: ZuseProgram | null = null;
  let mprog: MarkProgram | null = null;
  let operator: ZuseOperator | null = null;
  const machineName = version === 'v1' ? 'the Z1' : version === 'v2' ? 'the Z3' : 'the Mark I';
  const finish = () => {
    office.phase = 'tallied';
    office.endedAt = sim.now;
    const total = sheet.totals.find((t) => t.label === CITIES[telegramCity ?? 1]);
    if (telegramCity !== null)
      courier.record('hold', 'person', 'the clerk', `logged on the day sheet for ${CITIES[telegramCity]}; ${machineName}’s tally: ${total?.value ?? '?'} telegrams for ${CITIES[telegramCity]} today`);
    changed.emit();
    const t = then;
    then = null;
    t?.();
  };
  if (version === 'v3') {
    mprog = markTally(sheet);
    mark = new MarkOne(sim, mprog.lines, mprog.switches.length);
    const m = mark;
    m.typedLine.on((text) => {
      const label = mprog!.shows.get(m.row) ?? 'a total';
      sheet.type(label, Number(text), 'typewriter I', sim.now);
    });
    m.ended.on(() => finish());
    m.changed.on(() => changed.emit());
  } else {
    zprog = zuseTally(sheet);
    zuse = new ZuseMachine(sim, version === 'v1' ? Z1 : Z3, zprog.lines);
    operator = new ZuseOperator(sim, 'the operator');
    const z = zuse;
    const op = operator;
    z.halted.on((why) => {
      if (!op.auto) return;
      if (why === 'key') {
        const e = zprog!.reads.get(z.row);
        op.key(toEntry(e?.value ?? 0), (entry) => z.keyIn(entry));
      } else {
        const label = zprog!.shows.get(z.row) ?? 'a total';
        const v = z.lamps ?? 0;
        op.copy(String(v), () => {
          sheet.type(label, v, 'the operator, from the lamps', sim.now);
          z.proceed();
        });
      }
    });
    z.ended.on(() => finish());
    z.changed.on(() => changed.emit());
    op.changed.on(() => changed.emit());
  }
  sheet.changed.on(() => changed.emit());

  // ---- v1: one gate of plates, to work by hand -------------------------------------------------------------
  const gateInputs = [boolSignal(sim, 'control plate A'), boolSignal(sim, 'control plate B')];
  const gate = version === 'v1' ? buildMechanicalGate(sim, 'AND', { inputs: gateInputs, engagement: Z1.cycle / 4, name: 'an AND of plates' }) : null;

  // ---- the Wire lens ----------------------------------------------------------------------------------------
  const cycleTime = version === 'v3' ? ms(300) : version === 'v2' ? Z3.cycle : Z1.cycle;
  wire.span = version === 'v3' ? sec(6) : version === 'v2' ? sec(8) : sec(30);
  const clock = boolSignal(sim, 'the cycle');
  let stopClock: (() => void) | null = null;
  const clockOn = (on: boolean) => {
    stopClock?.();
    stopClock = null;
    // the cycle turns only while the machine computes (the Z3 stopped for its operator; the Mark I's shaft ran on, but its sequence waited)
    const turning = () => (zuse ? zuse.state === 'running' : mark ? mark.state === 'running' || mark.state === 'printing' : false);
    if (on) stopClock = sim.every(cycleTime / 2, () => clock.set(turning() ? !clock.value : false), 'the machine’s cycle');
  };
  wire.track({ id: 'cycle', label: version === 'v3' ? 'Main shaft: one turn a cycle (0.3 s)' : version === 'v2' ? 'Cycle (5.33 a second)' : 'Cycle (1 a second)', kind: 'digital', high: '', low: '', color: '#8a8f96' }).bind(clock);
  const insTrack = wire.track({ id: 'ins', label: version === 'v3' ? 'Control tape: the line being worked' : 'Film: the instruction being worked', kind: 'digital', high: 'busy', low: '', color: '#ffb347' });
  if (zuse) {
    const z = zuse;
    const r1 = wire.track({ id: 'r1', label: 'R1', kind: 'analog', min: 0, max: 120, color: '#7ee081' });
    const r2 = wire.track({ id: 'r2', label: 'R2', kind: 'analog', min: 0, max: 120, color: '#6fd3ff' });
    const waitT = wire.track({ id: 'wait', label: 'Stopped for the operator', kind: 'digital', high: 'waiting', low: '', color: '#e3c06b' });
    z.started.on((e) => insTrack.push(1, e.t));
    z.finished.on((rec) => {
      insTrack.push(0);
      insTrack.mark(rec.t0, rec.t1, `${rec.ins.op}${rec.ins.z ? ' ' + rec.ins.z : ''}`, 1);
      r1.push(z.value(z.r1));
      r2.push(z.value(z.r2));
    });
    z.halted.on(() => waitT.push(1));
    z.changed.on(() => z.state === 'running' && waitT.push(0));
  } else if (mark) {
    const m = mark;
    const ct = m.counters.slice(0, 4).map((c, i) => wire.track({ id: `ctr${i + 1}`, label: `Counter ${i + 1}${i < 3 ? ` (${CITIES[i]})` : ' (the day)'}`, kind: 'analog', min: 0, max: 120, color: ['#7ee081', '#6fd3ff', '#ffb347', '#e3c06b'][i] }));
    const typeT = wire.track({ id: 'type', label: 'Typewriter I', kind: 'digital', high: 'typing', low: '', color: '#e8e2d4' });
    m.started.on((e) => insTrack.push(1, e.t));
    m.finished.on((rec) => {
      insTrack.push(0);
      insTrack.mark(rec.t0, rec.t1, `${rec.line.out !== null ? holesOf(rec.line.out) : '·'}/${rec.line.in !== null ? holesOf(rec.line.in) : '·'}/${rec.line.misc !== null ? holesOf(rec.line.misc) : '·'}`, 1);
      m.counters.slice(0, 4).forEach((c, i) => ct[i].push(c.value()));
    });
    m.changed.on(() => typeT.push(m.state === 'printing'));
  }
  sender.bindWire(wire);

  // ---- the Paper lens ---------------------------------------------------------------------------------------
  if (zuse) {
    const z = zuse;
    paper.define(`${machineName === 'the Z1' ? 'The Z1' : 'The Z3'}: one row per instruction on the film`, [
      { key: 'row', label: 'Row', predict: false },
      { key: 'ins', label: 'Instruction', predict: false },
      { key: 'r1', label: 'R1', hint: 'the number in register R1 after it' },
      { key: 'r2', label: 'R2', hint: 'the number in register R2 after it' },
      { key: 'moved', label: 'Moved', hint: 'where a number went: a word of memory, R1, the lamps' },
      { key: 'cycles', label: 'Cycles', hint: 'machine cycles it took' },
      { key: 's', label: 'Seconds', hint: 'from the start of the instruction to its end, the operator’s time included', predict: false },
    ]);
    z.finished.on((rec) =>
      paper.row({
        row: rec.row + 1,
        ins: `${rec.ins.op}${rec.ins.z ? ' ' + rec.ins.z : ''}`,
        r1: rec.r1,
        r2: rec.r2,
        moved: rec.wrote ? `${rec.wrote.value} → ${rec.wrote.where}` : '',
        cycles: rec.cycles,
        s: ((rec.t1 - rec.t0) / 1e6).toFixed(2),
      }),
    );
  } else if (mark) {
    const m = mark;
    paper.define('The Mark I: one row per line of the control tape', [
      { key: 'row', label: 'Line', predict: false },
      { key: 'out', label: 'OUT', predict: false },
      { key: 'in', label: 'IN', predict: false },
      { key: 'misc', label: 'MISC', predict: false },
      { key: 'what', label: 'Does', hint: 'what the line does' },
      { key: 'value', label: 'Then holds', hint: 'the number in the unit read into, after it' },
      { key: 'cycles', label: 'Cycles', hint: '0.3 s each' },
    ]);
    m.finished.on((rec) =>
      paper.row({
        row: rec.row + 1,
        out: rec.line.out !== null ? holesOf(rec.line.out) : '',
        in: rec.line.in !== null ? holesOf(rec.line.in) : '',
        misc: rec.line.misc !== null ? holesOf(rec.line.misc) : '',
        what: rec.what,
        value: rec.value ?? '',
        cycles: rec.cycles,
      }),
    );
  }

  // ---- running the day -------------------------------------------------------------------------------------
  const runTally = (next?: () => void) => {
    if (office.phase === 'running the tally' || office.phase === 'setting the registers') return;
    then = next ?? null;
    office.startedAt = sim.now;
    office.endedAt = null;
    if (mark && mprog) {
      const m = mark;
      office.phase = 'setting the registers';
      office.registersSet = 0;
      let t = PEOPLE.startUp;
      mprog.switches.forEach((e, k) => {
        t += PEOPLE.setRegister;
        timers.push(sim.after(t, () => {
          m.setSwitch(k + 1, e.value);
          office.registersSet = k + 1;
          changed.emit();
        }, `the operator sets constant register ${k + 1} to ${e.value}`));
      });
      timers.push(sim.after(t + PEOPLE.startUp, () => {
        office.phase = 'running the tally';
        clockOn(true);
        m.run();
        changed.emit();
      }, 'the operator starts the Mark I'));
    } else if (zuse) {
      office.phase = 'running the tally';
      clockOn(true);
      timers.push(sim.after(PEOPLE.startUp, () => zuse!.run(), 'the operator starts the machine'));
    }
    changed.emit();
  };
  const endClock = () => clockOn(false);
  zuse?.ended.on(endClock);
  mark?.ended.on(endClock);

  const stats = (): TallyStats => {
    const t0 = office.startedAt ?? sim.now;
    const t1 = office.endedAt ?? sim.now;
    if (zuse) {
      const adds = zuse.log.filter((r) => r.ins.op === 'Ls1' || r.ins.op === 'Ls2').length;
      return {
        seconds: (t1 - t0) / 1e6,
        machineSeconds: (zuse.cycles * zuse.tech.cycle) / 1e6,
        cycles: zuse.cycles,
        additions: adds,
        perAddition: (zuse.tech.cycles.Ls1 * zuse.tech.cycle) / 1e6,
        instructions: zuse.log.length,
      };
    }
    const m = mark!;
    const adds = m.log.filter((r) => /^add|^subtract/.test(r.what)).length;
    return { seconds: (t1 - t0) / 1e6, machineSeconds: (m.cycles * ms(300)) / 1e6, cycles: m.cycles, additions: adds, perAddition: 0.3, instructions: m.log.length };
  };

  const listing = () => {
    if (zprog)
      return zprog.lines.map((ins: ZuseInstruction) => ({
        text: `${ins.op}${ins.z ? ' ' + ins.z : ''}`,
        holes: ins.op === 'Pr' || ins.op === 'Ps' ? (ins.op === 'Pr' ? '11' : '10') + (ins.z ?? 0).toString(2).padStart(6, '0') : ({ Lu: '01110000', Ld: '01111000', Lm: '01001000', Li: '01010000', Lw: '01011000', Ls1: '01100000', Ls2: '01101000' } as Record<string, string>)[ins.op],
        note: ins.note ?? '',
      }));
    return mprog!.lines.map((l: MarkLine) => ({
      text: `${l.out !== null ? holesOf(l.out) : '—'} / ${l.in !== null ? holesOf(l.in) : '—'} / ${l.misc !== null ? holesOf(l.misc) : ''}`,
      holes: '',
      note: l.note ?? '',
    }));
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ITA2',
    encode: (text) => ita2Codec.encode(text),
    decode: (units) => ita2Codec.decode(units),
    carry: (opts) => {
      if (office.phase === 'sending') return;
      const send = () => {
        office.phase = 'sending';
        changed.emit();
        sender.send(opts?.maxChars);
        if (!sender.typing) {
          office.phase = 'sent';
          changed.emit();
        }
      };
      if (office.phase === 'tallied' || office.phase === 'sent') send();
      else runTally(send);
    },
  };
  sender.done.on(() => {
    office.phase = 'sent';
    changed.emit();
  });

  return {
    adapter,
    version,
    machineName,
    zuse,
    mark,
    zprog,
    mprog,
    sheet,
    operator,
    gate,
    gateInputs,
    sender,
    office,
    changed,
    get row() {
      return zuse ? zuse.row : (mark?.row ?? -1);
    },
    runTally,
    stats,
    listing,
    state() {
      const s = stats();
      const base: Record<string, unknown> = {
        machine: machineName,
        office: office.phase,
        totals: sheet.totals.map((t) => `${t.label} ${t.value}`).join(', ') || '—',
        cycles: s.cycles,
        instructions: s.instructions,
        sent: courier.message?.sent ?? 0,
      };
      if (zuse) Object.assign(base, { row: zuse.row + 1, state: zuse.state, R1: zuse.value(zuse.r1), R2: zuse.value(zuse.r2), lamps: zuse.lamps ?? '—', memory: zuse.memory.map((w) => zuse!.value(w)).join(' ') });
      if (mark) Object.assign(base, { row: mark.row + 1, state: mark.state, counters: mark.counters.map((c) => c.value()).join(' '), typed: mark.typed.join(', ') || '—' });
      return base;
    },
    dispose() {
      for (const h of timers) sim.cancel(h);
      stopClock?.();
      gate?.dispose();
      zuse?.dispose();
      mark?.dispose();
      operator?.dispose();
      sender.dispose();
      changed.clear();
    },
  };
}

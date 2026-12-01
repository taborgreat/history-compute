/**
 * E3 · The transistor and the integrated circuit (1947, 1958–59). The headless bench:
 *  - the opened transistor: one transistor and a lamp, its base on a knob (demo.ts)
 *  - the same NAND gate as relays, tubes and transistors side by side, fed by
 *    the same two switches, with the size, power and speed of each (nand.ts)
 *  - the chip: the transistors' NAND is one of the four gates of an SN7400 (the
 *    zoom from the chip down to its gates is the view's)
 *  - the "message waiting" flag three ways: a relay holding itself in, a pair of
 *    triodes, a pair of transistors, each wired by hand (flags.ts)
 *  - the telegram: the far office's teleprinter line to your friend's desk
 *    (line.ts); a telegram starting to come in pulses whatever flags are wired
 *    to the line; your friend reads it and presses READ.
 */
import { ita2Codec } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import { OpenedTransistor } from './demo';
import { FlagBench, RIGHT_WIRING, type FlagSource, type FlagWiring } from './flags';
import { createLine, type TelegramLine } from './line';
import { NandBench, SETTLE, TECHS, TECH_NAME, type Tech } from './nand';

/** Your friend's day (assumed): back at the desk half an hour after a telegram has come in; reads about 15 letters a second. */
export const FRIEND = { away: minutes(30), lettersPerSecond: 15, settle: sec(3) };

export type FriendPhase = 'at the desk' | 'away' | 'reading' | 'has read it';

export interface E3Log {
  arrivedAt: Time | null;
  printedAt: Time | null;
  readAt: Time | null;
  /** Each flag's lamp lit as the telegram came in and stayed lit until it was read. */
  litThroughWait: Record<Tech, boolean>;
}

export interface E3Model extends StationModel {
  readonly demo: OpenedTransistor;
  readonly nand: NandBench;
  readonly flags: FlagBench;
  readonly line: TelegramLine;
  readonly log: E3Log;
  readonly friend: { phase: FriendPhase; returnsAt: Time | null };
  readonly changed: Emitter<void>;
  setWiring(tech: Tech, w: Partial<FlagWiring>): void;
  /** Your friend presses READ (its pulse goes wherever it is wired). */
  pressRead(): void;
  /** Your friend comes to the desk now, reads what has come in, then presses READ. */
  readNow(): void;
  /** The bench's own buttons on a flag's terminals. */
  pulse(tech: Tech, input: 'set' | 'reset'): void;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it reached the far office
  encode: 'machine', // the far teleprinter, from its keys: ITA2
  send: 'machine', // its start-stop transmitter
  carry: 'machine', // the line
  route: 'none', // one line, one desk
  hold: 'machine', // the flags hold one bit, "a telegram is waiting"; the text waits on the roll
  deliver: 'machine', // printed at your friend's desk
  decode: 'machine', // the teleprinter prints the letters
  understand: 'person', // your friend reads it
  reply: 'none',
};

export function createE3(ctx: ModelContext): E3Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 9;
  if (!sim.calendar) sim.calendar = { year: 1959, month: 3, day: 24 };
  const changed = new Emitter<void>();
  const demo = new OpenedTransistor(sim);
  const nand = new NandBench(sim);
  const flags = new FlagBench(sim, (params.wiring as Partial<Record<Tech, FlagWiring>>) ?? undefined);
  const line = createLine(sim, courier);
  const log: E3Log = { arrivedAt: null, printedAt: null, readAt: null, litThroughWait: { relay: false, tube: false, transistor: false } };
  const friend: { phase: FriendPhase; returnsAt: Time | null } = { phase: 'at the desk', returnsAt: null };
  let friendTimer: EventHandle | null = null;
  const timers: EventHandle[] = [];
  /** Once the flags have had time to change over after the telegram arrived, a lamp going out before READ breaks the wait. */
  let checking = false;

  // ---- the telegram arriving: the line watcher's pulse ------------------------------------------------------------
  line.incoming.on((t) => {
    log.arrivedAt = t;
    log.printedAt = null;
    log.readAt = null;
    checking = false;
    friend.phase = 'away';
    flags.fire('line');
    // every flag must be lit once it has had time to change over (a relay pulls in in about 8 ms)
    timers.push(
      sim.after(ms(50), () => {
        for (const tech of TECHS) log.litThroughWait[tech] = flags.lit(tech);
        checking = true;
        changed.emit();
      }, 'the lamps, as the telegram comes in'),
    );
    changed.emit();
  });
  flags.changed.on(() => {
    if (checking && log.arrivedAt !== null && log.readAt === null) for (const tech of TECHS) if (!flags.lit(tech)) log.litThroughWait[tech] = false;
    changed.emit();
  });

  // ---- your friend -----------------------------------------------------------------------------------------------------
  const pressRead = () => {
    if (log.arrivedAt !== null && log.readAt === null) {
      log.readAt = sim.now;
      checking = false;
      friend.phase = 'has read it';
    }
    flags.fire('read');
    changed.emit();
  };
  const readNow = () => {
    if (friend.phase === 'reading') return;
    sim.cancel(friendTimer);
    friend.phase = 'reading';
    friend.returnsAt = null;
    const text = line.text;
    const dur = FRIEND.settle + sec(Math.max(1, Array.from(text).length) / FRIEND.lettersPerSecond);
    if (text.trim()) courier.record('understand', 'person', 'your friend', text.trim());
    friendTimer = sim.after(dur, () => {
      friendTimer = null;
      pressRead();
    }, 'your friend has read the telegram and presses READ');
    changed.emit();
  };
  const finished = () => {
    if (!courier.allSent || line.busy) return;
    log.printedAt = sim.now;
    const lit = TECHS.filter((t) => flags.lit(t)).map((t) => TECH_NAME[t]);
    courier.record(
      'hold',
      'machine',
      'three flip-flops: a relay, two triodes, two transistors',
      lit.length ? `1 bit, “a telegram is waiting”, held in ${lit.join(', ')} (the text waits on the roll)` : 'the text waits on the roll; no flag holds that it waits',
    );
    friend.phase = 'away';
    friend.returnsAt = sim.now + FRIEND.away;
    sim.cancel(friendTimer);
    friendTimer = sim.after(FRIEND.away, () => readNow(), 'your friend comes back to the desk');
    changed.emit();
  };
  line.done.on(() => {
    const wait = (): void => {
      if (line.busy) timers.push(sim.after(sec(0.2), wait, 'the last characters print'));
      else finished();
    };
    wait();
  });

  // ---- the Wire lens ---------------------------------------------------------------------------------------------------------
  wire.span = ms(40);
  line.bindWire(wire);
  wire.track({ id: 'a', label: 'NAND: switch A', kind: 'digital', high: '1', low: '0', color: '#ffb347' }).bind(nand.inputs[0]);
  wire.track({ id: 'b', label: 'NAND: switch B', kind: 'digital', high: '1', low: '0', color: '#ffb347' }).bind(nand.inputs[1]);
  wire.track({ id: 'out-relay', label: 'NAND out: relays (ms)', kind: 'digital', high: '1', low: '0', color: '#e3c06b' }).bind(nand.outs.relay);
  wire.track({ id: 'out-tube', label: 'NAND out: tubes (µs)', kind: 'digital', high: '1', low: '0', color: '#ff8a5c' }).bind(nand.outs.tube);
  wire.track({ id: 'out-transistor', label: 'NAND out: transistors (ns)', kind: 'digital', high: '1', low: '0', color: '#6fd3ff' }).bind(nand.outs.transistor);
  for (const t of TECHS) wire.track({ id: `flag-${t}`, label: `Flag: ${TECH_NAME[t]}`, kind: 'digital', high: '1', low: '0', color: '#7ee081' }).bind(flags.flags[t].q);
  const pulseT = wire.track({ id: 'pulses', label: 'Flag pulses (SET / RESET)', kind: 'digital', high: 'pulse', low: '', color: '#ffb347' });
  pulseT.push(0, 0);
  flags.pulsed.on((p) => {
    pulseT.push(1);
    pulseT.mark(sim.now, sim.now + ms(2), `${p.input.toUpperCase()} ${TECH_NAME[p.tech]}`, 0);
    sim.after(ms(1), () => pulseT.push(0), 'the pulse mark ends');
  });
  const ibT = wire.track({ id: 'ib', label: 'Opened transistor: base current', kind: 'analog', unit: 'µA', min: 0, max: 1000, color: '#ffb347' });
  const icT = wire.track({ id: 'ic', label: 'Opened transistor: collector current', kind: 'analog', unit: 'mA', min: 0, max: 26, color: '#6fd3ff' });
  const pushDemo = () => {
    ibT.push(Math.round(demo.transistor.ib * 1e7) / 10);
    icT.push(Math.round(demo.transistor.ic * 1e4) / 10);
  };
  pushDemo();
  demo.changed.on(() => {
    pushDemo();
    changed.emit();
  });

  // ---- the Paper lens ---------------------------------------------------------------------------------------------------------
  paper.define('Every throw of the switches, and every flag pulse', [
    { key: 'what', label: 'What', hint: 'a switch thrown, or a pulse into a flag', predict: false },
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
    { key: 'relay', label: 'Relays', hint: 'the NAND of relays: its output' },
    { key: 'tube', label: 'Tubes', hint: 'the NAND of triodes: its output' },
    { key: 'transistor', label: 'Transistors', hint: 'the NAND of transistors: its output' },
    { key: 'flags', label: 'Flags R T X', hint: 'the bit each flag holds: relay, tubes, transistors' },
    { key: 'took', label: 'Followed in', hint: 'how long each followed: relays · tubes · transistors', predict: false },
  ]);
  const fmtT = (t: Time | null) => (t === null ? '—' : t >= 1000 ? `${(t / 1000).toFixed(1)} ms` : t >= 1 ? `${t.toFixed(2)} µs` : `${(t * 1000).toFixed(0)} ns`);
  const flagBits = () => TECHS.map((t) => (flags.flags[t].q.value ? '1' : '0')).join(' ');
  // a throw of the switches: one row once the slowest face (the relays) has had time to follow
  let pendingRow: { what: string; h: EventHandle } | null = null;
  const writeThrow = (what: string) => {
    const f = nand.followed;
    paper.row({
      what,
      a: nand.inputs[0].value,
      b: nand.inputs[1].value,
      relay: nand.outs.relay.value,
      tube: nand.outs.tube.value,
      transistor: nand.outs.transistor.value,
      flags: flagBits(),
      took: `${fmtT(f.relay)} · ${fmtT(f.tube)} · ${fmtT(f.transistor)}`,
    });
    changed.emit();
  };
  // a throw before the last one's row was written: write that row first, as things stood
  nand.throwing.on(() => {
    if (!pendingRow) return;
    sim.cancel(pendingRow.h);
    writeThrow(pendingRow.what);
    pendingRow = null;
  });
  nand.thrown.on(({ i, v }) => {
    const what = `switch ${'AB'[i]} → ${v ? 1 : 0}`;
    pendingRow = {
      what,
      h: sim.after(SETTLE, () => {
        pendingRow = null;
        writeThrow(what);
      }, 'the paper row, once the relays have followed'),
    };
  });
  flags.pulsed.on((p) => {
    // the row once that flag has had time to change over
    timers.push(
      sim.after(p.tech === 'relay' ? ms(40) : ms(0.01), () => {
        const r = flags.records[p.tech];
        paper.row({
          what: `${p.input.toUpperCase()} → ${TECH_NAME[p.tech]} (from ${p.from === 'bench' ? 'the bench button' : p.from === 'line' ? 'the line' : 'READ'})`,
          a: nand.inputs[0].value,
          b: nand.inputs[1].value,
          relay: nand.outs.relay.value,
          tube: nand.outs.tube.value,
          transistor: nand.outs.transistor.value,
          flags: flagBits(),
          took: p.input === 'set' ? (r.setTook !== null && r.lampOnAt !== null && r.lampOnAt >= p.t ? fmtT(r.setTook) : 'no change') : r.resetTook !== null && r.lampOffAt !== null && r.lampOffAt >= p.t ? fmtT(r.resetTook) : 'no change',
        });
        changed.emit();
      }, 'the paper row'),
    );
  });
  nand.changed.on(() => changed.emit());

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ITA2',
    encode: (text) => ita2Codec.encode(text),
    decode: (units) => ita2Codec.decode(units),
    carry: (opts) => {
      if (line.typing) return;
      line.send(opts?.maxChars);
      changed.emit();
    },
  };

  const model: E3Model = {
    adapter,
    demo,
    nand,
    flags,
    line,
    log,
    friend,
    changed,
    setWiring(tech, w) {
      flags.setWiring(tech, w);
      changed.emit();
    },
    pressRead,
    readNow,
    pulse(tech, input) {
      flags.pulse(tech, input, 'bench');
    },
    state() {
      return {
        'opened transistor': `${demo.driveVolts.toFixed(2)} V on the knob, ${(demo.transistor.ib * 1e6).toFixed(0)} µA in, ${(demo.transistor.ic * 1e3).toFixed(2)} mA out (${demo.transistor.region})`,
        nand: `A ${+nand.inputs[0].value} B ${+nand.inputs[1].value}: relays ${+nand.outs.relay.value}, tubes ${+nand.outs.tube.value}, transistors ${+nand.outs.transistor.value}`,
        flags: TECHS.map((t) => `${TECH_NAME[t]} ${flags.lit(t) ? 'lit' : 'dark'}`).join(', '),
        wiring: TECHS.map((t) => `${TECH_NAME[t]}: SET ← ${flags.wiring[t].set}, RESET ← ${flags.wiring[t].reset}`).join('; '),
        line: line.typing ? 'the far office is sending' : line.busy ? 'printing' : 'quiet',
        friend: friend.phase,
        printed: line.text.length,
        sent: courier.message?.sent ?? 0,
      };
    },
    dispose() {
      sim.cancel(friendTimer);
      for (const h of timers) sim.cancel(h);
      line.dispose();
      nand.dispose();
      flags.dispose();
      demo.dispose();
      changed.clear();
    },
  };

  return model;
}

export { RIGHT_WIRING, type FlagSource, type FlagWiring };

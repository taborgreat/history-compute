/**
 * D5 · Vacuum tubes and the flip-flop (1918, used from the late 1930s). The
 * headless bench:
 *  - the opened tube: one triode, its grid on a knob (demo.ts)
 *  - the flag: Eccles and Jordan's pair of triodes holding one bit (the
 *    flip-flop part), wired in the Code lens: which pulse SETS it, which
 *    RESETS it, which tube's neon is the "message waiting" lamp
 *  - the counter: four flip-flops in a scale-of-two chain, counting the
 *    telegrams that come in (the flip-flop part's counter)
 *  - one gate, three faces: relays, tubes, the rule (faces.ts)
 *  - the line: the far office's teleprinter to the one at your friend's desk
 *    (line.ts); a telegram starting to come in sends a pulse to the flag (if
 *    wired) and to the counter.
 */
import { ita2Codec } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, sec, us, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { createCounter, createFlipFlop, type BinaryCounter, type FlipFlop, type FlipFlopInput } from '../../parts/flip-flop/model';
import { OpenedTube } from './demo';
import { FaceBench } from './faces';
import type { TeleprinterLine } from '../../parts/office';
import { createLine } from './line';

export type FlagSource = 'none' | 'line' | 'read';
export interface FlagWiring {
  /** What pulses the SET input (A's grid: stores 1). */
  set: FlagSource;
  /** What pulses the RESET input (B's grid: stores 0). */
  reset: FlagSource;
  /** Which tube's neon is the lamp on your friend's desk: 0 (tube A) or 1 (tube B). */
  lamp: 0 | 1;
}
export const RIGHT_WIRING: FlagWiring = { set: 'line', reset: 'read', lamp: 1 };

/** Your friend's day (assumed): back at the desk half an hour after a telegram has come in; reads about 15 letters a second. */
export const FRIEND = { away: minutes(30), lettersPerSecond: 15, settle: sec(3) };

export type FriendPhase = 'at the desk' | 'away' | 'reading' | 'has read it';

export interface FlagLog {
  /** When the telegram started coming in, finished printing, and was read (sim µs). */
  arrivedAt: Time | null;
  printedAt: Time | null;
  readAt: Time | null;
  /** When the lamp last came on and went off. */
  lampOnAt: Time | null;
  lampOffAt: Time | null;
  /** The lamp came on as the telegram came in, and never went out until it was read. */
  litThroughWait: boolean;
  /** Pulses into the flag's inputs, by source. */
  pulses: number;
}

export interface D5Model extends StationModel {
  readonly demo: OpenedTube;
  readonly flag: FlipFlop;
  readonly counter: BinaryCounter;
  readonly faces: FaceBench;
  readonly line: TeleprinterLine;
  readonly wiring: FlagWiring;
  readonly log: FlagLog;
  readonly friend: { phase: FriendPhase; returnsAt: Time | null };
  readonly changed: Emitter<void>;
  /** The message-waiting lamp: the neon across the wired tube's plate resistor. */
  readonly lampOn: boolean;
  setWiring(w: Partial<FlagWiring>): void;
  /** Your friend presses the READ button (its pulse goes wherever it is wired). */
  pressRead(): void;
  /** Your friend comes to the desk now and reads what has come in, then presses READ. */
  readNow(): void;
  /** The bench's own buttons on the flag's terminals, and on the counter. */
  pulse(input: FlipFlopInput): void;
  count(): void;
  clearCounter(): void;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it reached the far office
  encode: 'machine', // the far teleprinter, from its keys: ITA2
  send: 'machine', // its start-stop transmitter
  carry: 'machine', // the line
  route: 'none', // one line, one desk
  hold: 'machine', // a flip-flop holds one bit, "a telegram is waiting"; the text waits on the roll
  deliver: 'machine', // printed at your friend's desk
  decode: 'machine', // the teleprinter prints the letters
  understand: 'person', // your friend reads it
  reply: 'none',
};

export function createD5(ctx: ModelContext): D5Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 9;
  const changed = new Emitter<void>();
  const demo = new OpenedTube(sim);
  const flag = createFlipFlop(sim, { name: 'the flag' });
  const counter = createCounter(sim, { bits: 4, name: 'the counter' });
  const faces = new FaceBench(sim);
  const line = createLine(sim, courier);
  const wiring: FlagWiring = { ...RIGHT_WIRING, ...((params.wiring as Partial<FlagWiring>) ?? {}) };
  const log: FlagLog = { arrivedAt: null, printedAt: null, readAt: null, lampOnAt: null, lampOffAt: null, litThroughWait: false, pulses: 0 };
  const friend: { phase: FriendPhase; returnsAt: Time | null } = { phase: 'at the desk', returnsAt: null };
  let friendTimer: EventHandle | null = null;
  const timers: EventHandle[] = [];

  // ---- the lamp ------------------------------------------------------------------------------------------
  const lampNow = () => flag.neon(wiring.lamp);
  let lamp = lampNow();
  const watchLamp = () => {
    const now = lampNow();
    if (now === lamp) return;
    lamp = now;
    if (now) log.lampOnAt = sim.now;
    else {
      log.lampOffAt = sim.now;
      // gone out before it was read: the lamp did not hold
      if (log.arrivedAt !== null && log.readAt === null) log.litThroughWait = false;
    }
    changed.emit();
  };
  flag.circuit.solved.on(() => flag.settled && watchLamp());

  // ---- inputs -----------------------------------------------------------------------------------------------
  const fire = (source: FlagSource) => {
    if (wiring.set === source) {
      log.pulses++;
      flag.set();
    }
    if (wiring.reset === source) {
      log.pulses++;
      flag.reset();
    }
  };
  line.incoming.on((t) => {
    log.arrivedAt = t;
    log.printedAt = null;
    log.readAt = null;
    friend.phase = 'away';
    fire('line');
    counter.pulse();
    // the lamp must be lit once the pair has changed over
    timers.push(sim.after(flag.times.flipTime + us(1), () => {
      watchLamp();
      log.litThroughWait = lamp;
      changed.emit();
    }, 'the lamp, as the telegram comes in'));
    changed.emit();
  });
  line.printed.on(() => changed.emit());

  // ---- your friend ------------------------------------------------------------------------------------------
  const pressRead = () => {
    // reading comes first: the button is pressed because the telegram has been read
    if (log.arrivedAt !== null && log.readAt === null) {
      log.readAt = sim.now;
      friend.phase = 'has read it';
    }
    fire('read');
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
    // the whole telegram is in: it waits on the roll, and (if the flag is wired) a flip-flop holds that it waits
    if (!courier.allSent || line.busy) return;
    log.printedAt = sim.now;
    courier.record('hold', 'machine', 'a flip-flop of two triodes', lampNow() ? '1 bit: a telegram is waiting (the lamp on the desk is lit; the text waits on the teleprinter’s roll)' : 'the text waits on the roll; the flag holds nothing (the lamp is dark)');
    friend.phase = 'away';
    friend.returnsAt = sim.now + FRIEND.away;
    sim.cancel(friendTimer);
    friendTimer = sim.after(FRIEND.away, () => readNow(), 'your friend comes back to the desk');
    changed.emit();
  };
  line.done.on(() => {
    // the last characters may still be on the line
    const wait = (): void => {
      if (line.busy) timers.push(sim.after(sec(0.2), wait, 'the last characters print'));
      else finished();
    };
    wait();
  });

  // ---- the Wire lens ------------------------------------------------------------------------------------------
  wire.span = sec(3);
  line.bindWire(wire);
  const pulseTrack = (id: string, label: string, color: string) => wire.track({ id, label, kind: 'digital', high: 'pulse', low: '', color });
  const setT = pulseTrack('set', 'Flag: SET pulse (A’s grid)', '#ffb347');
  const resetT = pulseTrack('reset', 'Flag: RESET pulse (B’s grid)', '#ffb347');
  const showPulse = (t: WireTrack) => {
    t.push(1);
    sim.after(flag.times.pulseWidth, () => t.push(0), 'the pulse ends');
  };
  flag.pulsed.on((p) => showPulse(p.input === 'set' ? setT : p.input === 'reset' ? resetT : setT));
  wire.track({ id: 'flag', label: 'Flag: the bit (1 = tube B conducts)', kind: 'digital', high: '1', low: '0', color: '#7ee081' }).bind(flag.q);
  const plateA = wire.track({ id: 'plate-a', label: 'Flag: plate A', kind: 'analog', unit: 'V', min: 0, max: 260, color: '#9d7bff' });
  const plateB = wire.track({ id: 'plate-b', label: 'Flag: plate B', kind: 'analog', unit: 'V', min: 0, max: 260, color: '#6fd3ff' });
  const pushPlates = () => {
    plateA.push(Math.round(flag.plateVolts(0)));
    plateB.push(Math.round(flag.plateVolts(1)));
  };
  pushPlates();
  // the plates swing across the change-over: drawn from the pulse to its end
  flag.pulsed.on(() => sim.after(flag.times.flipTime, pushPlates, 'the plates have swung'));
  const countT = pulseTrack('count', 'Counter: pulse in', '#ffb347');
  const counterT = counter.stages.map((st, i) => wire.track({ id: `q${i}`, label: `Counter: ${1 << i}s`, kind: 'digital', high: '1', low: '0', color: '#7ee081' }));
  counter.stages.forEach((st, i) => counterT[i].bind(st.q));
  counter.stages[0].pulsed.on(() => showPulse(countT));
  const gateA = wire.track({ id: 'gate-a', label: 'Gate: switch A', kind: 'digital', high: '1', low: '0', color: '#ffb347' });
  const gateB = wire.track({ id: 'gate-b', label: 'Gate: switch B', kind: 'digital', high: '1', low: '0', color: '#ffb347' });
  gateA.bind(faces.inputs[0]);
  gateB.bind(faces.inputs[1]);
  wire.track({ id: 'out-relay', label: 'Gate out: relays', kind: 'digital', high: '1', low: '0', color: '#e3c06b' }).bind(faces.outs.relay);
  wire.track({ id: 'out-tube', label: 'Gate out: tubes', kind: 'digital', high: '1', low: '0', color: '#6fd3ff' }).bind(faces.outs.tube);
  wire.track({ id: 'out-symbol', label: 'Gate out: the rule', kind: 'digital', high: '1', low: '0', color: '#b8b8b8' }).bind(faces.outs.symbol);

  // ---- the Paper lens -------------------------------------------------------------------------------------------
  paper.define('Every pulse into the flip-flops', [
    { key: 'what', label: 'Pulse', hint: 'which input, and where it came from', predict: false },
    { key: 'q', label: 'Flag', hint: 'the bit the flag holds after it: 1 while tube B conducts' },
    { key: 'lamp', label: 'Lamp', hint: 'the message-waiting lamp: the neon across the wired tube’s plate resistor' },
    { key: 'bits', label: 'Counter 8 4 2 1', hint: 'the four counter stages, most significant first' },
    { key: 'n', label: '=', hint: 'the count' },
    { key: 'took', label: 'Changed over in', hint: 'from the pulse to the last tube changing over', predict: false },
  ]);
  const bits = () => counter.stages.map((s) => s.value).reverse().join(' ');
  const source = (input: FlipFlopInput) => (input === 'set' ? wiring.set : input === 'reset' ? wiring.reset : 'none');
  let pendingButton: FlipFlopInput | null = null;
  flag.pulsed.on((p) => {
    const by = pendingButton === p.input ? 'the bench button' : source(p.input) === 'line' ? 'the line' : source(p.input) === 'read' ? 'READ' : 'the bench button';
    const before = flag.value;
    sim.after(flag.times.flipTime + us(0.5), () => {
      paper.row({
        what: `${p.input.toUpperCase()} (from ${by})`,
        q: flag.value,
        lamp: lampNow() ? 'lit' : 'dark',
        bits: bits(),
        n: counter.value,
        took: flag.value !== before ? `${flag.times.flipTime} µs` : 'no change',
      });
      changed.emit();
    }, 'the paper row');
  });
  counter.counted.on((e) => {
    paper.row({ what: `COUNT${e.wrapped ? ' (wraps round)' : ''}`, q: flag.value, lamp: lampNow() ? 'lit' : 'dark', bits: bits(), n: e.value, took: `${(e.t - e.t0).toFixed(1)} µs` });
    changed.emit();
  });
  for (const ev of [faces.changed, demo.changed]) ev.on(() => changed.emit());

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

  return {
    adapter,
    demo,
    flag,
    counter,
    faces,
    line,
    wiring,
    log,
    friend,
    changed,
    get lampOn() {
      return lampNow();
    },
    setWiring(w) {
      Object.assign(wiring, w);
      watchLamp();
      changed.emit();
    },
    pressRead,
    readNow,
    pulse(input) {
      pendingButton = input;
      if (input === 'set') flag.set();
      else if (input === 'reset') flag.reset();
      else flag.trigger();
      pendingButton = null;
    },
    count() {
      counter.pulse();
    },
    clearCounter() {
      counter.clear();
    },
    state() {
      return {
        'opened tube': `${demo.gridVolts.toFixed(1)} V on the grid, ${(demo.tube.plateCurrent * 1000).toFixed(2)} mA`,
        flag: `${flag.value} (tube ${flag.conductingSide ? 'B' : 'A'} conducts)`,
        lamp: lampNow() ? 'lit' : 'dark',
        wiring: `SET ← ${wiring.set}, RESET ← ${wiring.reset}, lamp on tube ${wiring.lamp ? 'B' : 'A'}`,
        counter: `${counter.value} (${bits().replace(/ /g, '')})`,
        gate: `${faces.kind}: relays ${+faces.outs.relay.value}, tubes ${+faces.outs.tube.value}, rule ${+faces.outs.symbol.value}`,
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
      faces.dispose();
      counter.dispose();
      flag.dispose();
      demo.dispose();
      changed.clear();
    },
  };
}

/**
 * E2 · memory technologies: the same 32 words held four ways on one bench.
 *
 *  v1  a mercury delay line (one EDSAC tank: 32 words of 17 digits)
 *  v2  a Williams tube (the Baby's store tube: 32 lines of 32 digits)
 *  v3  a magnetic drum (the Ferranti Mark 1's: one page, 32 words of 40 digits, on a track)
 *  v4  magnetic core (Whirlwind's: 16 planes of 16 × 16; the words are 0–31)
 *
 * All four are live (src/parts/memory), so the side-by-side can read the same
 * word from each and show what it cost; the version picks the one in front,
 * the one the message is written to, and the one the Wire lens watches.
 *
 * The core stack has its buffer register: Whirlwind's parity register, 16
 * flip-flops (the carried part, born at D5; src/parts/flip-flop's register).
 * A read clears it, the sense pulses set it, the word goes to the CPU from it
 * and the write-back is driven from its 0 digits; a write reads the new word
 * into it first. The other three kept their words in their own medium: EDSAC's
 * registers were short mercury tanks, the Baby's accumulator and control
 * Williams tubes, and the Ferranti drum's pages went straight to its tubes.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { ita2Decoder } from '../../codes/ita2';
import { Emitter } from '../../core/emitter';
import { ms, us, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { FlipFlopRegister } from '../../parts/flip-flop/register';
import { CORE_STEPS, CoreStack, MagneticDrum, MercuryDelayLine, WilliamsStore, type MemoryAccess, type MemoryKind, type WordStoreModel } from '../../parts/memory';
import { trimWire } from '../../systems/cpu/trace';
import { codeOf, decodeCodes, messageUnits } from '../e1/common';

export type E2Version = 'v1' | 'v2' | 'v3' | 'v4';
export const KIND_OF: Record<E2Version, MemoryKind> = { v1: 'delay-line', v2: 'williams', v3: 'drum', v4: 'core' };
export const KINDS: MemoryKind[] = ['delay-line', 'williams', 'drum', 'core'];
export const WORDS = 32;

export function versionOf(v: string | null): E2Version {
  return v === 'v2' || v === 'v3' || v === 'v4' ? v : 'v1';
}

/**
 * The buffer register's flip-flops, timed as Whirlwind's: its pulses lasted
 * 0.1 µs (Report R-221, 1954: "pulse duration is 0.1 µsec"), and its
 * arithmetic shifted at 2 Mc, a pulse every half microsecond, so its
 * flip-flops answered within that (the resolving time). The change-over of
 * 0.2 µs inside it is assumed.
 */
export const BUFFER_TIMES = { flipTime: us(0.2), resolvingTime: us(0.5), pulseWidth: us(0.1) };
/** The buffer register's digit shown opened, as two triodes on the solver (the others work by their rule). */
export const OPENED_DIGIT = 0;

/** The side-by-side: real figures for each memory, and what this bench measured. */
export interface ComparisonRow {
  kind: MemoryKind;
  name: string;
  /** The real unit the bench copies. */
  unit: string;
  /** Digits in that unit, and what that holds. */
  bits: number;
  size: string;
  /** Average and longest wait plus transfer for one word, µs (real figures). */
  avgUs: number;
  worstUs: number;
  access: string;
  /** The last access measured on this bench (wait + transfer), µs, or null. */
  measuredUs: number | null;
  /** The wait depends on where the word is (it must come round): delay line and drum; not the Williams tube or core. */
  comesRound: boolean;
  /** Keeps its bits with the power off. */
  keeps: boolean;
  cost: string;
}

export interface PowerCut {
  at: Time;
  /** When the power came back, or null if still off. */
  back: Time | null;
  /** Words each memory still held correctly when the power came back. */
  kept: Partial<Record<MemoryKind, number>>;
}

export interface E2Model extends StationModel {
  readonly version: E2Version;
  readonly kind: MemoryKind;
  readonly memories: Record<MemoryKind, WordStoreModel>;
  readonly delayLine: MercuryDelayLine;
  readonly williams: WilliamsStore;
  readonly drum: MagneticDrum;
  readonly core: CoreStack;
  /** The core stack's buffer register: 16 flip-flops between the sense wires and the inhibit wires (Whirlwind's parity register). */
  readonly buffer: FlipFlopRegister;
  /** The memory this version is about. */
  readonly current: WordStoreModel;
  /** The 32 words as last written (what each memory should hold). */
  readonly words: number[];
  readonly changed: Emitter<void>;
  /** The latest access on each memory. */
  readonly last: Partial<Record<MemoryKind, MemoryAccess>>;
  powered: boolean;
  readonly cuts: PowerCut[];
  /** The word a reader last asked for (shown on every memory). */
  wanted: number | null;
  read(addr: number, kind?: MemoryKind, done?: (a: MemoryAccess) => void): void;
  write(addr: number, value: number, kind?: MemoryKind, done?: (a: MemoryAccess) => void): void;
  /** The same read on all four at once. */
  readAll(addr: number): void;
  powerOff(): void;
  powerOn(): void;
  /** Cut the power for `us`, then put it back. */
  powerCut(us: Time): void;
  /** Write text's letters (teleprinter codes) into words 0…, on the current memory. */
  writeText(text: string, done?: () => void): void;
  /** Read words 0…n−1 back from the current memory and decode them. */
  readBack(n: number, done: (text: string, codes: number[]) => void): void;
  comparison(): ComparisonRow[];
  /** Words this memory holds that match what was written. */
  intact(kind: MemoryKind): number;
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'machine', // the CPU turns each letter into its five-digit code
  send: 'machine', // and writes it into a word of the memory
  carry: 'none',
  route: 'none',
  hold: 'machine', // the memory: sound, charge, magnetism
  deliver: 'machine', // read back out to the CPU (waiting for it to come round, on the delay line and drum)
  decode: 'machine', // codes back to letters
  understand: 'person',
  reply: 'none',
};

const TITLES: Record<MemoryKind, string> = {
  'delay-line': 'mercury delay line',
  williams: 'Williams tube',
  drum: 'drum',
  core: 'core',
};

export function createE2(ctx: ModelContext): E2Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const kind = KIND_OF[version];
  sim.calendar = { year: kind === 'core' ? 1953 : kind === 'drum' ? 1951 : kind === 'williams' ? 1948 : 1949, month: 8, day: 8 };
  const delayLine = new MercuryDelayLine(sim);
  const williams = new WilliamsStore(sim);
  const drum = new MagneticDrum(sim);
  const core = new CoreStack(sim);
  // the core's buffer register: the sense pulses set it, the write-back is driven from it
  const buffer = new FlipFlopRegister(sim, { bits: core.bits, name: 'the buffer register', times: BUFFER_TIMES, opened: [OPENED_DIGIT] });
  core.buffer = buffer;
  const memories: Record<MemoryKind, WordStoreModel> = { 'delay-line': delayLine, williams, drum, core };
  const current = memories[kind];
  const changed = new Emitter<void>();
  for (const m of [delayLine, williams, drum, core]) m.changed.on(() => changed.emit());

  // the same 32 words in all four: the message's letters as teleprinter codes
  const words = new Array<number>(WORDS).fill(0);
  const initial = messageUnits(courier.message?.text ?? 'THE SAME WORDS HELD FOUR WAYS').map(codeOf).slice(0, WORDS);
  initial.forEach((c, i) => (words[i] = c));
  delayLine.fill(words);
  williams.fill(words);
  drum.fill(words);
  core.fill(words);

  const last: Partial<Record<MemoryKind, MemoryAccess>> = {};

  // --- Paper: one row per access ---------------------------------------------------------------------
  paper.define(`The ${TITLES[kind]}: one row per access`, [
    { key: 'mem', label: 'memory', predict: false },
    { key: 'op', label: 'op' },
    { key: 'word', label: 'word' },
    { key: 'value', label: 'value' },
    // the core's buffer register: its 16 flip-flops after the access, the most significant digit first
    ...(kind === 'core' ? [{ key: 'reg', label: 'buffer register', hint: 'The 16 flip-flops between the sense wires and the inhibit wires after the access, digit 15 first' }] : []),
    { key: 'wait', label: 'waited', hint: 'From the request to the word being there to read, µs' },
    { key: 'took', label: 'took', hint: 'From the request to the end of the access, µs' },
    { key: 'note', label: 'what happened', predict: false },
  ]);
  const fmtUs = (t: Time) => (t >= 1000 ? `${(t / 1000).toFixed(2)} ms` : `${t.toFixed(1)} µs`);
  const record = (k: MemoryKind, a: MemoryAccess) => {
    last[k] = a;
    const reg = kind === 'core' ? { reg: k === 'core' ? buffer.binary() : '—' } : {};
    paper.row({ mem: TITLES[k], op: a.op, word: a.addr, value: a.value, ...reg, wait: fmtUs(a.wait), took: fmtUs(a.doneAt - a.requestedAt), note: a.note });
    changed.emit();
  };
  for (const k of KINDS) memories[k].accessed.on((a) => record(k, a));

  // --- Wire: the medium of the version's memory ------------------------------------------------------
  let trims = 0;
  const trim = () => {
    if (++trims % 50 === 0) trimWire(wire);
  };
  if (kind === 'delay-line') {
    wire.span = ms(2.4);
    const out = wire.track({ id: 'out', label: 'Far crystal (pulses out)', kind: 'digital', high: '1', low: '0' });
    out.push(0, 0);
    // record the pulses that pass the far crystal from a request to the end of its access: the wait shows as the words going by
    delayLine.accessed.on((a) => {
      pulseTrain(out, delayLine, a.requestedAt, a.doneAt);
      out.mark(a.startedAt, a.doneAt, `word ${a.addr}`, 1, '#ffc861');
      out.mark(a.requestedAt, a.startedAt, `waiting ${fmtUs(a.wait)}`, 2);
      trim();
    });
  } else if (kind === 'williams') {
    wire.span = ms(1.5);
    const beats = wire.track({ id: 'beats', label: 'Beats', kind: 'digital', high: 'action', low: 'scan' });
    const pick = wire.track({ id: 'pickup', label: 'Pick-up plate', kind: 'digital', high: 'dash 1', low: 'dot 0' });
    beats.push(0, 0);
    pick.push(0, 0);
    williams.accessed.on((a) => {
      const b = williams.beat;
      for (let t = Math.floor(a.requestedAt / b) * b; t < a.doneAt; t += b) {
        const action = Math.round(t / b) % 2 === 1;
        beats.push(action ? 1 : 0, t);
        beats.mark(t, t + b, action ? 'action' : `scan line ${williams.scanLine(t)}`, 0);
      }
      beats.push(0, a.doneAt);
      const d = williams.spec.digitUs;
      let lastV = -1;
      for (let k = 0; k < williams.bits; k++) {
        const v = Math.floor(a.value / 2 ** k) % 2;
        if (v !== lastV) pick.push(v, a.startedAt + k * d);
        lastV = v;
      }
      pick.push(0, a.startedAt + williams.bits * d);
      pick.mark(a.startedAt, a.doneAt, `line ${a.addr}`, 1, '#ffc861');
      trim();
    });
  } else if (kind === 'drum') {
    wire.span = ms(40);
    const head = wire.track({ id: 'head', label: 'Read head (flux changes)', kind: 'analog', min: -1.2, max: 1.2, unit: 'flux' });
    head.push(0, 0);
    drum.accessed.on((a) => {
      const L = drum.spec.cellsPerTrack;
      const c0 = Math.floor((a.requestedAt - 0) / drum.cell);
      const c1 = Math.ceil(a.doneAt / drum.cell);
      for (let c = c0; c <= c1; c++) {
        const cell = ((c % L) + L) % L;
        const f = drum.track.fluxChange(cell);
        const t = c * drum.cell;
        if (f !== 0) {
          head.push(f, t);
          head.push(0, t + drum.cell * 0.4);
        }
        if (cell % drum.bits === 0 && cell < drum.words * drum.bits) head.mark(t, t + drum.bits * drum.cell, `w${cell / drum.bits}`, 0);
      }
      head.mark(a.startedAt, a.doneAt, `word ${a.addr}`, 1, '#ffc861');
      head.mark(a.requestedAt, a.startedAt, `waiting ${fmtUs(a.wait)}`, 2);
      trim();
    });
  } else {
    wire.span = 20;
    const x = wire.track({ id: 'x', label: 'X wire (½ current)', kind: 'analog', min: -1.2, max: 1.2, unit: '½I' });
    const y = wire.track({ id: 'y', label: 'Y wire (½ current)', kind: 'analog', min: -1.2, max: 1.2, unit: '½I' });
    const inh = wire.track({ id: 'inhibit', label: 'Inhibit (planes at 0)', kind: 'digital', high: 'on', low: '' });
    const sense = wire.track({ id: 'sense', label: 'Sense wires', kind: 'digital', high: 'pulse', low: '' });
    const reg = wire.track({ id: 'buffer', label: 'Buffer register (clear, set)', kind: 'digital', high: 'pulse', low: '' });
    for (const t of [x, y, inh, sense, reg]) t.push(0, 0);
    // the buffer register's lines: the clear as the read currents go on, the strobed sense pulses setting its digits
    buffer.pulsed.on((p) => {
      reg.push(1, p.t);
      reg.push(0, p.t + BUFFER_TIMES.pulseWidth);
      reg.mark(p.t, p.t + 1, p.line === 'clear' ? 'clear' : `set ${p.digits.join(' ')}`, 0);
    });
    core.step.on(({ name, cycle, t }) => {
      const S = CORE_STEPS;
      if (name === 'readOn') {
        x.push(-1, t);
        y.push(-1, t);
        x.mark(t, t + S.readOff, cycle.op === 'read' ? 'read: toward 0' : 'clear: toward 0', 0);
      } else if (name === 'senseAt') {
        const ones = Array.from({ length: core.bits }, (_, p) => p).filter((p) => core.sensed(p));
        sense.push(ones.length ? 1 : 0, t - S.senseAt + 0.2);
        sense.push(0, t + 0.6);
        sense.mark(t - S.senseAt + 0.2, t + 0.6, ones.length ? `planes ${ones.join(' ')}` : 'none', 0);
      } else if (name === 'readOff') {
        x.push(0, t);
        y.push(0, t);
      } else if (name === 'writeOn') {
        x.push(1, t);
        y.push(1, t);
        x.mark(t, t + S.writeOff - S.writeOn, 'write back: toward 1', 0);
        const zeros = core.bits - Array.from({ length: core.bits }, (_, p) => Math.floor(cycle.rewrite / 2 ** p) % 2).reduce((s, v) => s + v, 0);
        inh.push(zeros ? 1 : 0, t);
        inh.mark(t, t + S.writeOff - S.writeOn, `${zeros} planes`, 0);
      } else if (name === 'writeOff') {
        x.push(0, t);
        y.push(0, t);
        inh.push(0, t);
      } else if (name === 'end') {
        x.mark(cycle.t0, t, `word ${cycle.addr}: ${cycle.found}`, 1, '#ffc861');
        trim();
      }
    });
  }

  // --- power ---------------------------------------------------------------------------------------
  const cuts: PowerCut[] = [];
  const powerOff = () => {
    if (!model.powered) return;
    model.powered = false;
    for (const m of Object.values(memories)) m.powerOff();
    buffer.powerOff(); // its tubes go out: the flip-flops hold nothing
    cuts.push({ at: sim.now, back: null, kept: {} });
    changed.emit();
  };
  const powerOn = () => {
    if (model.powered) return;
    for (const m of Object.values(memories)) m.powerOn();
    buffer.powerOn(); // each flip-flop comes up one way or the other; the next read clears them
    model.powered = true;
    const c = cuts[cuts.length - 1];
    if (c) {
      c.back = sim.now;
      for (const k of KINDS) c.kept[k] = model.intact(k);
    }
    changed.emit();
  };

  // --- the message ---------------------------------------------------------------------------------
  let carrying = false;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    carrying = true;
    let left = opts.maxChars ?? Infinity;
    const batch = () => {
      const rest = courier.remaining();
      if (!rest || left <= 0) {
        carrying = false;
        return;
      }
      const units = messageUnits(rest);
      const take: typeof units = [];
      let chars = 0;
      for (const u of units) {
        if (take.length >= WORDS) break;
        if (u.char) {
          if (chars >= left) break;
          chars += Array.from(u.char).length;
        }
        take.push(u);
      }
      const codes = take.map(codeOf);
      let i = 0;
      const writeNext = () => {
        if (i >= codes.length) return readNext(0);
        const u = take[i];
        model.write(i, codes[i], kind, () => {
          if (u.char) {
            courier.advance(Array.from(u.char).length);
            left -= Array.from(u.char).length;
          }
          courier.record('encode', 'machine', 'the CPU', take.slice(0, i + 1).map((x) => x.code).join(' '));
          courier.record('send', 'machine', 'the CPU, into the memory', `word ${i} ← ${codes[i]}`);
          courier.record('hold', 'machine', `the ${TITLES[kind]}`, holdForm(kind));
          i++;
          writeNext();
        });
      };
      const dec = ita2Decoder({ shift: 'letters' });
      const readNext = (j: number) => {
        if (j >= codes.length) return batch();
        model.read(j, kind, (a) => {
          const ch = dec.push(a.value & 31);
          if (ch) {
            courier.receive(ch);
            courier.record('deliver', 'machine', `the ${TITLES[kind]}, read back`, a.note);
            courier.record('decode', 'machine', 'the CPU', courier.message?.received ?? '');
            courier.record('understand', 'person', 'your friend', courier.message?.received ?? '');
          }
          readNext(j + 1);
        });
      };
      writeNext();
    };
    batch();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'teleprinter code (ITA2), one letter to a word',
    encode: (text) => messageUnits(text),
    decode: (units) => decodeCodes(units.map(codeOf)),
    carry,
  };

  const model: E2Model = {
    version,
    kind,
    memories,
    delayLine,
    williams,
    drum,
    core,
    buffer,
    current,
    words,
    changed,
    last,
    powered: true,
    cuts,
    wanted: null,
    adapter,
    read(addr, k = kind, done) {
      model.wanted = addr;
      memories[k].read(addr, done);
      changed.emit();
    },
    write(addr, value, k = kind, done) {
      memories[k].write(addr, value, (a) => {
        if (k === kind) words[addr] = value;
        done?.(a);
      });
    },
    readAll(addr) {
      model.wanted = addr;
      for (const k of KINDS) memories[k].read(addr);
      changed.emit();
    },
    powerOff,
    powerOn,
    powerCut(us) {
      powerOff();
      sim.after(us, powerOn, 'the power comes back');
    },
    writeText(text, done) {
      const codes = messageUnits(text).map(codeOf).slice(0, WORDS);
      let i = 0;
      const next = () => {
        if (i >= codes.length) return done?.();
        const at = i;
        model.write(at, codes[at], kind, () => {
          i++;
          next();
        });
      };
      next();
    },
    readBack(n, done) {
      const codes: number[] = [];
      const next = (j: number) => {
        if (j >= n) return done(decodeCodes(codes), codes);
        model.read(j, kind, (a) => {
          codes.push(a.value & 31);
          next(j + 1);
        });
      };
      next(0);
    },
    comparison() {
      return comparisonRows(model);
    },
    intact(k) {
      const m = memories[k];
      let n = 0;
      for (let i = 0; i < WORDS; i++) if ((m.peek(i) ?? -1) === words[i]) n++;
      return n;
    },
    state() {
      return {
        version,
        memory: TITLES[kind],
        powered: model.powered,
        busy: current.busy,
        wanted: model.wanted,
        lastWait: last[kind]?.wait ?? null,
        cuts: cuts.length,
        intact: model.intact(kind),
        ...(kind === 'core' ? { buffer: buffer.binary() } : {}),
      };
    },
    dispose() {
      for (const m of Object.values(memories)) m.dispose();
      buffer.dispose();
      changed.clear();
    },
  };
  return model;
}

function holdForm(k: MemoryKind): string {
  return k === 'delay-line'
    ? 'pulses of sound going round a tube of mercury'
    : k === 'williams'
      ? 'dots and dashes of charge on a tube’s face'
      : k === 'drum'
        ? 'patches magnetized one way or the other, round a spinning drum'
        : 'ferrite rings magnetized one way or the other';
}

/** The pulses that pass the far crystal between t0 and t1, as a digital train (1 for a pulse). */
function pulseTrain(tr: WireTrack, d: MercuryDelayLine, t0: Time, t1: Time): void {
  const p0 = Math.floor(d.phase(t0));
  const p1 = Math.ceil(d.phase(t1));
  let lastV = -1;
  const base = t0 - (d.phase(t0) - p0) * d.digit;
  for (let p = p0; p <= p1; p++) {
    const k = ((p % d.slots) + d.slots) % d.slots;
    const v = d.slotBit(k);
    const t = base + (p - p0) * d.digit;
    if (v !== lastV) tr.push(v, t);
    lastV = v;
    if (k % d.spec.slotsPerWord === 0) tr.mark(t, t + d.spec.slotsPerWord * d.digit, `w${k / d.spec.slotsPerWord}`, 0);
  }
  tr.push(0, base + (p1 - p0 + 1) * d.digit);
}

function comparisonRows(m: E2Model): ComparisonRow[] {
  const d = m.delayLine;
  const w = m.williams;
  const dr = m.drum;
  const c = m.core;
  const measured = (k: MemoryKind) => {
    const a = m.last[k];
    return a ? a.doneAt - a.requestedAt : null;
  };
  return [
    {
      kind: 'delay-line',
      name: 'Mercury delay line',
      unit: 'one EDSAC tank, 1949',
      bits: d.slots,
      size: `${d.slots} pulse places: 32 words of 17 digits. EDSAC had 16 tanks in 1949 (512 words)`,
      avgUs: d.delay / 2 + d.bits * d.digit,
      worstUs: d.delay + d.bits * d.digit,
      access: `wait for the word to come round: up to ${(d.delay / 1000).toFixed(2)} ms`,
      measuredUs: measured('delay-line'),
      comesRound: true,
      keeps: false,
      cost: 'about a hundredth the cost of storing bits in valves (Hennessy & Patterson)',
    },
    {
      kind: 'williams',
      name: 'Williams tube',
      unit: 'the Baby’s store tube, 1948',
      bits: w.words * w.bits,
      size: '32 lines of 32 digits (1,024 bits) on one tube',
      avgUs: w.beat * 2,
      worstUs: w.beat * 3,
      access: `the beam jumps to any line: the next action beat, then one beat (${(w.beat / 1000).toFixed(2)} ms) to read it. In the Baby the action beats were built into every instruction, so each access took exactly one beat`,
      measuredUs: measured('williams'),
      comesRound: false,
      keeps: false,
      cost: 'cheaper than mercury, and no oven (Lavington)',
    },
    {
      kind: 'drum',
      name: 'Magnetic drum',
      unit: 'the Ferranti Mark 1’s drum, 1951',
      bits: dr.spec.cellsPerTrack * dr.spec.tracks,
      size: `${dr.spec.tracks} tracks of ${dr.spec.cellsPerTrack.toLocaleString('en-GB')} digits (655,360 bits); the bench’s 32 words are half a track`,
      avgUs: dr.spec.revolutionUs / 2 + dr.bits * dr.cell,
      worstUs: dr.spec.revolutionUs + dr.bits * dr.cell,
      access: `wait for the word to come under the head: up to ${(dr.spec.revolutionUs / 1000).toFixed(0)} ms (${Math.round(dr.rpm)} rpm)`,
      measuredUs: measured('drum'),
      comesRound: true,
      keeps: true,
      cost: 'cheap for its size: the backing store',
    },
    {
      kind: 'core',
      name: 'Magnetic core',
      unit: 'Whirlwind, 1953',
      bits: c.spec.x * c.spec.y * c.spec.planes,
      size: 'Whirlwind: 2 banks of 32 × 32 × 17 cores (2,048 words of 16 digits); the bench’s stack 16 × 16 × 16 (256 words)',
      avgUs: c.spec.cycleUs,
      worstUs: c.spec.cycleUs,
      access: `any word in one read-rewrite cycle, ${c.spec.cycleUs} µs (the data out at ${c.spec.dataAtUs} µs)`,
      measuredUs: measured('core'),
      comesRound: false,
      keeps: true,
      cost: 'about $1 a bit at first (Computer History Museum), falling to a cent',
    },
  ];
}


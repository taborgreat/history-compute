/**
 * D3 · The relay adder: Stibitz's Model K (1937). The headless bench: the
 * kitchen-table Model K (two relays, two flashlight bulbs, two tobacco-tin
 * strips), and the 4-bit ripple adder built from the same idea, with real
 * relay timing so the carry ripples from bit to bit; the office's day sheet
 * counted on it, and the operator who sends your telegram on.
 */
import { decodeMorse, encodeMorse } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { BITS, RippleAdder } from './adder';
import { ModelK } from './modelk';
import { CountingOffice, DaySheet } from './office';
import { LineSender } from '../../parts/office';

export interface Addition {
  a: number;
  b: number;
  /** What the lamps showed when the relays came to rest. */
  sum: number;
  /** From the switch to the last relay at rest, ms. */
  settleMs: number;
  /** When each carry relay (C1, C2, C3) and the last carry lamp last moved, ms after the switch (null: no move). */
  carryMs: (number | null)[];
  carries: boolean[];
  at: Time;
}

export interface D3Model extends StationModel {
  readonly adder: RippleAdder;
  readonly modelK: ModelK;
  readonly sheet: DaySheet;
  readonly office: CountingOffice;
  readonly sender: LineSender;
  readonly additions: Addition[];
  readonly changed: Emitter<void>;
  setA(n: number): void;
  setB(n: number): void;
  /** The last addition the adder settled on. */
  readonly last: Addition | null;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it reached the office
  encode: 'person', // the operator keys it in Morse
  send: 'machine', // the key and the office battery
  carry: 'machine', // the line (its far end is off the bench)
  route: 'none', // one line out
  hold: 'person', // the clerk logs it and counts it on the relay adder
  deliver: 'none',
  decode: 'none',
  understand: 'none',
  reply: 'none',
};

const bin = (n: number, w: number) => n.toString(2).padStart(w, '0');

export function createD3(ctx: ModelContext): D3Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 13;
  const adder = new RippleAdder(sim);
  const modelK = new ModelK(sim);
  const sheet = new DaySheet(params.sheet !== 'fresh');
  const sender = new LineSender(sim, courier, { wpm: 15, variant: 'international', volts: 60, lineOhms: 1200, who: 'the operator' });
  const office = new CountingOffice(sim, courier, adder, sheet, sender);
  const changed = new Emitter<void>();
  const additions: Addition[] = [];

  // ---- Wire lens: the carry relays first (the ripple), then the sum lamps, the Model K, the line ------------------------
  wire.span = ms(80);
  const carryTracks: WireTrack[] = adder.carries.map((_, k) => wire.track({ id: `carry-${k + 1}`, label: `Carry relay C${k + 1}`, kind: 'digital', high: 'pulled', low: 'at rest', color: '#ffb347' }));
  adder.carries.forEach((r, k) => carryTracks[k].bind(r.operated));
  const lampTracks: WireTrack[] = Array.from({ length: BITS + 1 }, (_, i) =>
    wire.track({ id: `lamp-${i}`, label: i === BITS ? `Lamp S${i} (the last carry)` : `Lamp S${i} (${1 << i}s)`, kind: 'digital', high: 'lit', low: 'dark', color: '#7ee081' }),
  );
  const pushLamps = () => adder.lamps().forEach((on, i) => lampTracks[i].push(on));
  for (const c of adder.columns) c.circuit.solved.on(pushLamps);
  pushLamps();
  const kSum = wire.track({ id: 'k-sum', label: 'Model K: sum bulb', kind: 'digital', high: 'lit', low: 'dark', color: '#e3c06b' });
  const kCarry = wire.track({ id: 'k-carry', label: 'Model K: carry bulb', kind: 'digital', high: 'lit', low: 'dark', color: '#e3c06b' });
  modelK.circuit.solved.on(() => {
    kSum.push(modelK.sumBulb.brightness > 0.5);
    kCarry.push(modelK.carryBulb.brightness > 0.5);
  });
  sender.bindWire(wire);

  // ---- Paper lens: one row each time the adder comes to rest ------------------------------------------------------------
  paper.define('The adder, each time its relays come to rest', [
    { key: 'a', label: 'A', hint: 'the A switches, as binary (8s 4s 2s 1s)' },
    { key: 'b', label: 'B', hint: 'the B switches, as binary' },
    { key: 'c', label: 'Carries C1 C2 C3 C4', hint: 'the carry out of each column: 1 if that column carried' },
    { key: 's', label: 'Lamps S4…S0', hint: 'the five lamps, most significant first' },
    { key: 'n', label: '=', hint: 'the lamps read as a number' },
    { key: 'ms', label: 'Settled in', hint: 'from the switch to the last relay at rest', predict: false },
  ]);
  let watch: EventHandle | null = null;
  let last: Addition | null = null;
  adder.thrown.on(() => {
    sim.cancel(watch);
    const t0 = adder.ripple.t0;
    const poll = () => {
      if (!adder.settled && sim.now - t0 < ms(800)) {
        watch = sim.after(ms(0.5), poll, 'the relays settle');
        return;
      }
      watch = null;
      const lampsNow = adder.lamps();
      const carries = adder.carryStates();
      const add: Addition = {
        a: adder.a,
        b: adder.b,
        sum: adder.value(),
        settleMs: (sim.now - t0) / 1000,
        carryMs: adder.ripple.carries.map((t) => (t === null ? null : (t - t0) / 1000)),
        carries,
        at: sim.now,
      };
      additions.push(add);
      if (additions.length > 500) additions.splice(0, additions.length - 500);
      last = add;
      paper.row({
        a: bin(add.a, 4),
        b: bin(add.b, 4),
        c: carries.map((c) => (c ? 1 : 0)).join(' '),
        s: [...lampsNow].reverse().map((x) => (x ? 1 : 0)).join(''),
        n: add.sum,
        ms: `${add.settleMs.toFixed(1)} ms`,
      });
      sheet.offer(add.a, add.b, add.sum, add.settleMs, sim.now, office.clerkWorking ? 'the clerk' : 'you');
      office.settled();
      changed.emit();
    };
    watch = sim.after(ms(0.5), poll, 'the relays settle');
  });
  sheet.changed.on(() => changed.emit());
  office.changed.on(() => changed.emit());

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Morse (International)',
    encode: (text) => encodeMorse(text, { variant: 'international' }),
    decode: (units) => decodeMorse(units, { variant: 'international' }),
    carry: (opts) => office.handle(opts?.maxChars),
  };

  return {
    adapter,
    adder,
    modelK,
    sheet,
    office,
    sender,
    additions,
    changed,
    get last() {
      return last;
    },
    setA: (n) => adder.set('A', Math.max(0, Math.min(15, Math.round(n)))),
    setB: (n) => adder.set('B', Math.max(0, Math.min(15, Math.round(n)))),
    state() {
      return {
        A: `${adder.a} (${bin(adder.a, 4)})`,
        B: `${adder.b} (${bin(adder.b, 4)})`,
        lamps: `${bin(adder.value(), 5)} = ${adder.value()}`,
        carries: adder.carryStates().map((c) => (c ? 1 : 0)).join(' '),
        'last settle (ms)': last ? +last.settleMs.toFixed(1) : '—',
        'Model K': `${modelK.value().toString(2).padStart(2, '0')}`,
        'day count': sheet.running,
        office: office.phase,
        sent: courier.message?.sent ?? 0,
      };
    },
    dispose() {
      sim.cancel(watch);
      office.dispose();
      sender.dispose();
      adder.dispose();
      modelK.dispose();
      changed.clear();
    },
  };
}

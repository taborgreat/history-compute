/**
 * C2 · Babbage's engines and Lovelace's program: the headless bench.
 *
 *  v1  Difference Engine No. 1: the 1832 demonstration piece (three columns of six figures; a person copies the table)
 *  v2  Difference Engine No. 2: designed 1847–49, built by the Science Museum in 1991 (eight columns of 31; it prints)
 *  v3  the Analytical Engine (from 1834): store, mill and punched cards, running Lovelace's Note G (1843)
 *
 * The message: "The engine can't send. It can compute an answer someone asked
 * for, with no errors, for a person to send." Letters go by post (post.ts);
 * the engine makes the table the answer carries.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type StationAdapter, type Step, type Unit } from '../../contracts/thread';
import { boolSignal } from '../../core/signal';
import { hours, sec } from '../../core/time';
import { AnalyticalEngine, bName, MILL_TIME, type Executed } from './analytical';
import { PRESETS, type Law } from './diff';
import { DE1, DE2, DifferenceEngine, type TableLine } from './engine';
import { AS_PRINTED, LOVELACE_MEANT, type NoteGOptions } from './noteg';
import { Post, type Letter } from './post';

export type C2Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): C2Version {
  return v === 'v1' || v === 'v3' ? v : v === 'v2' ? 'v2' : 'v1';
}

const DOES: Record<Step, Doer> = Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>;

export interface C2Model extends StationModel {
  readonly version: C2Version;
  /** The Difference Engine on the bench (No. 2 in v2; No. 1's demonstration piece in v1 and v3). */
  readonly de: DifferenceEngine;
  /** The Analytical Engine (v3). */
  readonly ae: AnalyticalEngine | null;
  readonly focus: 'de' | 'ae';
  readonly post: Post;
  /** The table set up now (its label) and the presets that fit this engine. */
  readonly presets: typeof PRESETS;
  setupPreset(id: string, x0?: number): void;
  setupLaw(f: Law, x0: number, label: string): void;
  /** One turn of the crank; run on for `results` results. */
  crank(): void;
  runResults(results: number, then?: () => void): void;
  stopCranking(): void;
  /** The table so far: printed (No. 2) or written down by the copyist (No. 1). */
  tableLines(): TableLine[];
  /** A letter brings the current message in (missions). */
  letterArrives(agoUs?: number): void;
  readonly questionRead: boolean;
  /** Send the table back by post (the answer to the letter); null if no question came or a letter is being written. */
  sendTable(): Letter | null;
  readonly answerLetter: Letter | null;
  readonly answerRead: Letter | null;
  /** v3: run Lovelace's program for B_{2n−1} (n = 4 by default), or every number from B1 up. */
  aeLoad(n: number): void;
  aeOptions(o: Partial<NoteGOptions>): void;
  aeStep(): void;
  aeRun(successiveTo?: number): void;
  aeStop(): void;
}

export function createC2(ctx: ModelContext): C2Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  sim.calendar ??= version === 'v1' ? { year: 1833, month: 6, day: 12 } : version === 'v2' ? { year: 1849, month: 6, day: 12 } : { year: 1843, month: 9, day: 1 };
  sim.clockStart ??= 10;

  // v3 is set in 1843: the engine in the room is No. 1's demonstration piece (No. 2 was designed from 1847)
  const de = new DifferenceEngine(sim, version === 'v2' ? DE2 : DE1);
  const ae = version === 'v3' ? new AnalyticalEngine(sim, params.asPrinted ? AS_PRINTED : LOVELACE_MEANT) : null;
  const focus = ae ? 'ae' : 'de';
  const post = new Post(
    sim,
    courier,
    version === 'v1'
      ? { here: 'London', there: 'Birmingham', km: 190, by: 'coach', how: 'by the mail coach' }
      : { here: 'London', there: 'Birmingham', km: 180, by: 'train', how: 'by the railway mail' },
  );
  post.bindWire(wire);

  let questionRead = false;
  let answerLetter: Letter | null = null;
  let answerRead: Letter | null = null;
  post.read.on((l) => {
    if (l.dir === 'in') questionRead = true;
    if (l === answerLetter) answerRead = l;
  });

  const presets = PRESETS.filter((p) => p.degree < de.design.columns);
  const setupPreset = (id: string, x0?: number) => {
    const p = PRESETS.find((q) => q.id === id) ?? PRESETS[0];
    de.setup(p.f, x0 ?? p.x0, p.label);
  };
  setupPreset(typeof params.preset === 'string' ? (params.preset as string) : 'euler');

  // ---- Paper and Wire ---------------------------------------------------------------------------------
  if (focus === 'de') {
    const cols = Math.min(de.design.columns, 4);
    paper.define('The method of differences: a row per result', [
      { key: 'n', label: 'Line', predict: false },
      { key: 'x', label: 'x', predict: false },
      { key: 't', label: 'Table', hint: 'The last value plus the first difference' },
      ...Array.from({ length: cols - 1 }, (_, j) => ({ key: `d${j + 1}`, label: `Difference ${j + 1}`, hint: j === cols - 2 ? 'Constant for this table' : `The last plus difference ${j + 2}` })),
      { key: 'carries', label: 'Carries made', predict: false },
    ]);
    wire.span = sec(14);
    const turning = boolSignal(sim, 'crank turning');
    const carrying = boolSignal(sim, 'carriage');
    const printing = boolSignal(sim, 'printing');
    const turnTrack = wire.track({ id: 'crank', label: 'Crank', high: 'turning', low: 'still' });
    turnTrack.bind(turning);
    const carryTrack = wire.track({ id: 'carriage', label: 'Carriage of tens', high: 'sweeping', low: 'locked' });
    carryTrack.bind(carrying);
    const printTrack = wire.track({ id: 'printer', label: de.design.printer ? 'Printer' : 'The copyist writes', high: 'printing', low: '' });
    printTrack.bind(printing);
    const WORK = de.design.columns > 3 ? ['add odd → even', 'carry even', 'add even → odd · print', 'carry odd'] : ['add D1 → T', 'carry T', `add D2 → D1 · ${de.design.printer ? 'print' : 'copy'}`, 'carry D1'];
    let lastCarries = 0;
    de.changed.on(() => turning.set(de.busy));
    de.turned.on(({ phase, t }) => {
      turnTrack.mark(t - de.turnUs, t, WORK[phase], 0);
      if (phase === 1 || phase === 3) carrying.set(false);
    });
    de.columns.forEach((c, j) =>
      c.carried.on((ev) => {
        carrying.set(true);
        if (ev.to >= 0) carryTrack.mark(ev.t0, ev.t1, `${j === 0 ? 'T' : 'D' + j} ↑${ev.to}`, 0);
      }),
    );
    de.printed.on((l) => {
      printing.set(true);
      printTrack.mark(l.t, Math.max(l.t + sec(0.6), l.writtenAt), l.value.toString(), 1);
      sim.after(sec(0.6), () => printing.set(false));
    });
    de.cycled.on(({ n }) => {
      const cs = de.carryStats();
      const row: Record<string, string> = { n: String(n), x: de.table ? String(de.table.x0 + BigInt(n) - 1n) : '', t: de.value(0).toString(), carries: String(cs.carries - lastCarries) };
      lastCarries = cs.carries;
      for (let j = 1; j < cols; j++) row[`d${j}`] = de.value(j).toString();
      paper.row(row);
    });
  } else if (ae) {
    paper.define('Lovelace’s table as the engine runs it: a row per operation', [
      { key: 'k', label: 'Step', predict: false },
      { key: 'n', label: 'Card', hint: 'Her number for the operation', predict: false },
      { key: 'op', label: 'Op', predict: false },
      { key: 'acted', label: 'Variables acted upon', predict: false },
      { key: 'result', label: 'Result', hint: 'An exact fraction (the engine would hold it as a decimal)' },
      { key: 'to', label: 'Receiving', predict: false },
      { key: 'emptied', label: 'Emptied', predict: false },
      { key: 'then', label: 'Then', predict: false },
    ]);
    wire.span = sec(90);
    const cardSig = boolSignal(sim, 'operation card');
    const millSig = boolSignal(sim, 'mill working');
    const opTrack = wire.track({ id: 'op-cards', label: 'Operation cards', high: 'read', low: '' });
    opTrack.bind(cardSig);
    const millTrack = wire.track({ id: 'mill', label: 'Mill', high: 'working', low: 'idle' });
    millTrack.bind(millSig);
    const varTrack = wire.track({ id: 'var-cards', label: 'Variable cards', high: 'read', low: '' });
    const varSig = boolSignal(sim, 'variable card');
    varTrack.bind(varSig);
    ae.opReader.sensed.on(() => {
      cardSig.set(true);
      sim.after(sec(0.05), () => cardSig.set(false));
    });
    ae.varReader.sensed.on(() => {
      varSig.set(true);
      sim.after(sec(0.05), () => varSig.set(false));
    });
    ae.changed.on(() => millSig.set(ae.mill.stage === 'working'));
    ae.executed.on((e: Executed) => {
      opTrack.mark(e.t0, e.t1, `${e.n} ${e.op}`, 0);
      millTrack.mark(e.t0, e.t1, `V${e.a} ${e.op} V${e.b} = ${e.result}`, 1);
      varTrack.mark(e.t0, e.t1, `V${e.a}, V${e.b} → V${e.recv.join(', V')}`, 0);
      paper.row({ k: e.k, n: e.n + (e.pass > 0 && e.n >= 13 && e.n <= 23 ? ` (pass ${e.pass + 1})` : ''), op: e.op, acted: `V${e.a} = ${e.av}, V${e.b} = ${e.bv}`, result: e.result.toString(), to: `V${e.recv.join(', V')}`, emptied: e.zeroed.length ? e.zeroed.map((z) => `V${z}`).join(', ') : '', then: e.then ?? '' });
    });
  }

  // ---- the message: by post -----------------------------------------------------------------------
  const tableLines = () => (de.design.printer ? de.lines : de.lines.filter((l) => l.writtenAt <= sim.now));
  const tableAnswer = (): string => {
    if (ae && ae.results.length) {
      const r = ae.results[ae.results.length - 1];
      return `By Lovelace's table, ${bName(r.n)} = ${r.value} (computed in ${ae.log.length} operations of the Analytical Engine).`;
    }
    const lines = tableLines();
    const label = de.table?.label ?? 'the table';
    return `The table of ${label}, from the engine: ${lines.map((l) => `${l.x}: ${l.value}`).join('; ')}.`;
  };

  const encode = (text: string): Unit[] => Array.from(text).map((ch) => ({ char: ch, code: ch, kind: 'char' as const }));
  const adapter: StationAdapter = {
    does: DOES,
    code: 'English, written in ink; numbers in figures',
    encode,
    decode: (units) => units.map((u) => u.char).join(''),
    carry(opts = {}) {
      post.send({ maxChars: opts.maxChars });
    },
  };

  const crankStats = () => {
    const cs = de.carryStats();
    return { turns: de.turns, results: de.results, carries: cs.carries, 'longest ripple': cs.longest, 'carried off the top': cs.overflows };
  };

  return {
    version,
    de,
    ae,
    focus,
    post,
    presets,
    setupPreset,
    setupLaw: (f, x0, label) => de.setup(f, x0, label),
    crank: () => void de.turn(),
    runResults: (n, then) => de.run(n, then),
    stopCranking: () => de.stop(),
    tableLines,
    letterArrives(ago = hours(20)) {
      post.receive(ago);
    },
    get questionRead() {
      return questionRead;
    },
    sendTable() {
      if (answerLetter) return null;
      if (!questionRead) return post.send();
      const l = post.answer(tableAnswer());
      if (l) answerLetter = l;
      return l;
    },
    get answerLetter() {
      return answerLetter;
    },
    get answerRead() {
      return answerRead;
    },
    aeLoad: (n) => ae?.load(n),
    aeOptions: (o) => ae?.setOptions(o),
    aeStep: () => void ae?.step(),
    aeRun(successiveTo) {
      if (!ae) return;
      ae.continueTo = successiveTo ?? 0;
      ae.run();
    },
    aeStop: () => ae?.stop(),
    adapter,
    state: () => ({
      version,
      engine: de.design.name,
      table: de.table?.label ?? '—',
      'table column': de.value(0).toString(),
      ...Object.fromEntries(de.columns.slice(1, 4).map((_, j) => [`difference ${j + 1}`, de.value(j + 1).toString()])),
      ...crankStats(),
      'lines of the table': tableLines().length,
      ...(ae
        ? {
            'next card': ae.next,
            n: ae.n,
            'operations done': ae.log.length,
            'V24': ae.value(24).toString(),
            'Bernoulli numbers computed': ae.results.map((r) => `${bName(r.n)} = ${r.value}`).join(', ') || '—',
            'mill time (Babbage’s rates)': `${Math.round(ae.tally().time / 1e6)} s`,
          }
        : {}),
      questionRead,
      answerRead: !!answerRead,
      ...post.state(),
    }),
    dispose() {
      de.dispose();
      ae?.dispose();
    },
  };
}

export { MILL_TIME };

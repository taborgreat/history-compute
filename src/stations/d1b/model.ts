/**
 * D1b · Turing's machine (1936): the headless bench.
 *
 * A long paper tape, a rule table, and a clerk who works it by hand (clerk.ts)
 * at a person's pace on the sim clock. The table is text in the five-column
 * form (tm.ts); the examples are binary increment, copying (the message), a
 * 3-state busy beaver, and a universal machine that runs the increment
 * machine from its own tape (utm.ts). The clerk's sheet (the Paper lens) gets
 * one row per step.
 *
 * The message (spec): the clerk writes it on the tape in teleprinter code and
 * copies it, square by square, with the copy table. "Copying is sending."
 */
import { ita2Codec } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { sec, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { Clerk, CLERK_PACE, HAND_PACE } from './clerk';
import { COPY_TABLE, example, EXAMPLES, type ExampleId } from './examples';
import { CopyJob } from './message';
import { compileTable, parseTable, splitSquares, TuringMachine, type CompiledTable, type ParsedTable, type StepRecord } from './tm';
import { UTM_TABLE } from './utm';

/** Who does each of the ten steps on this bench (spec 2.2b). */
export const DOES: Record<Step, Doer> = {
  write: 'none', // the message was written before it came to the tape
  encode: 'person', // the clerk writes it on the tape in teleprinter code, five squares a letter
  send: 'person', // the clerk works the copy table: copying is sending
  carry: 'person', // each square goes along the tape in the clerk's head (his states carry0, carry1)
  route: 'none', // one tape, one place to copy it to
  // the tape holds it: in Turing's picture the paper strip is the machine's only memory
  // (the five things: storage is "the tape"), so it is the machine that holds it here
  hold: 'machine',
  deliver: 'none', // the copy is on the same strip; nobody takes it anywhere
  decode: 'person', // the copy read back into letters with the ITA2 table
  understand: 'none',
  reply: 'none',
};

export type Source = ExampleId | 'custom';

export interface TapeRegion {
  lo: number;
  hi: number;
  label: string;
}

export interface D1bStats {
  /** Steps the clerk has worked on this bench, and on the machine now on the table. */
  steps: number;
  machineSteps: number;
  /** The clerk's time: steps and squares written by hand. */
  clerkTime: Time;
  /** Squares written by hand (the message). */
  handSquares: number;
  /** Letters of the message copied (gone out), and squares copied. */
  letters: number;
  squaresCopied: number;
  squaresInMessage: number;
}

export interface D1bModel extends StationModel {
  readonly clerk: Clerk;
  readonly machine: TuringMachine;
  /** The table as text, as written in the Code lens. */
  readonly source: string;
  readonly parsed: ParsedTable;
  /** The starting tape, as written (see splitSquares). */
  readonly input: string;
  readonly sourceId: Source;
  /** The message on the tape, if the clerk has written it there. */
  readonly job: CopyJob | null;
  /** The last step worked. */
  readonly lastStep: StepRecord | null;
  /** Fires when the table, the tape or the machine is replaced, or the clerk stops. */
  readonly changed: Emitter<void>;
  /** Fires after every step. */
  readonly stepped: Emitter<StepRecord>;
  load(id: ExampleId): void;
  /** A new or corrected table. With errors the clerk keeps the old one; without, he uses it from his next step. */
  setTable(text: string): void;
  setInput(text: string): void;
  /** Put the starting tape back, the head on its first square, the start state. */
  reset(): void;
  step(): void;
  run(): void;
  pause(): void;
  /** Seconds a step. */
  setPace(seconds: number): void;
  /** The clerk writes the next characters of the message on the tape (all of it by default). False if there is nothing to write. */
  writeMessage(maxChars?: number, then?: () => void): boolean;
  /** Auto-carry: the copy table, the message written on the tape, and the clerk copies it. */
  copyMessage(maxChars?: number): void;
  regions(): TapeRegion[];
  stats(): D1bStats;
}

/** Drop the oldest entries of a list in one go once it is longer than `over`, keeping the last `keep`. */
function trim(list: unknown[], over: number, keep: number): void {
  if (list.length > over) list.splice(0, list.length - keep);
}

export function createD1b(ctx: ModelContext): D1bModel {
  const { sim, courier, wire, paper, params } = ctx;
  const changed = new Emitter<void>();
  const stepped = new Emitter<StepRecord>();

  let sourceId: Source = 'increment';
  let source = '';
  let parsed: ParsedTable = parseTable('');
  let compiled: CompiledTable | null = null;
  let input = '';
  let job: CopyJob | null = null;
  let lastStep: StepRecord | null = null;

  const pace = typeof params.pace === 'number' ? sec(params.pace) : CLERK_PACE;
  const handPace = typeof params.handPace === 'number' ? sec(params.handPace) : HAND_PACE;
  const clerk = new Clerk(sim, new TuringMachine(compileTable(parseTable('')), []), pace, handPace);

  // ---- the clerk's sheet (Paper lens) and the Wire lens ----------------------------------------------
  const defineSheet = () =>
    paper.define('The clerk’s sheet: one row a step', [
      { key: 'state', label: 'State', hint: 'his state of mind at the start of the step (Turing: the m-configuration)' },
      { key: 'square', label: 'Square', hint: 'the square under his pencil; 0 is where he started' },
      { key: 'read', label: 'Reads', hint: 'the symbol on that square (_ is a blank square)' },
      { key: 'write', label: 'Writes', hint: 'the symbol he writes over it' },
      { key: 'move', label: 'Moves', hint: 'L one square left, R one square right, N not at all' },
      { key: 'next', label: 'Next state', hint: 'the state he is in after the step' },
    ]);
  defineSheet();

  wire.span = Math.round(pace * 24);
  const headTrack: WireTrack = wire.track({ id: 'head', label: 'Square under the pencil', kind: 'analog', unit: 'square', min: -2, max: 12, color: '#ffb347' });
  const stateTrack: WireTrack = wire.track({ id: 'state', label: 'State of mind', kind: 'analog', unit: '', min: 0, max: 4, color: '#6fd3ff' });
  const stateIndex = (s: string) => Math.max(0, compiled?.states.indexOf(s) ?? 0);
  const pushTracks = () => {
    const m = clerk.machine;
    headTrack.push(m.head);
    stateTrack.push(stateIndex(m.state));
    headTrack.def.min = Math.min(headTrack.def.min ?? 0, m.visited.lo - 1);
    headTrack.def.max = Math.max(headTrack.def.max ?? 0, m.visited.hi + 1);
    stateTrack.def.max = Math.max(4, (compiled?.states.length ?? 1) - 1);
  };

  clerk.stepped.on((rec) => {
    lastStep = rec;
    paper.row({ state: rec.state, square: rec.square, read: rec.read, write: rec.write, move: rec.move, next: rec.next });
    const t1 = sim.now;
    const t0 = t1 - clerk.pace;
    headTrack.mark(t0, t1, rec.write, 0);
    if (rec.next !== rec.state) stateTrack.mark(t0, t1, rec.next, 1);
    pushTracks();
    // The universal machine and long copies run to tens of thousands of steps. The
    // recorders drop their oldest entry one at a time once full, which gets slow, so
    // keep this bench's sheet and tracks under their caps by dropping old ones in batches.
    trim(paper.rows, 19_000, 15_000);
    for (const tr of [headTrack, stateTrack]) {
      trim(tr.marks, 19_000, 15_000);
      trim(tr.samples, 48_000, 40_000);
    }
    if (job) onCopyStep();
    stepped.emit(rec);
  });
  clerk.stopped.on(() => {
    if (job) finishJob();
    changed.emit();
  });

  // ---- loading tables and tapes ------------------------------------------------------------------------
  const install = (keepTape: boolean) => {
    if (keepTape) {
      const m = clerk.machine;
      compiled = compileTable(parsed, [...m.tape.symbols(), ...splitSquares(input)]);
      m.setTable(compiled);
    } else {
      compiled = compileTable(parsed, splitSquares(input));
      const m = new TuringMachine(compiled, splitSquares(input));
      clerk.setMachine(m);
      lastStep = null;
      defineSheet();
      pushTracks();
    }
  };

  const setSource = (text: string, id: Source, keepTape: boolean) => {
    source = text;
    sourceId = id;
    parsed = parseTable(text);
    if (!parsed.errors.length && parsed.written.length) install(keepTape);
    changed.emit();
  };

  const load = (id: ExampleId) => {
    const ex = example(id);
    clerk.halt();
    job = null;
    input = ex.input;
    setSource(ex.table, id, false);
  };

  const reset = () => {
    clerk.halt();
    if (job) job.restart();
    const squares = splitSquares(input);
    // a table with errors: the clerk keeps the last good one
    if (!parsed.errors.length && parsed.written.length) compiled = compileTable(parsed, squares);
    clerk.setMachine(new TuringMachine(compiled ?? compileTable(parseTable('')), squares));
    lastStep = null;
    defineSheet();
    pushTracks();
    changed.emit();
  };

  // ---- the message ----------------------------------------------------------------------------------------
  const record = () => {
    const j = job;
    if (!j) return;
    const m = clerk.machine;
    const sent = j.letters.slice(0, j.delivered).map((l) => l.char).join('');
    courier.record('send', 'person', 'the clerk, following the copy table', `${m.steps} steps by hand: ${sent}`);
    courier.record('carry', 'person', 'the clerk, carrying each square in his head (states carry0 and carry1)', `${j.copied} of ${j.squares.length} squares copied past the #`);
    courier.record('hold', 'machine', 'the tape', `${j.squares.length} squares of teleprinter code and the copy`);
  };

  const onCopyStep = () => {
    const j = job!;
    const done = j.update(clerk.machine.tape);
    if (!done.length) return;
    const same = courier.message?.id === j.messageId;
    for (const d of done) {
      if (!same) continue;
      courier.advance(1);
      if (d.text) courier.receive(d.text);
      headTrack.mark(sim.now - clerk.pace, sim.now, d.letter.char === ' ' ? '␣' : d.letter.char, 2);
    }
    if (same) {
      record();
      const texts = j.readCopy(clerk.machine.tape, j.delivered).join('');
      courier.record('decode', 'person', 'the clerk, reading the copy in ITA2', texts);
    }
  };

  const finishJob = () => {
    const j = job!;
    if (courier.message?.id === j.messageId && j.delivered > 0) record();
  };

  const writeMessage = (maxChars?: number, then?: () => void): boolean => {
    const rest = Array.from(courier.remaining());
    const n = Math.min(maxChars ?? Infinity, rest.length);
    if (n <= 0) return false;
    const j = new CopyJob(rest.slice(0, n), courier.message?.id ?? null);
    job = j;
    input = j.inputText();
    clerk.halt();
    // a fresh, blank tape; the clerk writes the message on it square by square
    compiled = compileTable(parsed, splitSquares(input));
    clerk.setMachine(new TuringMachine(compiled, []));
    lastStep = null;
    defineSheet();
    changed.emit();
    clerk.writeSquares(j.cells(), () => {
      j.written = true;
      courier.record('encode', 'person', 'the clerk, writing it on the tape in teleprinter code', j.form());
      courier.record('hold', 'machine', 'the tape', `${j.squares.length} squares of teleprinter code`);
      changed.emit();
      then?.();
    });
    return true;
  };

  const copyMessage = (maxChars?: number) => {
    if (job && job.written === false && clerk.working) return; // he is writing it now
    if (job && !job.complete && clerk.running) return; // he is copying it now
    if (!courier.remaining()) return;
    clerk.halt();
    setSource(COPY_TABLE, 'copy', false);
    writeMessage(maxChars, () => clerk.start());
  };

  // ---- the adapter ------------------------------------------------------------------------------------------
  const adapter: StationAdapter = {
    does: DOES,
    code: 'ITA2',
    encode: (text) => ita2Codec.encode(text),
    decode: (units) => ita2Codec.decode(units),
    carry: (opts) => copyMessage(opts?.maxChars),
  };

  // ---- start: an example on the table, as asked --------------------------------------------------------
  const first = (typeof params.example === 'string' && EXAMPLES.some((e) => e.id === params.example) ? params.example : 'increment') as ExampleId;
  load(first);
  if (typeof params.input === 'string') {
    input = params.input;
    reset();
  }

  const regions = (): TapeRegion[] => {
    const m = clerk.machine;
    if (job) {
      const j = job;
      return [
        { lo: 0, hi: j.sep - 1, label: 'the message, in teleprinter code' },
        { lo: j.sep + 1, hi: j.sep + Math.max(1, j.squares.length), label: 'the copy' },
      ];
    }
    if (source === UTM_TABLE || sourceId === 'universal') {
      const e = m.tape.extent();
      if (!e) return [];
      const dollars: number[] = [];
      for (let i = e.lo; i <= e.hi && dollars.length < 2; i++) if (m.tape.get(i) === '$') dollars.push(i);
      if (dollars.length < 2) return [];
      let qlo = dollars[0];
      while (qlo - 1 >= e.lo && (m.tape.get(qlo - 1) === 'I' || m.tape.get(qlo - 1) === 'i')) qlo--;
      let thi = dollars[1] + 1;
      while (m.tape.get(thi + 1) !== '_') thi++;
      const out: TapeRegion[] = [];
      if (qlo < dollars[0]) out.push({ lo: qlo, hi: dollars[0] - 1, label: 'Q: its state' });
      out.push({ lo: dollars[0] + 1, hi: dollars[1] - 1, label: 'its rule table' }, { lo: dollars[1] + 1, hi: thi, label: 'its tape' });
      return out;
    }
    return [];
  };

  const stats = (): D1bStats => ({
    steps: clerk.workedSteps,
    machineSteps: clerk.machine.steps,
    clerkTime: clerk.workedTime,
    handSquares: clerk.handSquares,
    letters: job?.delivered ?? 0,
    squaresCopied: job?.copied ?? 0,
    squaresInMessage: job?.squares.length ?? 0,
  });

  const state = (): Record<string, unknown> => {
    const m = clerk.machine;
    const r = clerk.rule ?? m.peek();
    return {
      machine: sourceId === 'custom' ? 'your table' : example(sourceId as ExampleId).name,
      state: m.state,
      square: m.head,
      reads: m.tape.get(m.head),
      rule: r ? `${r.state} ${r.read} → ${r.write} ${r.move} ${r.next}` : '—',
      steps: m.steps,
      status: m.status,
      clerk: clerk.phase(),
      'clerk’s pace': `${(clerk.pace / 1e6).toFixed(1)} s a step`,
      'table errors': parsed.errors.length,
      'letters copied': job ? `${job.delivered} of ${job.letters.length}` : '—',
      sent: courier.message?.sent ?? 0,
    };
  };

  return {
    adapter,
    clerk,
    get machine() {
      return clerk.machine;
    },
    get source() {
      return source;
    },
    get parsed() {
      return parsed;
    },
    get input() {
      return input;
    },
    get sourceId() {
      return sourceId;
    },
    get job() {
      return job;
    },
    get lastStep() {
      return lastStep;
    },
    changed,
    stepped,
    load,
    setTable(text) {
      if (text === source) return;
      const ex = EXAMPLES.find((e) => e.table === text);
      setSource(text, ex ? ex.id : 'custom', true);
    },
    setInput(text) {
      if (job && text !== job.inputText()) job = null;
      input = text;
      reset();
    },
    reset,
    step: () => clerk.stepOnce(),
    run: () => clerk.start(),
    pause: () => clerk.pause(),
    setPace(seconds) {
      clerk.pace = sec(Math.max(0.05, seconds));
      wire.span = Math.round(clerk.pace * 24);
      changed.emit();
    },
    writeMessage,
    copyMessage,
    regions,
    stats,
    state,
    dispose() {
      clerk.dispose();
      changed.clear();
      stepped.clear();
    },
  };
}

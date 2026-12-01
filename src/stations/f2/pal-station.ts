/**
 * F2 v2: a two-pass assembler for F1's PDP-8, in the style of PAL III (DEC,
 * 1965), working at the speed of the Teletype it had to use.
 *
 *  - The programmer writes PAL source (names, labels, a loop) and punches it
 *    on tape at the Teletype, off the line.
 *  - Pass 1: the source tape goes through the reader; the assembler counts
 *    locations and notes where each label lands (the symbol table).
 *  - Pass 2: the tape goes through again; each line becomes its number; the
 *    binary is punched on the Teletype's punch (RIM format here).
 *  - Pass 3 (optional): the listing and the symbol table are printed.
 *  - The binary tape is torn off and loaded into the PDP-8 with the RIM
 *    loader toggled in by hand (F1's way), and the program runs.
 *
 * The assembler's own work is done by the bench (src/systems/cpu/machines/
 * pal.ts), not by PAL III's instructions on the simulated PDP-8; everything it
 * reads, punches and prints goes through the real Model 33 at its real speed.
 */
import type { ModelContext } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { PaperTape } from '../../parts/paper-tape/model';
import { PaperSheets } from '../../systems/cpu/trace';
import { assemble, formatSymbolTable, listingLine, wordMap, type PalResult } from '../../systems/cpu/machines/pal';
import { oct, rimFrames, RIM_LOADER, RIM_LOADER_START, teletypeCode, teletypeText, teletypeUnits, type Pdp8 } from '../../systems/cpu/machines/pdp8';
import { LOOP_PAL } from '../../systems/cpu/machines/pdp8-programs';
import { Pdp8Rig, type Pdp8Detail } from '../../systems/cpu/machines/pdp8-rig';
import type { Pdp8Operator } from '../../systems/cpu/machines/pdp8-operator';
import type { Model33 } from '../../systems/terminal/model33';
import { tapeRack } from '../../systems/terminal/tapes';
import { Typist } from '../../systems/terminal/typist';
import type { F2Common } from './common';

export type PalPhase = 'idle' | 'punching source' | 'pass 1' | 'symbol table' | 'pass 2' | 'pass 3' | 'loading' | 'running';

export interface AssemblyLog {
  /** When each part began and ended (µs). */
  spans: { what: string; t0: Time; t1: Time | null }[];
  lines: number;
  words: number;
  symbols: number;
  sourceRows: number;
  binaryRows: number;
}

export interface PalStation extends F2Common {
  readonly kind: 'pal';
  readonly rig: Pdp8Rig;
  readonly m: Pdp8;
  readonly tty: Model33;
  readonly operator: Pdp8Operator;
  readonly typist: Typist;
  /** The source being edited, and the assembler's result for it (assembled at once as you type, to show errors). */
  source: string;
  result: PalResult;
  setSource(text: string): void;
  phase: PalPhase;
  /** The source line the assembler is on (1-based) in a pass, or null. */
  line: number | null;
  readonly log: AssemblyLog;
  /** The source tape (punched from the source) and the binary tape (punched by pass 2), when there are some. */
  sourceTape: PaperTape | null;
  binaryTape: PaperTape | null;
  /** The programmer punches the source onto tape at the Teletype, off the line (at a typist's pace). */
  punchSource(then?: () => void): void;
  /** PAL III on the PDP-8: pass 1, pass 2 (punching the binary), and optionally pass 3 (the listing), through the Teletype. */
  assembleOnMachine(opts?: { listing?: boolean; then?: () => void }): void;
  /** The operator: the RIM loader in by the switches (if it isn't in core), the binary tape through it, then START at the program's start. */
  loadAndRun(then?: () => void): void;
  /** The bench's shortcut: the words straight into core. */
  putInAtOnce(): void;
  runAt(addr: number): void;
  /** Does every word in the listing match core? */
  listingMatchesCore(): { ok: boolean; checked: number; mismatches: { loc: number; listed: number; core: number }[] };
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'machine', // PAL turns the programmer's "H "E … into their codes
  send: 'machine', // the binary tape through the Teletype's reader, under the RIM loader
  carry: 'machine', // the program sends each code down the line to the Teletype
  route: 'none',
  hold: 'machine', // core memory (and the binary tape)
  deliver: 'none',
  decode: 'machine', // the Teletype prints the letters
  understand: 'person',
  reply: 'none',
};

/** The message as a PAL program with labels and a loop: one character constant to a line, then a zero word. */
export function messageProgram(text: string): string {
  const chars = [...text.toUpperCase()].filter((c) => c === '\n' || teletypeCode(c) !== null);
  const lines: string[] = [];
  for (const c of chars) {
    if (c === '\n') lines.push('        215', '        212');
    else if (c === ' ') lines.push('        240         / SPACE');
    else if (c === '/') lines.push('        257         / THE SLASH');
    else lines.push(`        "${c}`);
  }
  const body = LOOP_PAL.replace(/MSG,[\s\S]*?\n {8}0\n/, `MSG,\n${lines.join('\n')}\n        0\n`);
  return body;
}

export function createPalStation(ctx: ModelContext): PalStation {
  const { sim, courier, wire, paper } = ctx;
  sim.dateStart = '1965';
  const rig = new Pdp8Rig(sim, { wire, paper: null });
  const { m, tty, operator } = rig;
  const typist = new Typist(sim, tty, { cps: 3.3 });
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  offs.push(rig.changed.on(() => changed.emit()));
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(dt, () => {
      timers.delete(h);
      fn();
    }, label);
    timers.add(h);
  };
  const waitUntil = (pred: () => boolean, fn: () => void, label: string) => {
    if (pred()) return fn();
    later(sec(0.25), () => waitUntil(pred, fn, label), label);
  };

  // ---- the Paper sheet: the assembler's passes, and then the machine's instructions -----------------------------------
  const sheets = new PaperSheets(paper as PaperRecorder, 3000);
  sheets.define('PAL: pass 1 notes the labels, pass 2 makes the numbers', [
    { key: 'pass', label: 'pass', predict: false },
    { key: 'line', label: 'line', hint: 'The source line (1-based)', predict: false },
    { key: 'loc', label: 'location', hint: 'Where the word goes (octal)' },
    { key: 'code', label: 'code', hint: 'The word (octal)' },
    { key: 'source', label: 'source', predict: false },
    { key: 'note', label: 'labels / how', hint: 'Pass 1: the labels defined here. Pass 2: how the number is made', predict: false },
  ]);
  offs.push(
    m.completed.on((ins) => {
      if (rig.detail === 'quiet') return;
      const w = ins.writes[ins.writes.length - 1];
      sheets.row({ pass: 'run', line: lineOf(ins.at) ?? '', loc: oct(ins.at), code: oct(ins.word), source: ins.decoded.text, note: [w ? `${oct(w.addr)} ← ${oct(w.after)}` : '', ins.note ?? ''].filter(Boolean).join('; ') });
    }),
  );
  const lineOf = (loc: number) => model.result.listing.find((l) => l.loc === loc && l.code !== null)?.line ?? null;

  // ---- the Wire lens: the passes ---------------------------------------------------------------------------------------
  const passes = wire.track({ id: 'passes', label: 'PAL III: what it is doing', kind: 'digital', high: 'working', low: 'idle', color: '#c9a2ff' });
  passes.push(0, 0);
  const log: AssemblyLog = { spans: [], lines: 0, words: 0, symbols: 0, sourceRows: 0, binaryRows: 0 };
  const begin = (what: PalPhase) => {
    model.phase = what;
    log.spans.push({ what, t0: sim.now, t1: null });
    passes.push(1);
    changed.emit();
  };
  const end = () => {
    const s = log.spans[log.spans.length - 1];
    if (s && s.t1 === null) {
      s.t1 = sim.now;
      passes.mark(s.t0, s.t1, s.what, 1);
    }
    passes.push(0);
    model.phase = 'idle';
    model.line = null;
    changed.emit();
  };

  // ---- reading the source tape: lines as they come through the reader ---------------------------------------------------
  let lineHandler: ((n: number) => void) | null = null;
  let lineNo = 0;
  let inLine = false;
  offs.push(
    tty.port.received.on(({ code }) => {
      if (!lineHandler) return;
      // PAL III reads each character with KRB, which lets the reader (under program control) feed the next row
      tty.port.readerAdvance?.();
      if (code === 0x0a) {
        lineNo++;
        lineHandler(lineNo);
        inLine = false;
      } else if (code !== 0x0d && code !== 0) inLine = true;
    }),
  );
  const readSource = (onLine: (n: number) => void, done: () => void) => {
    lineNo = 0;
    inLine = false;
    lineHandler = (n) => {
      model.line = n;
      onLine(n);
      changed.emit();
    };
    // PAL III starts a pass with KCC: the reader may send the first row as soon as its lever is at START
    tty.port.readerAdvance?.();
    operator.threadTape(model.sourceTape!.clone(`${model.sourceTape!.label}`));
    operator.readerLever('start');
    operator.waitFor(() => !tty.readerRunning, 'the source tape goes through');
    operator.then(() => {
      if (inLine) lineHandler?.(lineNo + 1);
      lineHandler = null;
      done();
    });
  };

  /** Type text on the Teletype as the computer's output (ASCII + 200, a new line as CR LF). */
  const typeOnly = (text: string) => {
    const codes: number[] = [];
    for (const ch of text.replace(/[^\x20-\x5f\n]/g, ' ')) codes.push(...(ch === '\n' ? [0o215, 0o212] : [teletypeCode(ch) ?? 0o240]));
    tty.port.send(codes);
  };
  /** Type it, then go on once the last character has printed. */
  const typeOut = (text: string, then: () => void) => {
    typeOnly(text);
    waitUntil(() => tty.port.idle, () => later(sec(0.3), then, 'the last line prints'), 'the Teletype types');
  };

  const sourceTapeOf = (text: string): PaperTape => {
    const t = new PaperTape(8, 'PAL source');
    for (let i = 0; i < 10; i++) t.append(0o200);
    for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
      for (const ch of raw.toUpperCase()) {
        const c = teletypeCode(ch === '\t' ? ' ' : ch);
        if (c !== null) t.append(c);
      }
      t.append(0o215);
      t.append(0o212);
    }
    for (let i = 0; i < 10; i++) t.append(0o200);
    return t;
  };

  // ---- the message ---------------------------------------------------------------------------------------------------
  let carrying = false;
  let printedFrom = 0;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const rest = [...courier.remaining()];
    if (!rest.length) return;
    carrying = true;
    const take = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    model.setSource(messageProgram(take));
    const msgLines = new Map<number, number>(); // source line → characters of the message it carries
    model.result.listing.forEach((l) => {
      if (l.line !== null && /^\s*("|215|212|240|257)/.test(l.source.replace(/^\s*MSG,/, '')) && l.code && l.code >= 0o200) msgLines.set(l.line, 1);
    });
    let advanced = 0;
    const total = [...take].length;
    model.punchSource(() => {
      model.assembleOnMachine({
        listing: false,
        then: () => {
          courier.record('encode', 'machine', 'PAL III, from the programmer’s "H "E … lines', model.result.words.filter((w) => w.value >= 0o200 && w.value < 0o400).map((w) => oct(w.value, 3)).slice(0, 24).join(' '));
          model.loadAndRun(() => {
            carrying = false;
            courier.record('understand', 'person', 'your friend, reading the printout', rig.printedText().slice(printedFrom).replace(/\n/g, ' ').trim());
            changed.emit();
          });
          printedFrom = rig.printed.length;
        },
      });
    });
    // the characters go out from here as the programmer punches their lines into the source
    const offPunch = tty.punch!.punched.on(() => {
      const typed = model.typedLines();
      const done = [...msgLines.keys()].filter((ln) => ln <= typed).length;
      while (advanced < Math.min(done, total)) {
        advanced++;
        courier.advance(1);
        // the source tape now holds the characters written so far, as PAL's "X lines
        courier.record('hold', 'machine', 'the source tape, punched at the Teletype', [...take].slice(0, advanced).map((c) => (c === ' ' ? '240' : c === '\n' ? '215 212' : `"${c.toUpperCase()}`)).join(' '));
      }
      if (advanced >= total) offPunch();
    });
    offs.push(offPunch);
  };
  offs.push(
    tty.acted.on((c) => {
      if (!carrying || model.phase !== 'running') return;
      const ch = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'space' ? ' ' : c.action.kind === 'lf' ? '\n' : '';
      if (!ch) return;
      courier.receive(ch);
      courier.record('carry', 'machine', 'the PDP-8’s Teletype control, down the 20 mA line', '11 units a character at 110 baud');
      courier.record('decode', 'machine', 'the Teletype’s typing unit', rig.printedText().slice(printedFrom));
    }),
  );

  const adapter: StationAdapter = { does: DOES, code: 'PAL’s "X: ASCII + 200 (the PDP-8’s Teletype code)', encode: teletypeUnits, decode: teletypeText, carry };

  const rimInCore = () => RIM_LOADER.every((w) => m.core.read(w.at) === w.word);
  let typedRows = 0;

  const model: PalStation & { typedLines(): number } = {
    version: 'v2',
    kind: 'pal',
    rig,
    m,
    tty,
    operator,
    typist,
    changed,
    adapter,
    source: LOOP_PAL,
    result: assemble(LOOP_PAL),
    phase: 'idle',
    line: null,
    log,
    sourceTape: null,
    binaryTape: null,
    typedLines() {
      // source lines punched so far: count the line feeds on the tape in the punch
      const t = tty.tape;
      if (!t) return 0;
      return t.codes().filter((c) => (c & 0x7f) === 0x0a).length;
    },
    setSource(text) {
      model.source = text;
      model.result = assemble(text);
      changed.emit();
    },
    punchSource(then) {
      begin('punching source');
      tty.setMode('local');
      tty.setPunch(true);
      typedRows = 0;
      const text = model.source.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').toUpperCase();
      // leader, the source, trailer: a typist at the keys (CTRL SHIFT P with REPT punches the 200 leader; the bench feeds it)
      for (let i = 0; i < 10; i++) tty.punch!.punch(0o200);
      typist.type(text.endsWith('\n') ? text : `${text}\n`, () => {
        waitUntil(() => tty.canType && tty.punch!.idle, () => {
          for (let i = 0; i < 10; i++) tty.punch!.punch(0o200);
          waitUntil(() => tty.punch!.idle, () => {
            tty.setPunch(false);
            const t = tty.tearOffTape();
            model.sourceTape = t ? Object.assign(t, { label: 'PAL source' }) : sourceTapeOf(model.source);
            typedRows = model.sourceTape.length;
            log.sourceRows = typedRows;
            tty.setMode('line');
            end();
            then?.();
          }, 'the trailer punches');
        }, 'the last line punches');
      });
    },
    assembleOnMachine(opts = {}) {
      if (!model.sourceTape) model.sourceTape = sourceTapeOf(model.source);
      const r = assemble(model.source);
      model.result = r;
      log.lines = r.lines;
      log.words = r.words.length;
      log.symbols = r.symbols.length;
      const p1 = new Map(r.pass1.map((row) => [row.line, row]));
      const p2 = new Map<number, typeof r.pass2>();
      for (const row of r.pass2) if (row.line !== null) p2.set(row.line, [...(p2.get(row.line) ?? []), row]);
      const wordsOf = new Map<number, { addr: number; value: number }[]>();
      for (const w of r.words) if (w.line !== null) wordsOf.set(w.line, [...(wordsOf.get(w.line) ?? []), { addr: w.addr, value: w.value }]);
      const literals = r.words.filter((w) => w.line === null).map((w) => ({ addr: w.addr, value: w.value }));
      tty.setMode('line');
      // pass 1: the tape through the reader; labels noted
      begin('pass 1');
      readSource(
        (n) => {
          const row = p1.get(n);
          if (row) sheets.row({ pass: '1', line: n, loc: row.loc !== null ? oct(row.loc) : '', code: '', source: row.source, note: row.defined });
        },
        () => {
          end();
          // the end of pass 1: PAL III types the symbol table (and UA for any name never defined), and halts
          begin('symbol table');
          typeOut(`\n${formatSymbolTable(r)}\n`, () => {
            end();
            // pass 2: the tape through the reader again; each line's binary punched as it is read (the Teletype reads and punches at once: full duplex)
            begin('pass 2');
            tty.setPunch(true);
            tty.port.send(rimFrames([], { leader: 30, trailer: 0 }));
            readSource(
              (n) => {
                for (const row of p2.get(n) ?? []) sheets.row({ pass: '2', line: n, loc: row.loc !== null ? oct(row.loc) : '', code: row.code !== null ? oct(row.code) : '', source: row.source, note: row.how });
                const err = r.errors.find((e) => e.line === n && !e.warning);
                if (err) sheets.row({ pass: '2', line: n, loc: '', code: '', source: '', note: err.typed });
                const ws = wordsOf.get(n);
                if (ws) tty.port.send(rimFrames(ws, { leader: 0, trailer: 0 }));
              },
              () => {
                for (const row of r.pass2) if (row.line === null) sheets.row({ pass: '2', line: '', loc: oct(row.loc!), code: oct(row.code!), source: row.source, note: row.how });
                // the literals (kept for the end of their page) and the trailer
                tty.port.send(rimFrames(literals, { leader: 0, trailer: 30 }));
                waitUntil(() => tty.port.idle && tty.punch!.idle, () => {
                  later(sec(0.3), () => {
                    tty.setPunch(false);
                    const t = tty.tearOffTape();
                    if (t && r.ok) {
                      t.label = `binary (RIM): ${r.words.length} words, start ${oct(r.start)}`;
                      model.binaryTape = t;
                      log.binaryRows = t.length;
                      tapeRack.put(t, 'f2', `F2 binary (RIM), ${r.words.length} words, start ${oct(r.start)}`);
                    }
                    end();
                    if (!opts.listing || !r.ok) return opts.then?.();
                    // pass 3: the tape through the reader a third time; each line typed beside its location and code
                    begin('pass 3');
                    const byLine = new Map<number, typeof r.listing>();
                    for (const l of r.listing) if (l.line !== null) byLine.set(l.line, [...(byLine.get(l.line) ?? []), l]);
                    readSource(
                      (n) => {
                        const text = (byLine.get(n) ?? []).map((l) => listingLine(r, l)).join('\n');
                        if (text) typeOnly(`${text}\n`);
                      },
                      () => {
                        const lits = r.listing.filter((l) => l.literal).map((l) => listingLine(r, l)).join('\n');
                        typeOut(`${lits ? `${lits}\n` : ''}\n${formatSymbolTable(r)}\n`, () => (end(), opts.then?.()));
                      },
                    );
                  }, 'the punch finishes');
                }, 'the binary punches');
              },
            );
          });
        },
      );
    },
    loadAndRun(then) {
      const tape = model.binaryTape;
      const r = model.result;
      begin('loading');
      if (!rimInCore()) operator.toggleIn(RIM_LOADER_START, RIM_LOADER.map((w) => w.word));
      if (tape) operator.threadTape(tape.clone(tape.label));
      operator.startAt(RIM_LOADER_START);
      operator.readerLever('start');
      operator.waitFor(() => !tty.readerRunning, 'the binary tape goes through the reader');
      operator.stop();
      operator.then(() => {
        end();
        if (carrying && tape) courier.record('send', 'machine', 'the Teletype’s reader, under the RIM loader', `${tape.length} rows of binary: an address before every word`);
        if (carrying) courier.record('hold', 'machine', 'core memory', `${r.words.length} words from ${oct(r.words[0]?.addr ?? 0)}`);
        begin('running');
      });
      operator.startAt(r.start);
      operator.waitFor(() => !m.run, 'the program runs and halts');
      operator.then(() => {
        end();
        then?.();
      });
    },
    putInAtOnce() {
      rig.loadAtOnce(model.result.words.map((w) => ({ addr: w.addr, value: w.value })));
    },
    runAt(addr) {
      operator.startAt(addr);
    },
    listingMatchesCore() {
      const mismatches: { loc: number; listed: number; core: number }[] = [];
      let checked = 0;
      for (const [loc, value] of wordMap(model.result)) {
        checked++;
        const c = m.core.read(loc);
        if (c !== value) mismatches.push({ loc, listed: value, core: c });
      }
      return { ok: checked > 0 && mismatches.length === 0, checked, mismatches };
    },
    get detail() {
      return rig.detail;
    },
    setDetail(d: Pdp8Detail, simPerWall?: number) {
      rig.setDetail(d, simPerWall);
    },
    state() {
      return {
        version: 'v2',
        phase: model.phase,
        line: model.line,
        ok: model.result.ok,
        errors: model.result.errors.map((e) => `${e.line}: ${e.message}`),
        words: model.result.words.length,
        symbols: model.result.symbols.map((s) => `${s.name} ${oct(s.value)}`),
        PC: oct(m.PC),
        AC: oct(m.AC),
        running: m.run,
        printed: rig.printedText(),
        binaryTape: model.binaryTape?.length ?? 0,
      };
    },
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      typist.dispose();
      rig.dispose();
      changed.clear();
    },
  };
  return model;
}

/**
 * I1 · video terminals and the VT100, headless.
 *
 *   you ── your terminal (v1 VT05 · v2 VT52 · v3 VT100) ══ tty0 ══╗
 *                                                                ╠══ the host (a shell; box; edit)
 *   your friend ── their terminal (the same kind) ═══════ tty1 ══╝
 *
 * Your keys go down the line to the host; the host echoes, or (in the
 * full-screen editor) answers each key with escape sequences that redraw
 * just what changed. The message: you write it in the editor (`edit`), fix
 * anything anywhere in it with the arrow keys, and send it (PF1): the host
 * writes it to your friend's terminal. On the VT05 (v1), which has no escape
 * sequences, the editor works a line at a time, as on paper.
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { TerminalLine } from '../../systems/terminal';
import { glassFormat, GlassTerminal, GlassTypist, GLASS, seqText, traceGlass, type GlassAct, type GlassKind } from '../../systems/terminal/glass';
import { BoxProgram } from './box';
import { LineEditor, ScreenEditor } from './editor';
import { BenchHost, type HostLine } from './host';

export type I1Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): I1Version {
  return v === 'v1' || v === 'v2' ? v : 'v3';
}

export const KIND_OF: Record<I1Version, GlassKind> = { v1: 'vt05', v2: 'vt52', v3: 'vt100' };

export type Editor = ScreenEditor | LineEditor;

export interface I1Stats {
  /** Keys you pressed on your terminal, by what they were. */
  keys: number;
  letters: number;
  arrows: number;
  rubouts: number;
  /** Bytes and escape sequences the host sent your screen. */
  bytesToScreen: number;
  sequences: number;
  /** In the editor: printing characters typed, cursor moves, characters rubbed out, its bytes out. */
  editor: { typed: number; moves: number; erased: number; bytesOut: number; sequencesOut: number } | null;
  /** Characters your terminal lost (a VT05 without fills). */
  lost: number;
  /** XOFFs your terminal sent the host. */
  xoffs: number;
  /** When the message reached your friend's screen (sim µs), or null. */
  deliveredAt: Time | null;
}

export interface I1Model extends StationModel {
  readonly version: I1Version;
  readonly kind: GlassKind;
  /** Your terminal, and your friend's. */
  readonly term: GlassTerminal;
  readonly friendTerm: GlassTerminal;
  readonly host: BenchHost;
  readonly you: HostLine;
  readonly friend: HostLine;
  readonly typist: GlassTypist;
  readonly changed: Emitter<void>;
  /** The editor running on your line, or null. */
  editor(): Editor | null;
  /** Open the editor on your line with this text (a draft you left), as if you had typed `edit`. */
  openDraft(text: string): Editor;
  /** Run `box` on your line, as if you had typed it. */
  runBox(): BoxProgram;
  /** The last box drawn. */
  readonly lastBox: BoxProgram | null;
  stats(): I1Stats;
  readonly operatorBusy: boolean;
  stopOperator(): void;
}

/** A typist at about 60 words a minute. */
const TYPIST_CPS = 5;

export function createI1(ctx: ModelContext): I1Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const kind = KIND_OF[version];
  const spec = GLASS[kind];
  const baud = spec.baud;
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

  const short = spec.name.replace('DEC ', '');
  const term = new GlassTerminal(sim, { kind, name: `your ${short}`, line: new TerminalLine(sim, glassFormat(baud), 'tty0') });
  const friendTerm = new GlassTerminal(sim, { kind, name: `your friend’s ${short}`, line: new TerminalLine(sim, glassFormat(baud), 'tty1') });
  const host = new BenchHost(sim, 'the host');
  const banner = (tty: string) => `${spec.name} on ${tty}, ${baud} baud. Type box, edit, who or help, and RETURN.`;
  const you = host.attach(term.port, { tty: 'tty0', user: 'you', term: kind, baud, banner: banner('tty0') });
  const friend = host.attach(friendTerm.port, { tty: 'tty1', user: 'friend', term: kind, baud, banner: banner('tty1') });
  const typist = new GlassTypist(sim, term, { cps: typeof ctx.params.cps === 'number' ? ctx.params.cps : TYPIST_CPS });

  // ---- the message: what the editor holds, against what the message says ---------------------------------
  // what's left of the message as it can be typed here (accents dropped; a character no key types is passed over),
  // and, for each typed character, how far into the message it reaches
  const sentBase = courier.message?.sent ?? 0;
  const msgId = courier.message?.id ?? null;
  const rest = Array.from(courier.message?.text ?? '').slice(sentBase);
  let typeable = '';
  const reach: number[] = [];
  rest.forEach((c, i) => {
    for (const ch of typedForm(c)) {
      typeable += ch;
      reach.push(i + 1);
    }
  });
  const target = (): string => (courier.message && courier.message.id === msgId ? typeable : '');
  let lastEditor: Editor | null = null;
  let heldForm = '';
  const editorChanged = (text: string) => {
    const m = courier.message;
    if (!m || m.id !== msgId) return;
    let p = 0;
    while (p < typeable.length && p < text.length && text[p] === typeable[p]) p++;
    let consumed = p ? reach[p - 1] : 0;
    // characters that can't be typed at all are passed over once what comes before them is in
    while (consumed < rest.length && !typedForm(rest[consumed])) consumed++;
    if (sentBase + consumed > m.sent) {
      courier.advance(sentBase + consumed - m.sent);
      courier.record('encode', 'machine', `the ${short}’s keyboard`, `ASCII, 7 bits: ${asciiForm(text)}`);
      courier.record('send', 'machine', `the ${short}’s UART`, `start + 8 data units + stop: 10 units at ${baud} baud, ${(baud / 10).toFixed(0)} characters a second`);
      courier.record('carry', 'machine', 'the serial line (tty0)', `${baud} baud, RS-232`);
    }
    heldForm = text;
    courier.record('hold', 'machine', `the host’s editor buffer (${spec.name.replace('DEC ', '')} screen as the window on it)`, heldForm.replace(/\n/g, ' / ').slice(-160));
    changed.emit();
  };

  // ---- delivering it to your friend's terminal ---------------------------------------------------------------
  let deliveries = 0;
  let deliveredAt: Time | null = null;
  let gotText = '';
  let deliverTag = '';
  let deliverLeft = 0;
  const deliver = (text: string): string => {
    const tag = `message ${++deliveries}`;
    deliverTag = tag;
    const body = text.replace(/\s+$/, '');
    deliverLeft = Array.from(body).length;
    const clock = host.clock();
    // like Unix's write(1): a bell, a header, the text, EOF
    friend.write(`\n\x07Message from you (tty0)${clock ? ` at ${clock}` : ''}:\n`);
    friend.write(body, tag);
    friend.write('\nEOF\n$ ');
    courier.record('route', 'machine', 'the host', 'to your friend’s line, tty1');
    return `sent to friend on tty1`;
  };
  offs.push(
    friend.delivered.on((d) => {
      if (d.tag !== deliverTag) return;
      // what your friend's screen shows: a VT05 shows capitals
      const shown = friendTerm.spec.lowercase ? d.ch : d.ch.toUpperCase();
      gotText += shown;
      courier.receive(shown);
      deliverLeft--;
      courier.record('deliver', 'machine', 'the host, on tty1', `${baud} baud to your friend’s ${short}`);
      courier.record('decode', 'machine', `your friend’s ${short}: screen memory and the character ROM`, gotText.replace(/\n/g, ' / ').slice(-160));
      if (deliverLeft <= 0) {
        deliveredAt = sim.now;
        const words = gotText.split(/\s+/).filter(Boolean).length;
        later(sec(2 + words / 4), () => courier.record('understand', 'person', 'your friend, reading the screen', gotText.replace(/\n/g, ' ').trim()), 'your friend reads it');
      }
      changed.emit();
    }),
  );

  // ---- the commands the host's shell gets from this station ---------------------------------------------------
  let lastBox: BoxProgram | null = null;
  const makeEditor = (io: HostLine, text = ''): Editor => {
    const hooks = io === you ? { title: 'message to your friend', text, changed: editorChanged, send: deliver } : { title: 'a note', text };
    return io.caps.escapes ? new ScreenEditor(hooks) : new LineEditor(hooks);
  };
  host.commands.set('box', (io) => {
    const b = new BoxProgram();
    if (io === you) lastBox = b;
    io.run(b);
  });
  host.commands.set('edit', (io) => io.run(makeEditor(io)));

  // ---- Wire lens ------------------------------------------------------------------------------------------------
  wire.span = ms(30);
  offs.push(traceGlass(wire, term, { prefix: 'tty0: ', host: 'the host' }));
  const friendTrack = wire.track({ id: 'friend', label: 'tty1: the host → your friend’s screen', kind: 'digital', high: 'mark', low: 'space', color: '#6fd3ff' });
  offs.push(friendTrack.bind(friendTerm.line.toTerminal));

  // ---- Paper lens: one row per thing your terminal does -----------------------------------------------------------
  paper.define(`What your ${short} does with what arrives`, [
    { key: 'got', label: 'From the host', hint: 'the characters, or the whole control sequence, as they arrived', predict: false },
    { key: 'what', label: 'Is', hint: 'text to show, a control character, or an escape sequence (its name)' },
    { key: 'does', label: 'Does', hint: 'what the terminal does with it', predict: false },
    { key: 'line', label: 'Cursor line', hint: 'where the cursor is afterwards (1 is the top line)' },
    { key: 'col', label: 'Cursor column', hint: 'and its column (1 is the left edge)' },
  ]);
  let run: { text: string; row: number; c0: number; last: GlassAct } | null = null;
  let runTimer: EventHandle | null = null;
  const flushRun = () => {
    sim.cancel(runTimer);
    runTimer = null;
    if (!run) return;
    const r = run;
    run = null;
    paper.row({ got: r.text, what: r.text.length > 1 ? 'text' : 'a character', does: `shown at line ${r.row + 1}, columns ${r.c0 + 1}–${r.c0 + r.text.length}`, line: r.last.row + 1, col: r.last.col + 1 });
  };
  offs.push(
    term.acted.on((a) => {
      if (a.kind === 'print' && a.cell) {
        if (run && run.row === a.cell.row && a.cell.col === run.c0 + run.text.length && run.text.length < 60) {
          run.text += String.fromCharCode(a.bytes[0]);
          run.last = a;
        } else {
          flushRun();
          run = { text: String.fromCharCode(a.bytes[0]), row: a.cell.row, c0: a.cell.col, last: a };
        }
        sim.cancel(runTimer);
        runTimer = sim.after(ms(3), flushRun, 'the run of text ends');
        return;
      }
      flushRun();
      paper.row({ got: seqText(a.bytes), what: a.bytes.length > 1 ? a.name : `${a.name} (control)`, does: a.meaning, line: a.row + 1, col: a.col + 1 });
    }),
  );
  offs.push(
    term.keyed.on((k) => {
      flushRun();
      paper.row({ got: `key ${k.label}`, what: 'sent to the host', does: `sends ${seqText(k.bytes)}`, line: term.row + 1, col: term.col + 1 });
    }),
  );

  // ---- counts --------------------------------------------------------------------------------------------------------
  let keys = 0;
  let letters = 0;
  let arrows = 0;
  let rubouts = 0;
  let sequences = 0;
  offs.push(
    term.keyed.on((k) => {
      keys++;
      if (k.key.fn === 'cursor') arrows++;
      else if (k.key.fn === 'delete' || k.key.fn === 'backspace') rubouts++;
      else if (k.key.kind === 'char' || k.key.kind === 'space') letters++;
      changed.emit();
    }),
    term.acted.on((a) => {
      if (a.kind === 'sequence') sequences++;
    }),
    term.changed.on(() => changed.emit()),
    host.changed.on(() => changed.emit()),
  );

  // ---- the auto-operator --------------------------------------------------------------------------------------------
  let opBusy = false;
  const editor = (): Editor | null => {
    const p = you.program;
    return p instanceof ScreenEditor || p instanceof LineEditor ? p : null;
  };
  const waitUntil = (pred: () => boolean, fn: () => void, label: string, every = ms(50), limit = sec(120)) => {
    const t0 = sim.now;
    const look = () => {
      if (!opBusy) return;
      if (pred()) return fn();
      if (sim.now - t0 > limit) {
        opBusy = false;
        return;
      }
      later(every, look, label);
    };
    look();
  };
  const settled = () => !typist.busy && term.idle && you.pendingOut === 0;
  const sendKeys = (): string[] => (kind === 'vt100' ? ['pf1'] : kind === 'vt52' ? ['kp-blue'] : []);

  const carry = (opts: { maxChars?: number } = {}) => {
    if (opBusy || !courier.message) return;
    const max = opts.maxChars ?? Infinity;
    opBusy = true;
    const work = () => {
      const ed = editor();
      if (!ed) return;
      const want = target();
      if (ed instanceof ScreenEditor) {
        const buf = ed.text;
        let p = 0;
        while (p < buf.length && p < want.length && buf[p] === want[p]) p++;
        let s = 0;
        while (s < buf.length - p && s < want.length - p && buf[buf.length - 1 - s] === want[want.length - 1 - s]) s++;
        // move to the end of what is wrong, rub it out, type what belongs there: the rest is left alone
        const to = buf.length - s;
        const moves = to - ed.cursor;
        const ks: string[] = [];
        for (let i = 0; i < Math.abs(moves); i++) ks.push(moves > 0 ? 'right' : 'left');
        for (let i = p; i < to; i++) ks.push('delete');
        const insert = Array.from(want.slice(p, want.length - s)).slice(0, max).join('');
        typist.keys(ks, () =>
          typist.type(insert, () =>
            waitUntil(settled, () => {
              if (editor() === ed && ed.text === want && sendKeys().length) typist.keys(sendKeys(), () => (opBusy = false));
              else if (editor() === ed && ed.text === want) typist.type('\x1bS', () => (opBusy = false));
              else opBusy = false;
            }, 'the operator checks the screen'),
          ),
        );
        return;
      }
      // a line at a time: rub out the line being typed back to where it goes wrong, then type the rest
      const buf = ed.text;
      let p = 0;
      while (p < buf.length && p < want.length && buf[p] === want[p]) p++;
      const committed = ed.lines.length ? ed.lines.join('\n').length + 1 : 0;
      const back = Math.max(0, buf.length - Math.max(p, committed));
      const strokes: string[] = Array.from({ length: back }, () => 'delete');
      const from = buf.length - back;
      const rest = Array.from(want.slice(from)).slice(0, max).join('');
      typist.keys(strokes, () =>
        typist.type(rest, () =>
          waitUntil(settled, () => {
            if (editor() === ed && ed.text === want) typist.type('\n.\n', () => (opBusy = false));
            else opBusy = false;
          }, 'the operator checks the paper'),
        ),
      );
    };
    if (editor()) work();
    else {
      // at the shell: type the command
      const startEdit = () => typist.type(you.typed ? '\x15edit\n' : 'edit\n', () => waitUntil(() => !!editor() && settled(), work, 'the editor comes up'));
      waitUntil(() => you.program?.name === 'sh', startEdit, 'the operator waits for the prompt');
    }
  };

  // ---- the adapter ---------------------------------------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'person', // you compose it at the keyboard, on the screen
    encode: 'machine', // the keyboard turns each key into its ASCII code
    send: 'machine', // the terminal's UART, start-stop at 9600 baud
    carry: 'machine', // the serial line
    route: 'machine', // the host writes it to your friend's line
    hold: 'machine', // the host's editor buffer (the screen is a window on it)
    deliver: 'machine', // down tty1 to your friend's terminal
    decode: 'machine', // screen memory and the character ROM turn codes into dots
    understand: 'person', // your friend reads the screen
    reply: 'none',
  };
  const encode = (text: string): Unit[] => encodeAscii(kind === 'vt05' ? text.toUpperCase() : text, { version: 1967 });
  const decode = (units: Unit[]): string => decodeAscii(units, { version: 1967 });
  const adapter: StationAdapter = { does, code: kind === 'vt05' ? 'ASCII (shown in capitals)' : 'ASCII', encode, decode, carry };

  const model: I1Model = {
    version,
    kind,
    term,
    friendTerm,
    host,
    you,
    friend,
    typist,
    changed,
    editor,
    openDraft(text: string) {
      const ed = makeEditor(you, text);
      you.run(ed);
      editorChanged(ed.text);
      return ed;
    },
    runBox() {
      const b = new BoxProgram();
      lastBox = b;
      you.run(b);
      return b;
    },
    get lastBox() {
      return lastBox;
    },
    stats(): I1Stats {
      const ed = editor() ?? lastEditor;
      return {
        keys,
        letters,
        arrows,
        rubouts,
        bytesToScreen: term.receivedCount,
        sequences,
        editor: ed ? { ...ed.counts } : null,
        lost: term.lost,
        xoffs: you.xoffs,
        deliveredAt,
      };
    },
    get operatorBusy() {
      return opBusy || typist.busy;
    },
    stopOperator() {
      opBusy = false;
      typist.stop();
    },
    adapter,
    state: () => ({
      version,
      terminal: spec.name,
      program: you.program?.name ?? '—',
      cursor: `line ${term.row + 1}, column ${term.col + 1}`,
      screen: term.text(),
      'friend screen': friendTerm.text(),
      'editor text': editor()?.text ?? lastEditor?.text ?? '',
      sent: courier.message?.sent ?? 0,
      received: courier.message?.received ?? '',
      lost: term.lost,
    }),
    dispose() {
      opBusy = false;
      flushRun();
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      sim.cancel(runTimer);
      typist.dispose();
      host.dispose();
      term.dispose();
      friendTerm.dispose();
      changed.clear();
    },
  };
  // keep the last editor's counts after it closes (the mission's wall reads them)
  offs.push(
    host.changed.on(() => {
      const e = editor();
      if (e) lastEditor = e;
    }),
  );
  return model;
}

/** How a character of the message is typed on a terminal keyboard: as itself, without its accent, or not at all (''). */
export function typedForm(c: string): string {
  if (c === '\n') return '\n';
  const code = c.charCodeAt(0);
  if (c.length === 1 && code >= 0x20 && code < 0x7f) return c;
  const f = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return f.length === 1 && f >= ' ' && f <= '~' ? f : '';
}

function asciiForm(text: string): string {
  const t = Array.from(text).slice(0, 3);
  return t.map((c) => `${c === ' ' ? 'SP' : c === '\n' ? 'CR' : c} ${c === '\n' ? '0x0D' : `0x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`}`).join(' · ');
}

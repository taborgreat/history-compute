/**
 * I6 · fonts, the Macintosh and PostScript: how a letter becomes dots, three
 * ways, on one bench.
 *
 *  v1  character ROM grids: a terminal of the VT100's kind (terminal.ts)
 *  v2  bitmap fonts: the Macintosh and QuickDraw (mac.ts)
 *  v3  outline fonts with PostScript: the Mac's LaserWriter driver and the
 *      LaserWriter (laserwriter.ts), the outlines also filled on the screen
 *
 * The shared message is drawn for your friend to read: sent by the host and
 * painted by the ROM (v1), drawn by QuickDraw from the font's pictures (v2),
 * or printed from outlines (v3).
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import type { LineSize } from '../../parts/glyphs/rom';
import { createKeyboard, type Keyboard, layout } from '../../parts/keyboard';
import { asAscii, buildAdapter, type I6Version, versionOf } from './common';
import { LaserWriter, writeProgram } from './laserwriter';
import { Macintosh } from './mac';
import { Terminal } from './terminal';

const CRLF = String.fromCharCode(13, 10);

export interface FontsModel extends StationModel {
  readonly version: I6Version;
  readonly changed: Emitter<void>;
  readonly term: Terminal | null;
  readonly mac: Macintosh | null;
  readonly printer: LaserWriter | null;
  /** v1: the terminal's keyboard (what you type goes to the host and is echoed back). */
  readonly keyboard: Keyboard | null;
  /** The message as the machines hold it (ASCII). */
  messageText(): string;
  /** v1: the host sends the message again on a line of this size (double height: two lines, top and bottom). */
  showAtSize(size: 'normal' | 'double-width' | 'double-height'): void;
  /** v2, v3: set the message at the current size (the first time, the shared message itself). */
  setMessage(): void;
  /** v3: print the document (the driver writes the program), or a program as given. */
  print(source?: string): void;
  /** v3: the program the driver would write for the document now. */
  program(): string;
  /** Let the machine carry the rest of the message (auto-carry). */
  sendAll(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
}

export function createFonts(ctx: ModelContext): FontsModel {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const changed = new Emitter<void>();
  const term = version === 'v1' ? new Terminal({ sim, courier, wire, paper, changed }) : null;
  const mac = version === 'v1' ? null : new Macintosh({ sim, courier, wire, paper, changed, outlines: version === 'v3' });
  const printer = version === 'v3' ? new LaserWriter({ sim, courier, wire, paper, changed }) : null;
  if (mac && typeof params.size === 'number') mac.size = params.size;
  else if (mac && version === 'v3') mac.size = 24;

  // v1: the terminal's keyboard (the carried part, in the VT100's layout). What you type goes to the
  // host, which sends it back down the line to be painted (the host echoes: the keyboard does not draw)
  const keyboard = term ? createKeyboard(sim, layout('vt100')) : null;
  const offs: (() => void)[] = [];
  if (keyboard && term)
    offs.push(
      keyboard.pressed.on((e) => {
        const k = e.key;
        const shifted = e.shifts.includes('shift') || (e.shifts.includes('caps') && /^[a-z]$/.test(k.char ?? ''));
        if (k.kind === 'char' && k.char) term.sendText(shifted ? (k.alt ?? k.char) : k.char);
        else if (k.kind === 'space') term.sendText(' ');
        else if (k.fn === 'return') term.sendText(CRLF);
        changed.emit();
      }),
    );

  const messageText = () => asAscii(courier.message?.text ?? '');

  /** The next `max` characters of the message, as the machines hold them (ASCII; one place per character). */
  const nextChars = (max = Infinity): string =>
    Array.from(courier.remaining())
      .slice(0, max)
      .map((c) => asAscii(c) || ' ')
      .join('');
  /** A paragraph carrying the message's characters has not gone yet (v3: not printed; v2: not drawn). */
  const carrying = (): boolean => !!mac?.paragraphs.some((p) => p.courier && (version === 'v3' ? !p.printed : p.drawn < Array.from(p.text).length));

  // ---- auto-carry: the machine carries the rest of the message ------------------------------------------
  let auto = false;
  let watch: EventHandle | null = null;
  const carry = (opts?: { maxChars?: number }) => {
    if (courier.allSent) return;
    const max = opts?.maxChars ?? Infinity;
    auto = true;
    if (term) {
      // the host sends it: each character goes down the line as an ASCII code
      for (const c of Array.from(courier.remaining()).slice(0, max)) {
        const a = asAscii(c);
        if (a) term.sendText(a, true);
        // a character with no ASCII code cannot be sent: it is passed over
        else term.passOver();
      }
    } else if (mac && version === 'v2') {
      // the program draws it, letter by letter, at the size chosen
      mac.setText(nextChars(max), { message: true, courier: true });
    } else if (mac && printer) {
      // set in the document and printed: the driver writes the program, the Mac sends it
      const text = nextChars(max);
      const p = mac.setText(text, { message: true, courier: true });
      mac.paragraphs[p].printed = true;
      printer.submit(writeProgram([{ text, size: mac.size, fromMessage: true }]));
    }
    const done = () => {
      watch = null;
      if (!term?.busy && !mac?.busy && !printer?.busy) {
        auto = false;
        changed.emit();
        return;
      }
      watch = sim.after(50_000, done, 'the auto-operator watches the machine');
    };
    sim.cancel(watch);
    watch = sim.after(50_000, done, 'the auto-operator watches the machine');
  };
  const adapter = buildAdapter(version, carry);

  const showAtSize = (size: 'normal' | 'double-width' | 'double-height') => {
    if (!term) return;
    const text = messageText().replace(/\s+/g, ' ').slice(0, size === 'normal' ? 80 : 40);
    // start on a fresh line, set its size, then the text
    term.sendText(CRLF);
    if (size === 'double-height') {
      term.sendLineSize('double-top');
      term.sendText(text);
      term.sendText(CRLF);
      term.sendLineSize('double-bottom');
      term.sendText(text);
    } else {
      term.sendLineSize(size as LineSize);
      term.sendText(text);
    }
    changed.emit();
  };

  const setMessage = () => {
    if (!mac) return;
    // the first time, the shared message itself; after that, copies of it
    if (!courier.allSent && !carrying()) mac.setText(nextChars(), { message: true, courier: true });
    else mac.setText(messageText(), { message: true });
  };

  const program = (): string => {
    if (!mac) return '';
    return writeProgram(mac.paragraphs.map((p) => ({ text: p.text, size: p.size, fromMessage: false }))).source;
  };

  const print = (source?: string) => {
    if (!printer || !mac) return;
    if (source !== undefined) {
      printer.submit({ source, messageOffsets: [], messageText: '' });
      changed.emit();
      return;
    }
    if (!mac.paragraphs.length) return;
    // a paragraph carrying the message's characters takes them to the printer the first time it goes
    const paras = mac.paragraphs.map((p) => {
      const carries = p.courier && !p.printed;
      p.printed = true;
      return { text: p.text, size: p.size, fromMessage: carries };
    });
    printer.submit(writeProgram(paras));
    changed.emit();
  };

  const state = (): Record<string, unknown> => {
    const s: Record<string, unknown> = { version };
    if (term) {
      s['line'] = '9600 baud from the host';
      s['cursor'] = `row ${term.cursorRow + 1}, column ${term.cursorCol + 1}`;
      s['characters painted'] = term.painted.length;
      s['dot stretching'] = term.stretch;
      s['line sizes'] = term.rows.map((r) => r.size).filter((x) => x !== 'normal').join(', ') || 'all normal';
    }
    if (mac) {
      s['size'] = `${mac.size} pt`;
      s['drawn with'] = mac.outlines ? 'outlines, filled at 72 dots an inch' : mac.paragraphs.length ? mac.paragraphs[mac.paragraphs.length - 1].how : `${mac.choice(mac.size).font.size}-point pictures`;
      s['paragraphs'] = mac.paragraphs.length;
      s['letters drawn'] = mac.draws.length;
    }
    if (printer) {
      s['printer'] = printer.status;
      s['jobs'] = printer.jobs.length;
      s['pages printed'] = printer.pages.length ? printer.pages[printer.pages.length - 1].number : 0;
      s['last job'] = printer.describeJob();
    }
    return s;
  };

  return {
    version,
    changed,
    term,
    mac,
    printer,
    keyboard,
    adapter,
    messageText,
    showAtSize,
    setMessage,
    print,
    program,
    sendAll: () => carry(),
    stopAuto() {
      auto = false;
      sim.cancel(watch);
    },
    get autoRunning() {
      return auto;
    },
    state,
    dispose() {
      sim.cancel(watch);
      for (const off of offs) off();
      keyboard?.dispose();
      term?.dispose();
      mac?.dispose();
      printer?.dispose();
      changed.clear();
    },
  };
}

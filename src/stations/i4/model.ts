/**
 * I4 · the Xerox Alto (v1, 1973) and the Xerox Star (v2, 1981), headless.
 *
 *   the screen      a bit map in main memory, one bit a dot (screen.ts); the
 *                   cursor laid over it by the display hardware
 *   BITBLT          every drawing operation (src/parts/glyphs/altoblt.ts),
 *                   run a scan line at a time on the sim clock, logged
 *   the windows     v1: two overlapping windows, each with its own picture,
 *                   moved and repaired by BITBLT (desk.ts); v2: the Star's
 *                   desktop of icons on a grid and one document window
 *   the letter      the document, its looks, its layout (letter.ts, doc.ts)
 *   the input       the mouse (the carried part, the Alto's or the Star's
 *                   variant), the keyboard (the carried part, the Alto's or
 *                   the Star's layout): on the Alto, the keys are bits in four
 *                   words the program reads, the mouse two counters the
 *                   microcode keeps, the buttons three bits; sixty times a
 *                   second the keyboard handler turns new keys into
 *                   characters and copies the mouse into the cursor
 *   the printer     the letter as a file, over the Ethernet (systems/net) by
 *                   EFTP, to EARS (v1) or the print server (v2) (printer.ts)
 *   your friend     fetches the page from the printer and reads it
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatDuration, ms, sec, type Time } from '../../core/time';
import { GRAY_HALF } from '../../parts/glyphs/altoblt';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';
import { createKeyboard, type Keyboard, type KeyDef, layout } from '../../parts/keyboard';
import { createMouse, type Mouse, MOUSE_ALTO_1973, MOUSE_STAR_1981 } from '../../parts/mouse';
import { ALTO, asAscii, buildAdapter, EARS, FIELD, type I4Version, STAR, versionOf } from './common';
import { Desk, type DeskIcon, type Win } from './desk';
import { LetterDoc } from './doc';
import { iconPicture, type IconKind, invertPicture, squareAt, squareRect } from './icons';
import { LetterDrawing, type Looks, type Para } from './letter';
import { EARS_PRINTER, type PrintedPage, Printing, type PrintJob, STAR_PRINTER } from './printer';
import { ALTO_SPEED, ARROW, type BltRecord, inRect, Screen, STAR_SPEED } from './screen';

/** One inch, m: the mouse counts about 100 to the inch (HW79). */
const INCH = 0.0254;

/** An auto-typist: about 60 words a minute (five characters a second), each key held 70 ms (longer than a field, so the handler sees it). */
export const TYPIST = { interval: ms(200), hold: ms(70) } as const;

/** Your friend's walk to the printer down the hall (an estimate), and reading at about four words a second. */
export const FRIEND_WALK: Time = sec(8);

/** Where the mouse sits on the table, m. */
export const MOUSE_HOME: Record<I4Version, [number, number]> = { v1: [-0.02, 0.17], v2: [0.08, 0.17] };

/** The Alto's input words as the program sees them (HW79 Appendix B). */
export interface AltoIo {
  /** 177034B–177037B: the undecoded keyboard, a 0 for every key down. */
  kbd: number[];
  /** 424B, 425B: the mouse's counters, kept by the memory refresh task. */
  mouseX: number;
  mouseY: number;
  /** 426B, 427B: where the display puts the cursor, fetched at the start of each field. */
  cursorX: number;
  cursorY: number;
  /** 177030B: bit 13 RED, bit 14 BLUE, bit 15 YELLOW; 0 = pressed. */
  utilin: number;
}

export type FriendState = 'waiting' | 'walking' | 'reading' | 'read';

export interface StarState {
  /** The icon selected (SELECT), the mode a MOVE or COPY key started (waiting for a destination). */
  selected: DeskIcon | null;
  mode: 'move' | 'copy' | null;
  /** Where an icon went back to after printing. */
  note: string;
}

export interface I4Stats {
  blts: number;
  wordsWritten: number;
  moves: number;
  typed: number;
  jobs: number;
  pages: number;
  lastJob: PrintJob | null;
}

export interface I4Model extends StationModel {
  readonly version: I4Version;
  readonly changed: Emitter<void>;
  readonly screen: Screen;
  readonly desk: Desk;
  readonly doc: LetterDoc;
  readonly io: AltoIo;
  readonly mouse: Mouse;
  readonly keyboard: Keyboard;
  readonly printing: Printing;
  readonly letterWin: Win;
  readonly hardcopyWin: Win | null;
  readonly star: StarState | null;
  /** v1: the Print box in the Hardcopy window, in screen dots now. */
  printBox(): Rect | null;
  readonly friend: { state: FriendState; since: Time; page: PrintedPage | null };
  /** The window being dragged now (v1), and where it was picked up. */
  readonly dragging: Win | null;
  /** Move the mouse on the table so the cursor goes to (x, y) on the screen. */
  pointTo(x: number, y: number): void;
  /** Press or let go a mouse button (0 RED or SELECT, 1 YELLOW or ADJUST, 2 BLUE). */
  button(i: number, down: boolean): void;
  /** Set the looks of the paragraph the caret is in (or the one named). */
  looks(patch: Partial<Looks>, role?: Para['role']): void;
  /** Print the letter now (v1: Hardcopy; v2: as MOVE onto the printer icon). */
  print(): void;
  /** Let the machine carry the rest of the message (the auto-operator types it and prints). */
  sendAll(maxChars?: number): void;
  /**
   * v1: drag a window by its title bar to (x, y), the way a hand does it: the mouse to the title, RED
   * down, the mouse moved in steps over `duration`, RED up. Returns when it will be let go (sim time).
   */
  dragWindow(id: string, x: number, y: number, duration?: Time): Time;
  /** v2: select an icon, press MOVE (or COPY), point at a square (or another icon) and press SELECT. */
  moveIcon(id: string, to: { col: number; row: number } | { icon: string }, key?: 'move' | 'copy'): Time;
  stopAuto(): void;
  readonly autoRunning: boolean;
  stats(): I4Stats;
  /** Run once the BITBLT queue and the typing are done (tests): true when idle. */
  readonly idle: boolean;
}

const ALTO_TITLE = 'Letter';

export function createI4(ctx: ModelContext): I4Model {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const v2 = version === 'v2';
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string): EventHandle => {
    const h = sim.after(dt, () => {
      timers.delete(h);
      fn();
    }, label);
    timers.add(h);
    return h;
  };

  // ---- the screen ---------------------------------------------------------------------------------------------
  const W = v2 ? STAR.width : ALTO.width;
  const H = v2 ? STAR.height : ALTO.height;
  const screen = new Screen(sim, W, H, Bitmap.fromRows(ARROW), { screen: 'screen' }, v2 ? STAR_SPEED : ALTO_SPEED);
  // the Star's desktop is a light stipple; the Alto's grey here a half tone (the bench's choices)
  const desk = new Desk(screen, { gray: v2 ? [0x8888, 0x0000, 0x2222, 0x0000] : GRAY_HALF });

  // ---- the input: the mouse and the keyboard (carried parts), and the words the program reads ------------------
  const mouse = createMouse(sim, v2 ? MOUSE_STAR_1981 : MOUSE_ALTO_1973, MOUSE_HOME[version]);
  const keyboard = createKeyboard(sim, layout(v2 ? 'star' : 'alto'), { travel: ms(8) });
  // the Alto's four keyboard words; the Star's keys (not documented at this level) one bit each in as many words as it needs
  const kbdWords = v2 ? Math.ceil(keyboard.layout.keys.length / 16) : 4;
  const io: AltoIo = { kbd: Array.from({ length: kbdWords }, () => 0xffff), mouseX: 0, mouseY: 0, cursorX: 0, cursorY: 0, utilin: 0xffff };
  const BITS = kbdWords * 16;
  // the keys clear their bits while down (the Star's keys too, by the same rule, for the bench)
  const keyBit = (k: KeyDef) => (typeof k.code === 'number' ? k.code : -1);
  const starBits = new Map<string, number>();
  if (v2) keyboard.layout.keys.forEach((k, i) => starBits.set(k.id, i));
  const bitOf = (k: KeyDef): number => (v2 ? (starBits.get(k.id) ?? -1) : keyBit(k));
  offs.push(
    keyboard.pressed.on((e) => {
      const b = bitOf(e.key);
      if (b >= 0 && b < BITS) io.kbd[b >> 4] &= ~(0x8000 >> (b & 15)) & 0xffff;
    }),
    keyboard.released.on((e) => {
      const b = bitOf(e.key);
      if (b >= 0 && b < BITS) io.kbd[b >> 4] |= 0x8000 >> (b & 15);
    }),
  );
  // the buttons: UTILIN bits 13 (RED), 15 (YELLOW), 14 (BLUE); mouse buttons are left to right
  const BUTTON_BIT = [13, 15, 14];
  offs.push(
    ...mouse.buttonSignals.map((sig, i) =>
      sig.on((c) => {
        const bit = 0x8000 >> BUTTON_BIT[i];
        io.utilin = c.value ? io.utilin & ~bit & 0xffff : io.utilin | bit;
      }),
    ),
  );
  // the mouse counters: the microcode counts the encoders' steps into MOUSEX and MOUSEY
  const start = mouse.read();
  let counts = { x: start.x, y: start.y };
  const homeCursor = v2 ? { x: 600, y: 300 } : { x: 300, y: 300 };
  io.mouseX = homeCursor.x;
  io.mouseY = homeCursor.y;
  io.cursorX = homeCursor.x;
  io.cursorY = homeCursor.y;
  screen.cursor = { x: homeCursor.x, y: homeCursor.y };
  const readMouse = () => {
    const r = mouse.read();
    io.mouseX += r.x - counts.x;
    // away from you counts up on the encoder; up the screen is down in y
    io.mouseY -= r.y - counts.y;
    counts = { x: r.x, y: r.y };
  };

  // ---- the windows -----------------------------------------------------------------------------------------------
  let letterWin: Win;
  let hardcopyWin: Win | null = null;
  const place = courier.place('you');
  const heading = place && place !== 'Home' ? place : 'Palo Alto';
  // the characters a key types (for the message: anything else is passed over)
  const typeableChar = (ch: string) => ch === '\n' || !!keyboard.keyFor(ch);
  const doc = new LetterDoc(courier, typeableChar, { heading, greeting: 'Dear friend,', closing: 'Yours,' });
  const icons = new Map<string, DeskIcon>();
  if (!v2) {
    letterWin = desk.add('letter', ALTO_TITLE, { x: 24, y: 40, w: 440, h: 470 });
    hardcopyWin = desk.add('hardcopy', 'Hardcopy', { x: 300, y: 446, w: 284, h: 150 });
  } else {
    // the icons on the left of the desktop, in the grid's squares; the letter's window over the rest (Star kept windows from overlapping)
    const add = (id: string, kind: IconKind, name: string, col: number, row: number) => {
      const r = squareRect(col, row);
      const ic: DeskIcon = { id, name, rect: r, picture: iconPicture(screen, kind, name), pictureName: `the ${name} icon’s picture` };
      desk.icons.push(ic);
      icons.set(id, ic);
    };
    add('letter', 'document', 'Letter', 0, 0);
    add('folder', 'folder', 'Notes', 0, 1);
    add('in', 'in-basket', 'In', 0, 3);
    add('out', 'out-basket', 'Out', 1, 3);
    add('drawer', 'file-drawer', 'Files', 1, 0);
    add('printer', 'printer', 'Printer', 0, 5);
    letterWin = desk.add('letter', 'Letter', { x: 3 * 72 + 8, y: 8, w: 1024 - 3 * 72 - 16, h: 792 });
  }
  // the content areas the letter (and the Hardcopy window's lines) are drawn in
  const letterArea: Rect = { x: letterWin.content.x, y: letterWin.content.y, w: letterWin.content.w, h: letterWin.content.h };
  const drawing = new LetterDrawing(screen, letterWin.picture, letterArea, letterWin.pictureName);
  const PRINT_BOX: Rect = { x: 12, y: 104, w: 140, h: 26 };
  const hcArea: Rect | null = hardcopyWin ? { x: hardcopyWin.content.x, y: hardcopyWin.content.y, w: hardcopyWin.content.w, h: PRINT_BOX.y - hardcopyWin.content.y - 4 } : null;
  const hcDrawing = hardcopyWin && hcArea ? new LetterDrawing(screen, hardcopyWin.picture, hcArea, hardcopyWin.pictureName) : null;

  // ---- the printer ---------------------------------------------------------------------------------------------
  const printing = new Printing(sim, v2 ? STAR_PRINTER : EARS_PRINTER);
  const hcParas = (): Para[] => [
    { role: 'heading', text: `Printer: ${printing.spec.name}, ${printing.printerAddress} on the Ether`, looks: { size: 12, align: 'left', underline: false } },
    { role: 'body', text: printing.status(), looks: { size: 12, align: 'left', underline: false } },
  ];

  // draw everything once, at once, then put it all on the screen
  drawing.update(doc.paras, doc.caret, { immediate: true });
  if (hardcopyWin && hcDrawing) {
    hcDrawing.update(hcParas(), null, { immediate: true });
    // the Print box: a frame, and its words
    const pic = hardcopyWin.picture;
    pic.fillRect(PRINT_BOX.x, PRINT_BOX.y, PRINT_BOX.w, PRINT_BOX.h, 1);
    pic.fillRect(PRINT_BOX.x + 2, PRINT_BOX.y + 2, PRINT_BOX.w - 4, PRINT_BOX.h - 4, 0);
    const label = new LetterDrawing(screen, pic, { x: PRINT_BOX.x + 4, y: PRINT_BOX.y + 3, w: PRINT_BOX.w - 8, h: PRINT_BOX.h - 6 }, hardcopyWin.pictureName);
    label.update([{ role: 'heading', text: 'Print the letter', looks: { size: 12, align: 'centre', underline: false } }], null, { immediate: true });
  }
  desk.composeNow();

  // ---- the program: every field, the keyboard handler and the window program -----------------------------------
  let lastKbd = [...io.kbd];
  let lastUtil = io.utilin;
  let drag: { win: Win; dx: number; dy: number } | null = null;
  let typed = 0;
  const shiftDown = () => bitDown('shift') || bitDown('shift-right');
  function bitDown(id: string): boolean {
    const k = keyboard.key(id);
    if (!k) return false;
    const b = bitOf(k);
    return b >= 0 && !((io.kbd[b >> 4] >> (15 - (b & 15))) & 1);
  }
  let lockOn = false;

  const redrawLetter = () => {
    const band = drawing.update(doc.paras, doc.caret);
    if (band) desk.show(letterWin, band);
  };
  const redrawHardcopy = () => {
    if (!hardcopyWin || !hcDrawing) return;
    const band = hcDrawing.update(hcParas(), null);
    if (band) desk.show(hardcopyWin, band);
  };

  /** The keyboard handler: keys that went down since the last field, as characters. */
  const keyHandler = (): { ch?: string; fn?: string; id: string }[] => {
    const out: { ch?: string; fn?: string; id: string }[] = [];
    for (const k of keyboard.layout.keys) {
      const b = bitOf(k);
      if (b < 0 || b >= BITS) continue;
      const w = b >> 4;
      const m = 0x8000 >> (b & 15);
      const was = !(lastKbd[w] & m);
      const now = !(io.kbd[w] & m);
      if (!now || was) continue;
      if (k.kind === 'shift') {
        if (k.shift === 'caps') lockOn = !lockOn;
        continue;
      }
      if (k.kind === 'space') out.push({ ch: ' ', id: k.id });
      else if (k.kind === 'char') {
        const shifted = shiftDown() || (lockOn && /^[a-z]$/.test(k.char ?? ''));
        out.push({ ch: shifted ? (k.alt ?? k.char) : k.char, id: k.id });
      } else out.push({ fn: k.fn, id: k.id });
    }
    lastKbd = [...io.kbd];
    return out;
  };

  const message = { typedRecorded: 0 };
  const afterTyping = () => {
    const n = doc.matched();
    if (n > message.typedRecorded) {
      message.typedRecorded = n;
      courier.record(
        'encode',
        'machine',
        v2 ? 'the Star: its keyboard into ASCII in the document, each letter BITBLTed from the font into screen memory' : 'the Alto: the keyboard’s bits read by the program into ASCII, each letter BITBLTed from the font into screen memory',
        doc.typedMessage().replace(/\n/g, ' '),
      );
    }
  };

  const onChar = (ch: string) => {
    doc.type(ch);
    typed++;
    redrawLetter();
    afterTyping();
    changed.emit();
  };

  const onFunction = (fn: string | undefined, id: string) => {
    if (fn === 'backspace') {
      doc.backspace();
      redrawLetter();
    } else if (fn === 'return') onChar('\n');
    else if (v2) starKey(id);
    changed.emit();
  };

  // ---- v1: the window program ---------------------------------------------------------------------------------
  const printBox = (): Rect | null => (hardcopyWin ? { x: hardcopyWin.rect.x + PRINT_BOX.x, y: hardcopyWin.rect.y + PRINT_BOX.y, w: PRINT_BOX.w, h: PRINT_BOX.h } : null);

  const selectParaAt = (x: number, y: number) => {
    const cy = y - letterWin.rect.y - letterArea.y;
    const p = drawing.paraAt(cy);
    if (p !== null && p !== doc.caret) {
      doc.caret = p;
      redrawLetter();
    }
  };

  const redDown = (x: number, y: number) => {
    if (v2) return starSelect(x, y);
    const w = desk.windowAt(x, y);
    if (!w) return;
    const wasFront = desk.frontWindow === w;
    if (!wasFront) desk.toFront(w);
    if (desk.onTitle(w, x, y)) {
      drag = { win: w, dx: x - w.rect.x, dy: y - w.rect.y };
      return;
    }
    // a click on a window behind only brings it forward
    if (!wasFront) return;
    if (w === letterWin) selectParaAt(x, y);
    const pb = printBox();
    if (w === hardcopyWin && pb && inRect(pb, x, y)) print();
  };

  const field = () => {
    // the display's vertical task: this field's cursor
    screen.cursor = { x: io.cursorX, y: io.cursorY };
    // the memory refresh task has been counting the mouse's steps; the keyboard handler copies them to the cursor, stopping at the edges
    readMouse();
    io.cursorX = Math.max(0, Math.min(W - 1, io.mouseX));
    io.cursorY = Math.max(0, Math.min(H - 1, io.mouseY));
    // the keys
    for (const k of keyHandler()) {
      if (k.ch !== undefined) onChar(k.ch);
      else onFunction(k.fn, k.id);
    }
    // the buttons: RED (v1) or SELECT (v2)
    const red = 0x8000 >> 13;
    const redNow = !(io.utilin & red);
    const redWas = !(lastUtil & red);
    lastUtil = io.utilin;
    if (redNow && !redWas) {
      redTrack.push(true);
      redDown(io.cursorX, io.cursorY);
      changed.emit();
    } else if (!redNow && redWas) {
      redTrack.push(false);
      if (drag) {
        drag = null;
        changed.emit();
      }
    }
    // a window being dragged follows the cursor, a move at a time: the next when the last BITBLTs are done
    if (drag && !screen.busy) {
      const to = desk.clampTo(drag.win, io.cursorX - drag.dx, io.cursorY - drag.dy);
      if (to.x !== drag.win.rect.x || to.y !== drag.win.rect.y) {
        desk.move(drag.win, to.x, to.y);
        changed.emit();
      }
    }
  };
  offs.push(sim.every(FIELD, field, v2 ? 'the Star reads its keyboard and mouse' : 'sixty times a second: the keyboard handler and the window program'));

  // ---- v2: the Star's desktop -----------------------------------------------------------------------------------
  const star: StarState | null = v2 ? { selected: null, mode: null, note: '' } : null;
  const setSelected = (ic: DeskIcon | null) => {
    if (!star || star.selected === ic) return;
    if (star.selected) {
      invertPicture(screen, star.selected.picture, `the ${star.selected.name} icon, unselected`);
      desk.showIcon(star.selected);
    }
    star.selected = ic;
    if (ic) {
      invertPicture(screen, ic.picture, `the ${ic.name} icon, selected`);
      desk.showIcon(ic);
    }
  };
  function starSelect(x: number, y: number): void {
    if (!star) return;
    if (star.mode) {
      // a MOVE or COPY waiting for its destination
      const what = star.selected;
      const mode = star.mode;
      star.mode = null;
      if (!what) return;
      const target = desk.iconAt(x, y);
      if (target && target.id === 'printer' && what.id === 'letter') {
        // "The printer absorbs the document, queuing it for printing", and the icon stays where it was
        star.note = `${mode === 'move' ? 'MOVE' : 'COPY'} to the printer: the letter is queued for printing; its icon stays where it was`;
        setSelected(null);
        print();
        return;
      }
      if (target) {
        star.note = `${target.name} does not take things on this bench`;
        return;
      }
      if (mode === 'copy') {
        star.note = 'COPY onto the desktop is not on this bench';
        return;
      }
      const sq = squareAt(x, y);
      const dest = sq ? squareRect(sq.col, sq.row) : null;
      const covered = dest && desk.windows.some((w) => !!(dest.x < w.rect.x + w.rect.w && dest.x + dest.w > w.rect.x && dest.y < w.rect.y + w.rect.h && dest.y + dest.h > w.rect.y));
      if (!dest || covered || desk.icons.some((i) => i !== what && i.rect.x === dest.x && i.rect.y === dest.y)) {
        star.note = 'MOVE: point at an empty square of the desktop';
        return;
      }
      setSelected(null);
      desk.moveIcon(what, dest.x, dest.y);
      star.note = `MOVE: the ${what.name} icon’s bits BITBLTed to the new square`;
      return;
    }
    const ic = desk.iconAt(x, y);
    if (ic) {
      setSelected(ic);
      star.note = `${ic.name} selected`;
      return;
    }
    setSelected(null);
    if (inRect(letterWin.rect, x, y)) selectParaAt(x, y);
  }
  function starKey(id: string): void {
    if (!star) return;
    const p = doc.paras[doc.caret];
    if (id === 'move' || id === 'copy') {
      if (!star.selected) {
        star.note = `${id.toUpperCase()}: select an icon first`;
        return;
      }
      star.mode = id;
      star.note = `${id.toUpperCase()}: point at where it goes and press SELECT`;
    } else if (id === 'center' && p) {
      doc.setLooks({ align: p.looks.align === 'centre' ? 'left' : 'centre' });
      redrawLetter();
    } else if (id === 'larger-smaller' && p) {
      doc.setLooks({ size: p.looks.size === 12 ? 24 : 12 });
      redrawLetter();
    } else if (id === 'underline' && p) {
      doc.setLooks({ underline: !p.looks.underline });
      redrawLetter();
    } else if (id === 'stop' && star.mode) {
      star.mode = null;
      star.note = 'STOP';
    } else star.note = `${keyboard.key(id)?.label ?? id}: not on this bench`;
  }

  // ---- printing, the courier, your friend ------------------------------------------------------------------------
  const jobReach = new Map<number, number>();
  let receivedTo = courier.message?.sent ?? 0;
  const friend = { state: 'waiting' as FriendState, since: 0 as Time, page: null as PrintedPage | null };

  function print(): void {
    const lines = doc.docLines(drawing.drawn);
    const job = printing.submit(lines);
    jobReach.set(job.n, doc.reachesTo());
    courier.record('hold', 'machine', v2 ? 'the letter, a document in the Star’s memory and on its disk' : 'the letter, a file on your Alto’s disk', `${job.bytes.toLocaleString('en-US')} bytes${job.fontBytes ? `, ${job.fontBytes.toLocaleString('en-US')} of them the fonts’ pictures at ${printing.spec.dpi} dots an inch` : ''}`);
    redrawHardcopy();
    changed.emit();
  }

  offs.push(
    printing.changed.on(() => {
      redrawHardcopy();
      changed.emit();
    }),
    printing.packet.on((e) => {
      const lane = e.from === 'you' ? lanes[0] : lanes[1];
      const other = e.from === 'you' ? lanes[1] : lanes[0];
      ether.send({ t0: e.t0, t1: e.t1, from: lane, to: other, label: `${e.kind} ${e.seq}${e.bytes ? ` (${e.bytes[1] - e.bytes[0]} bytes)` : ''}`, color: e.kind === 'data' ? '#ffb347' : '#7ee081' });
      if (e.kind !== 'data' || !e.bytes) return;
      // the message's characters in this packet have gone out from here
      const job = e.job;
      let to = -1;
      for (const a of job.messageAt) if (a.offset >= e.bytes[0] && a.offset < e.bytes[1]) to = Math.max(to, a.index + 1);
      if (e.seq === job.packets - 1) to = Math.max(to, jobReach.get(job.n) ?? -1);
      const m = courier.message;
      if (m && to > m.sent) {
        courier.advance(to - m.sent);
        courier.record('send', 'machine', v2 ? 'your Star’s Ethernet interface: packet by packet, each acknowledged' : 'your Alto’s Ethernet interface, by EFTP: one packet, then wait for its acknowledgment', `packet ${e.seq + 1} of ${job.packets}: bytes ${e.bytes[0]}–${e.bytes[1] - 1} of the file`);
        courier.record('carry', 'machine', v2 ? 'the Ethernet: 10 Mbit/s coax' : 'the Ether: the experimental Ethernet, 2.94 Mbit/s coax', `${e.bits} bits, ${formatDuration(e.t1 - e.t0)} on the cable, heard by every station; kept by ${printing.printerAddress}`);
      }
    }),
    printing.printed.on((page) => {
      // what the page shows of the message, from where the far end has got to
      const got = page.chars.filter((c) => c.message >= receivedTo).sort((a, b) => a.message - b.message);
      const seen = new Set<number>();
      let text = '';
      for (const c of got)
        if (!seen.has(c.message)) {
          seen.add(c.message);
          text += c.ch;
        }
      if (got.length) {
        receivedTo = Math.max(...got.map((c) => c.message)) + 1;
        courier.receive(text);
      }
      courier.record('hold', 'machine', v2 ? 'the print server' : 'EARS’s Alto', `the whole file, ${printing.jobs.find((j) => j.n === page.job)?.bytes.toLocaleString('en-US')} bytes`);
      courier.record('decode', 'machine', v2 ? 'the print server’s laser printer: each character’s picture from its font, at 300 dots an inch' : 'EARS: the character generator lays each character’s picture, from the fonts sent with the file, at 500 dots an inch', page.chars.filter((c) => c.message >= 0).map((c) => c.ch).join(''));
      // your friend comes for it
      if (page.chars.some((c) => c.message >= 0) && friend.state !== 'walking' && friend.state !== 'reading') {
        friend.state = 'walking';
        friend.since = sim.now;
        friend.page = page;
        later(FRIEND_WALK, () => {
          friend.state = 'reading';
          friend.since = sim.now;
          courier.record('deliver', 'person', 'your friend, from the printer’s tray', `page ${page.number}, printed at ${page.dpi} dots an inch`);
          const words = page.text.split(/\s+/).filter(Boolean).length;
          later(sec(2 + words / 4), () => {
            friend.state = 'read';
            friend.since = sim.now;
            courier.record('understand', 'person', 'your friend', page.chars.filter((c) => c.message >= 0).map((c) => c.ch).join('').replace(/\n/g, ' '));
            changed.emit();
          }, 'your friend reads the letter');
          changed.emit();
        }, 'your friend walks to the printer');
      }
      changed.emit();
    }),
  );

  // ---- Wire lens ----------------------------------------------------------------------------------------------------
  wire.span = ms(120);
  const bltTrack = wire.track({ id: 'bitblt', label: 'BITBLT running (each one marked)', kind: 'digital', high: 'copying', low: 'idle', color: '#6fd3ff' });
  const redTrack = wire.track({ id: 'red', label: v2 ? 'Mouse: SELECT button' : 'Mouse: RED button', kind: 'digital', high: 'down', low: 'up', color: '#ff8a65' });
  const txTrack = wire.track({ id: 'tx', label: v2 ? 'Your Star’s Ethernet transmitter' : 'Your Alto’s Ethernet transmitter', kind: 'digital', high: 'sending', low: 'quiet', color: '#ffb347' });
  const lanes = [v2 ? `Your Star (${printing.youAddress})` : `Your Alto (${printing.youAddress})`, `${v2 ? 'The print server' : 'EARS'} (${printing.printerAddress})`];
  const ether = wire.sequence({ id: 'eftp', label: v2 ? 'The letter to the print server, packet by packet' : 'The letter to EARS by EFTP: each packet, then its acknowledgment', lanes });
  bltTrack.push(false);
  redTrack.push(false);
  txTrack.push(false);
  offs.push(
    printing.segment.burstStarted.on((b) => b.port === printing.you && txTrack.push(true, b.t0)),
    printing.segment.burstEnded.on((b) => b.port === printing.you && txTrack.push(false, b.t1)),
  );

  // ---- Paper lens: every BITBLT ----------------------------------------------------------------------------------
  paper.define('Every BITBLT the program issued (its table)', [
    { key: 'what', label: 'What', predict: false },
    { key: 'fn', label: 'FUNCTION', hint: '4 × source type + operation: 0 Replace, 1 Paint, 2 Invert, 3 Erase; +4 complement, +8 AND gray, +12 gray (octal)' },
    { key: 'from', label: 'Source', predict: false },
    { key: 'slx', label: 'SLX, STY', predict: false },
    { key: 'dlx', label: 'DLX, DTY', predict: false },
    { key: 'size', label: 'DW × DH', predict: false },
    { key: 'wpl', label: 'Words a line', hint: 'the destination words each scan line touches: from DLX ÷ 16 to (DLX + DW − 1) ÷ 16' },
    { key: 'words', label: 'Words', hint: 'words a line × lines (DH)' },
    { key: 'order', label: 'Order', hint: 'down the lines, or up them when a block moves down within one bit map' },
    { key: 'cycles', label: 'Cycles', hint: 'HW79’s timing: 240 to set up; a line 14–21; a word 23 to move (13 to store a constant), more for skew, gray and edges' },
  ]);
  offs.push(
    screen.finished.on((r: BltRecord) => {
      bltTrack.push(true, r.t0);
      bltTrack.push(false, r.t1);
      bltTrack.mark(r.t0, r.t1, r.purpose === 'glyph' ? r.label.replace('the letter ', '') : r.purpose, 1);
      paper.row({
        what: r.label,
        fn: '0' + r.fn.toString(8),
        from: r.from,
        slx: r.src ? `${r.src.x}, ${r.src.y}` : '—',
        dlx: `${r.dst.x}, ${r.dst.y}`,
        size: `${r.dst.w} × ${r.dst.h}`,
        wpl: r.wordsPerLine,
        words: r.words,
        order: r.order.vertical === 'up' ? 'up' : 'down',
        cycles: r.cycles,
      });
    }),
    screen.finished.on(() => changed.emit()),
  );

  // ---- auto-carry: an auto-operator types the message and prints it ---------------------------------------------------
  let auto = false;
  let autoTimer: EventHandle | null = null;
  const at = (t: Time, fn: () => void, label: string) => {
    const h = sim.at(t, () => {
      timers.delete(h);
      if (auto) fn();
    }, label);
    timers.add(h);
    return h;
  };

  const pointTo = (x: number, y: number) => {
    readMouse();
    const dx = x - io.mouseX;
    const dy = y - io.mouseY;
    if (!dx && !dy) return;
    // move the mouse so each encoder lands in the middle of the count wanted (counts are whole steps:
    // X counts up to the right; Y counts up away from you, and away from you is up the screen)
    const t = mouse.variant.transducer;
    const perTurn = t.kind === 'encoder' ? t.countsPerTurn : 1;
    const exact = (i: 0 | 1) => (mouse.wheels[i].angle / (2 * Math.PI)) * perTurn;
    const ex = exact(0);
    const ey = exact(1);
    const moveX = Math.floor(ex) + dx + 0.5 - ex;
    const moveY = Math.floor(ey) - dy + 0.5 - ey;
    mouse.move((moveX * INCH) / ALTO.mouseCountsPerInch, (-moveY * INCH) / ALTO.mouseCountsPerInch);
    changed.emit();
  };
  const button = (i: number, down: boolean) => mouse.press(i, down);

  /** A point on a window's title bar that no window in front covers. */
  const titlePoint = (w: Win): { x: number; y: number } => {
    const y = w.rect.y + 8;
    for (let x = w.rect.x + 40; x < w.rect.x + w.rect.w - 4; x += 12) if (desk.windowAt(x, y) === w) return { x, y };
    return { x: w.rect.x + 40, y };
  };

  /** Click with the RED (SELECT) button at a screen point: point, press, let go, as a hand would, a field or two apart. */
  const clickAt = (t: Time, x: number, y: number): Time => {
    at(t, () => pointTo(x, y), 'the auto-operator points');
    at(t + ms(60), () => button(0, true), 'the auto-operator presses the button');
    at(t + ms(160), () => button(0, false), 'the auto-operator lets go');
    return t + ms(260);
  };

  const sendAll = (maxChars?: number) => {
    if (courier.allSent && doc.complete) return;
    auto = true;
    let t = sim.now;
    // put the caret in the body: (v1) bring the letter's window forward by its title, then click into the body
    if (!v2 && desk.frontWindow !== letterWin) {
      const tp = titlePoint(letterWin);
      t = clickAt(t, tp.x, tp.y);
    }
    if (doc.caret !== doc.body) {
      const bodyLine = drawing.drawn.find((l) => l.para === doc.body);
      at(t, () => {
        // where the body is now (the window may have moved)
        const by = letterWin.rect.y + letterArea.y + (bodyLine ? bodyLine.top + 4 : 40);
        pointTo(letterWin.rect.x + letterArea.x + 30, by);
      }, 'the auto-operator points at the body');
      at(t + ms(60), () => button(0, true), 'the auto-operator presses the button');
      at(t + ms(160), () => button(0, false), 'the auto-operator lets go');
      t += ms(260);
    }
    // take back anything typed that is not the message, then type the next characters
    const extra = doc.paras[doc.body].text.length - doc.matched();
    for (let k = 0; k < extra; k++) {
      at(t, () => keyboard.tap('bs', TYPIST.hold), 'the auto-operator backs up');
      t += TYPIST.interval;
    }
    let n = 0;
    const max = maxChars ?? Infinity;
    // what is still to type of the message, as this keyboard types it
    const text = doc.rest();
    for (const ch of text) {
      if (n >= max) break;
      const k = ch === '\n' ? { key: keyboard.layout.keys.find((x) => x.fn === 'return')!, alt: false } : keyboard.keyFor(ch);
      n++;
      if (!k) continue;
      const id = k.key.id;
      if (k.alt) {
        at(t, () => keyboard.press('shift', true, 'auto'), 'the auto-operator holds SHIFT');
        at(t + ms(30), () => keyboard.tap(id, TYPIST.hold), `the auto-operator types ${ch}`);
        at(t + ms(30) + TYPIST.hold + ms(30), () => keyboard.press('shift', false, 'auto'), 'the auto-operator lets SHIFT go');
        t += TYPIST.interval + ms(60);
      } else {
        at(t, () => keyboard.tap(id, TYPIST.hold), `the auto-operator types ${ch === ' ' ? 'a space' : ch}`);
        t += TYPIST.interval;
      }
    }
    // then print: v1 the Print box in the Hardcopy window; v2 the letter's icon MOVEd onto the printer
    t += ms(400);
    autoTimer = at(t, () => {
      autoTimer = null;
      let tt = sim.now;
      if (!v2) {
        // the Hardcopy window forward by its title, then a click on Print
        if (desk.frontWindow !== hardcopyWin) {
          const tp = titlePoint(hardcopyWin!);
          tt = clickAt(tt, tp.x, tp.y);
        }
        at(tt, () => {
          const pb = printBox()!;
          pointTo(pb.x + pb.w / 2, pb.y + pb.h / 2);
        }, 'the auto-operator points at Print');
        at(tt + ms(60), () => button(0, true), 'the auto-operator presses the button');
        at(tt + ms(160), () => button(0, false), 'the auto-operator lets go');
        tt += ms(260);
      } else {
        const L = icons.get('letter')!.rect;
        const P = icons.get('printer')!.rect;
        tt = clickAt(tt, L.x + L.w / 2, L.y + L.h / 2);
        at(tt, () => keyboard.tap('move', TYPIST.hold), 'the auto-operator presses MOVE');
        tt = clickAt(tt + ms(200), P.x + P.w / 2, P.y + P.h / 2);
      }
      at(tt, () => {
        auto = false;
        changed.emit();
      }, 'the auto-operator is done');
    }, 'the auto-operator prints the letter');
    changed.emit();
  };

  const dragWindow = (id: string, x: number, y: number, duration: Time = ms(900)): Time => {
    const w = desk.windows.find((d) => d.id === id);
    if (!w) return sim.now;
    auto = true;
    let t = sim.now;
    const tp = titlePoint(w);
    const gx = tp.x - w.rect.x;
    const gy = tp.y - w.rect.y;
    at(t, () => pointTo(tp.x, tp.y), 'the hand points at the title bar');
    at(t + ms(60), () => button(0, true), 'RED down on the title bar');
    t += ms(120);
    const steps = Math.max(1, Math.round(duration / ms(50)));
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      at(t + (duration * k) / steps, () => pointTo(Math.round(tp.x + (x + gx - tp.x) * f), Math.round(tp.y + (y + gy - tp.y) * f)), 'the hand moves the mouse');
    }
    t += duration + ms(80);
    at(t, () => button(0, false), 'RED let go');
    at(t + ms(20), () => {
      auto = false;
      changed.emit();
    }, 'the drag is done');
    return t;
  };

  const moveIcon = (id: string, to: { col: number; row: number } | { icon: string }, key: 'move' | 'copy' = 'move'): Time => {
    const ic = icons.get(id);
    if (!ic) return sim.now;
    auto = true;
    let t = clickAt(sim.now, ic.rect.x + ic.rect.w / 2, ic.rect.y + ic.rect.h / 2);
    at(t, () => keyboard.tap(key, TYPIST.hold), `the hand presses ${key.toUpperCase()}`);
    t += ms(200);
    const dest = 'icon' in to ? icons.get(to.icon)!.rect : squareRect(to.col, to.row);
    t = clickAt(t, dest.x + dest.w / 2, dest.y + dest.h / 2);
    at(t, () => {
      auto = false;
      changed.emit();
    }, 'the move is done');
    return t;
  };

  const adapter = buildAdapter(version, (o) => sendAll(o?.maxChars));

  // ---- state ------------------------------------------------------------------------------------------------------
  const stats = (): I4Stats => ({
    blts: screen.totals.blts,
    wordsWritten: screen.totals.words,
    moves: screen.totals.moves,
    typed,
    jobs: printing.jobs.length,
    pages: printing.pages.length,
    lastJob: printing.jobs[printing.jobs.length - 1] ?? null,
  });

  const state = (): Record<string, unknown> => {
    const last = screen.lastToScreen();
    const s: Record<string, unknown> = {
      version,
      screen: `${W} × ${H} dots, ${(screen.memory.words.length).toLocaleString('en-US')} words of memory${v2 ? '' : ` of ${ALTO.memoryWords.toLocaleString('en-US')}`}`,
      cursor: `${io.cursorX}, ${io.cursorY}`,
      'BITBLTs so far': screen.totals.blts,
      'last BITBLT to the screen': last ? `${last.label}: ${last.dst.w} × ${last.dst.h} at ${last.dst.x}, ${last.dst.y}` : '—',
      'message typed': `${doc.matched()} characters`,
      printer: printing.status(),
      friend: friend.state,
    };
    if (!v2) s['windows'] = desk.windows.map((w) => `${w.title} at ${w.rect.x}, ${w.rect.y}`).join('; ');
    if (star) s['selected'] = star.selected?.name ?? 'nothing';
    return s;
  };

  return {
    version,
    changed,
    screen,
    desk,
    doc,
    io,
    mouse,
    keyboard,
    printing,
    letterWin,
    hardcopyWin,
    star,
    printBox,
    friend,
    get dragging() {
      return drag?.win ?? null;
    },
    pointTo,
    button,
    looks(patch, role) {
      const i = role ? doc.paras.findIndex((p) => p.role === role) : doc.caret;
      if (i < 0) return;
      doc.setLooks(patch, i);
      redrawLetter();
      changed.emit();
    },
    print,
    sendAll,
    dragWindow,
    moveIcon,
    stopAuto() {
      auto = false;
      sim.cancel(autoTimer);
      keyboard.releaseAll('auto');
      changed.emit();
    },
    get autoRunning() {
      return auto;
    },
    get idle() {
      return !screen.busy && !printing.busy && !auto;
    },
    stats,
    adapter,
    state,
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      timers.clear();
      screen.dispose();
      printing.dispose();
      keyboard.dispose();
      mouse.dispose();
      changed.clear();
    },
  };
}

/** For the Then panel and the wall: EARS's page time and resolution as text. */
export const EARS_TEXT = `${EARS.dpi} dots an inch, a page a second`;

/**
 * A3b · the typewriter and QWERTY (1874): the Sholes & Glidden Type-Writer,
 * headless. Built from the library parts born here:
 *
 *   keyboard (QWERTY, 44 keys)  → each key lever swings its typebar
 *   typebar basket (44 bars)    → the head strikes up through the ribbon onto the underside of the platen
 *   carriage and platen         → the escapement lets the carriage step one space as the key comes up;
 *                                 the treadle cord first turns the platen a line, then draws the carriage back
 *
 * Capitals only: the 1874 machine had no shift (the Remington No. 2 brought it
 * in 1878). Two bars in the air together can tangle; nothing prints until you
 * clear them, but the escapement still steps, leaving a gap.
 *
 * The message (spec 1.5): the typewriter mechanizes WRITE only. It makes a
 * clean, legible page; a messenger boy has to carry the page.
 */
import { stripAccents, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { boolSignal, numSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import {
  createCarriage,
  createTypebars,
  SHOLES_GLIDDEN_BASKET,
  SHOLES_GLIDDEN_CARRIAGE,
  SHOLES_GLIDDEN_TYPEBARS,
  type Carriage,
  type TypebarBasket,
} from '../../parts/carriage';
import { createKeyboard, layout, SG_PARAGRAPH, type Keyboard, type KeyDef } from '../../parts/keyboard';

/** The auto-typist's pace: about 30 words a minute, what telegraph operators reached on the machine (Yasuoka & Yasuoka 2011). */
export const TYPIST_WPM = 30;
/** A key held down by a typist, µs (assumed). */
const KEY_HOLD = ms(70);
/** Finding the treadle with a foot and working it, µs (assumed). */
export const TREADLE_PRESS = ms(260);
/** From the last letter to the page in the messenger's hand: out of the machine, folded, handed over (assumed). */
export const PAGE_OUT = sec(40);
/** Across town, km (assumed). */
export const DELIVER_KM = 1.2;

const SG = layout('sholes-glidden-1874');
const SG_CHARS = new Set(SG.keys.filter((k) => k.kind === 'char').map((k) => k.char));

/** What the 1874 machine can put on paper for one character of the text ('' if it has no key for it). */
export function typedForm(ch: string): string {
  if (ch === '\n' || ch === '\r') return '\n';
  if (ch === '\t' || ch === ' ' || ch === ' ') return ' ';
  if (ch === '1') return 'I'; // no 1 or 0 on the S&G: typists used I and O
  if (ch === '0') return 'O';
  const up = stripAccents(ch.toUpperCase());
  return SG_CHARS.has(up) ? up : '';
}

/** The text as the 1874 machine types it: capitals, I for 1, O for 0, no characters it has no key for; '\r\n' as one return. */
export function asTyped(text: string): string {
  return Array.from(text.replace(/\r\n/g, '\n'))
    .map(typedForm)
    .join('');
}

export type PageFate = 'in the machine' | 'with the messenger' | 'delivered';

export interface TypewriterStats {
  /** Characters struck onto the page (letters, signs, spaces). */
  chars: number;
  /** Words of the message typed. */
  words: number;
  /** From the first key to the last, µs (null before anything is typed). */
  elapsed: Time | null;
  wpm: number | null;
  tangles: number;
  /** Keys struck that were not the next letter of the message. */
  errors: number;
  bells: number;
  returns: number;
}

export interface PageState {
  fate: PageFate;
  departs: Time | null;
  arrives: Time | null;
  deliveredAt: Time | null;
  destination: string;
  /** What went with the messenger. */
  text: string;
}

export interface TypewriterModel extends StationModel {
  readonly keyboard: Keyboard;
  readonly basket: TypebarBasket;
  readonly carriage: Carriage;
  /** The treadle, 0 up – 1 down (the view reads it). */
  readonly treadle: Motion;
  /** Work the treadle: line feed, then carriage return. */
  pressTreadle(): void;
  /** Reach in and pull tangled typebars apart. */
  clearJam(): boolean;
  /** Put a fresh sheet in and start the copy over (the old sheet is kept). */
  newSheet(): void;
  /** Type one character of text at the keys (a person or the auto-typist): returns false if the machine has no key for it. */
  typeChar(ch: string, by?: 'hand' | 'auto'): boolean;
  /** Take the page out and hand it to a messenger boy. */
  sendPage(): boolean;
  /** The auto-typist types the rest of the message and sends the page (auto-carry). */
  typeAll(): void;
  stopTypist(): void;
  readonly typing: boolean;
  /** The auto-typist's speed, words (five strokes) a minute. */
  typistWpm: number;
  /** The next thing the message wants on the page, in the machine's form ('\n' a return), or null when it is all on the page. */
  expected(): string | null;
  /** The page in the machine is a clean copy of the whole message: every letter right, no tangle. */
  pageIsClean(): boolean;
  /** What the copy on this sheet should read so far, and in full. */
  copy(): { typed: string; whole: string; errors: number; tangles: number };
  stats(): TypewriterStats;
  readonly page: PageState;
  /** Where the messenger takes the page ('your friend', or 'the telegraph office' in the mission), and whether the far end then has it. */
  setDestination(where: string, receive: boolean): void;
  /** Fires whenever anything the HUD shows changes. */
  readonly changed: Emitter<void>;
}

interface Want {
  /** The machine's form of this character ('\n' a return). */
  f: string;
  /** The message index just past it. */
  end: number;
  /** Message characters it covers (2 for CR LF). */
  n: number;
}

export function createTypewriter(ctx: ModelContext): TypewriterModel {
  const { sim, courier, wire, paper } = ctx;
  const p = ctx.params;
  let wpm = typeof p.wpm === 'number' ? p.wpm : TYPIST_WPM;
  const keyboard = createKeyboard(sim, SG, { travel: ms(14) });
  const basket = createTypebars(sim, { slots: SHOLES_GLIDDEN_BASKET, ...SHOLES_GLIDDEN_TYPEBARS });
  const carriage = createCarriage(sim, SHOLES_GLIDDEN_CARRIAGE);
  const treadle = new Motion(sim, 0);
  const changed = new Emitter<void>();

  // ---- the copy: what this visit has to type, and how far this sheet has got --------------------------
  let msgId: string | null = null;
  let wants: Want[] = [];
  let cursor = 0;
  let sheetText = '';
  let sheetErrors = 0;
  let tanglesAtSheet = 0;
  let errorsTotal = 0;
  let firstKeyAt: Time | null = null;
  let lastKeyAt: Time | null = null;
  let charsTyped = 0;
  let wordsTyped = 0;
  let destination = 'your friend';
  let receiveOnDelivery = true;
  const page: PageState = { fate: 'in the machine', departs: null, arrives: null, deliveredAt: null, destination, text: '' };

  const plan = () => {
    const m = courier.message;
    msgId = m?.id ?? null;
    wants = [];
    cursor = 0;
    sheetText = '';
    sheetErrors = 0;
    tanglesAtSheet = basket.tangles;
    if (!m) return;
    const cs = Array.from(m.text);
    for (let i = m.sent; i < cs.length; i++) {
      if (cs[i] === '\r' && cs[i + 1] === '\n') {
        wants.push({ f: '\n', end: i + 2, n: 2 });
        i++;
        continue;
      }
      wants.push({ f: typedForm(cs[i]), end: i + 1, n: 1 });
    }
  };
  plan();

  const ensurePlan = () => {
    if ((courier.message?.id ?? null) !== msgId) plan();
  };

  /** Pass over characters the machine has no key for: they are left out of the copy (the message moves on past them). */
  const skipUntypeable = (onlyIfLast = false) => {
    if (onlyIfLast && wants.slice(cursor).some((w) => w.f !== '')) return;
    const m = courier.message;
    while (cursor < wants.length && wants[cursor].f === '') {
      const w = wants[cursor++];
      if (m && w.end > m.sent) courier.advance(w.end - m.sent);
    }
  };

  const expected = (): string | null => {
    ensurePlan();
    for (let k = cursor; k < wants.length; k++) if (wants[k].f) return wants[k].f;
    return null;
  };

  /** The page took `got` (a newline for a return): is it the next thing the copy needs? */
  const takes = (got: string) => {
    ensurePlan();
    skipUntypeable();
    const want = cursor < wants.length ? wants[cursor].f : null;
    if (want === null) {
      if (got !== ' ' && got !== '\n') {
        sheetErrors++; // more than the message: not part of the copy
        errorsTotal++;
      }
      return;
    }
    const ok = got === want || (got === '\n' && want === ' ') || (got === ' ' && want === '\n');
    if (!ok) {
      sheetErrors++;
      errorsTotal++;
      return;
    }
    const w = wants[cursor++];
    sheetText += got;
    if (want === ' ' || want === '\n') wordsTyped++;
    const m = courier.message;
    if (m && w.end > m.sent) courier.advance(w.end - m.sent);
    skipUntypeable(true);
    if (cursor >= wants.length) wordsTyped++;
    courier.record('write', 'machine', 'the Sholes & Glidden typewriter', sheetText.replace(/\n/g, ' / '));
  };

  // ---- Wire lens: no wire; these are the machine's own motions --------------------------------------------
  wire.span = sec(8);
  const keysDown = boolSignal(sim, 'a key down', false);
  const atPlaten = boolSignal(sim, 'a typebar at the platen', false);
  const carriagePos = numSignal(sim, 'carriage', 0);
  const linePos = numSignal(sim, 'line', 0);
  wire.track({ id: 'keys', label: 'Keys', kind: 'digital', high: 'down', low: 'up', color: '#ffb347' }).bind(keysDown);
  const strikeTrack = wire.track({ id: 'typebar', label: 'Typebar at the platen', kind: 'digital', high: 'strike', low: 'rest', color: '#7ee081' });
  strikeTrack.bind(atPlaten);
  const carTrack = wire.track({
    id: 'carriage',
    label: 'Carriage (spaces from margin)',
    kind: 'analog',
    unit: 'sp',
    min: 0,
    max: SHOLES_GLIDDEN_CARRIAGE.columns,
    color: '#6fd3ff',
    interp: 'linear',
  });
  carTrack.bind(carriagePos);
  wire.track({ id: 'line', label: 'Platen (line)', kind: 'analog', unit: 'line', min: 0, max: 12, color: '#c9a2ff', interp: 'linear' }).bind(linePos);

  // ---- Paper lens: one row per key ---------------------------------------------------------------------
  paper.define('Key strokes', [
    { key: 'key', label: 'Key', hint: 'the key pressed (⏎ is the treadle)' },
    { key: 'bar', label: 'Typebar', hint: 'its slot in the basket of 44, counted round from T at the back' },
    { key: 'state', label: 'Bar', hint: 'what the typebar did: printed, tangled with another, or no bar (the spacer bar, the treadle)' },
    { key: 'column', label: 'Carriage', hint: 'the letter space the carriage stands at after the stroke (1 = the left margin)' },
    { key: 'line', label: 'Line', hint: 'the line the platen holds at the printing point' },
    { key: 'note', label: 'Note', predict: false },
  ]);
  const row = (key: string, bar: string | number, state: string, note = '') =>
    paper.row({ key, bar, state, column: carriage.column + 1, line: carriage.line + 1, note });

  // ---- the mechanism ---------------------------------------------------------------------------------------
  const down = new Set<string>();
  const struckBy = new Map<number, string>(); // typebar slot → the key that swung it
  keyboard.pressed.on(({ key, t, by }) => {
    down.add(key.id);
    keysDown.set(true);
    firstKeyAt ??= t;
    lastKeyAt = t;
    if (by === 'hand' && auto.running) auto.stop();
    if (key.kind === 'char' && key.char) {
      const bar = basket.swing(key.char);
      if (bar) struckBy.set(bar.slot, key.id);
    }
    changed.emit();
  });
  keyboard.released.on(({ key }) => {
    down.delete(key.id);
    keysDown.set(down.size > 0);
    // the escapement: as the key comes up, the dog lets the rack go one tooth
    if (key.kind === 'char' || key.kind === 'space') {
      carriage.advance();
      if (key.kind === 'space') {
        charsTyped++;
        takes(' ');
        row('space', '—', 'no bar', 'the spacer bar works only the escapement');
      }
    }
    changed.emit();
  });
  basket.struck.on(({ bar, t }) => {
    const s = carriage.print(bar.char);
    charsTyped++;
    atPlaten.set(true);
    sim.at(t + SHOLES_GLIDDEN_TYPEBARS.timing.dwellUs, () => atPlaten.set(false), 'the bar leaves the platen');
    strikeTrack.mark(t, t + SHOLES_GLIDDEN_TYPEBARS.timing.dwellUs + ms(40), bar.char === SG_PARAGRAPH ? '¶' : bar.char, 1);
    takes(bar.char);
    row(struckBy.get(bar.slot) ?? bar.char, bar.slot, 'printed', `column ${s.column + 1}`);
    changed.emit();
  });
  basket.tangled.on(({ a, b }) => {
    row(`${a.char}+${b.char}`, `${a.slot}/${b.slot}`, 'tangled', `${basket.slotDistance(a.slot, b.slot)} slots apart in the basket`);
    changed.emit();
  });
  carriage.events.on((e) => {
    if (e.kind === 'return') {
      carriagePos.set(e.from ?? carriage.column);
      sim.after(e.duration ?? 0, () => carriagePos.set(Math.round(carriage.position())), 'the carriage reaches the margin');
    } else carriagePos.set(carriage.column);
    if (e.kind === 'feed') sim.after(e.duration ?? 0, () => linePos.set(carriage.line), 'the platen has turned');
    if (e.kind === 'bell') row('(bell)', '—', '—', `${SHOLES_GLIDDEN_CARRIAGE.columns - carriage.column} spaces to the margin`);
    changed.emit();
  });

  const pressTreadle = () => {
    if (treadle.moving && treadle.target === 1) return;
    treadle.go(1, ms(120), 'in');
    const total = carriage.returnAndFeed();
    sim.after(Math.max(ms(150), total * 0.6), () => treadle.go(0, ms(250), 'out'), 'the foot comes off the treadle');
    firstKeyAt ??= sim.now;
    lastKeyAt = sim.now;
    takes('\n');
    row('⏎', '—', 'no bar', 'the treadle: the platen turns a line, then the cord draws the carriage back');
    changed.emit();
  };

  const clearJam = () => {
    const ok = basket.clear();
    if (ok) row('(clear)', '—', 'pulled apart', 'the typist reaches in and frees the bars');
    changed.emit();
    return ok;
  };

  /** A fresh sheet; `restart` starts the copy over from this visit's first letter. */
  const freshSheet = (restart: boolean) => {
    carriage.newSheet();
    linePos.set(0);
    carriagePos.set(0);
    if (restart) {
      cursor = 0;
      wordsTyped = 0;
    }
    sheetText = '';
    sheetErrors = 0;
    tanglesAtSheet = basket.tangles;
    if (page.fate === 'delivered') page.fate = 'in the machine';
    changed.emit();
  };

  // ---- typing a character of text at the keys ------------------------------------------------------------
  const keyFor = (f: string): KeyDef | undefined =>
    f === ' ' ? keyboard.defs.find((d) => d.kind === 'space') : keyboard.defs.find((d) => d.kind === 'char' && d.char === f);
  const typeChar = (ch: string, by: 'hand' | 'auto' = 'hand'): boolean => {
    const f = typedForm(ch);
    if (f === '\n') {
      pressTreadle();
      return true;
    }
    const k = f ? keyFor(f) : undefined;
    if (!k) return false;
    if (by === 'auto') return keyboard.tap(k.id, KEY_HOLD, 'auto');
    if (!keyboard.press(k.id, true, 'hand')) return false;
    sim.after(KEY_HOLD, () => keyboard.press(k.id, false, 'hand'), 'the finger lifts');
    return true;
  };

  // ---- the messenger ------------------------------------------------------------------------------------
  let delivery: EventHandle | null = null;
  const sendPage = (): boolean => {
    const text = sheetText;
    if (!text.trim() || page.fate === 'with the messenger') return false;
    const departs = sim.now + PAGE_OUT;
    const arrives = departs + travelTime(DELIVER_KM, 'messenger-boy');
    Object.assign(page, { fate: 'with the messenger', departs, arrives, deliveredAt: null, destination, text });
    courier.record('hold', 'machine', 'the typed page', `${carriage.lines().filter(Boolean).length} typed lines, all capitals`);
    // the page has left the machine: the next words go on a fresh sheet
    carriage.newSheet();
    sheetText = '';
    sheetErrors = 0;
    tanglesAtSheet = basket.tangles;
    linePos.set(0);
    carriagePos.set(0);
    sim.cancel(delivery);
    delivery = sim.at(
      arrives,
      () => {
        delivery = null;
        page.fate = 'delivered';
        page.deliveredAt = sim.now;
        const flat = text.replace(/\n/g, ' ');
        courier.record('carry', 'person', 'a messenger boy', 'the typed page, folded, on foot');
        courier.record('deliver', 'person', 'a messenger boy', `the page, to ${destination}`);
        if (receiveOnDelivery) {
          const got = courier.message?.received ?? '';
          courier.receive(got && !/\s$/.test(got) ? ' ' + flat : flat);
          courier.record('understand', 'person', 'your friend', flat);
        }
        changed.emit();
      },
      'the messenger boy arrives',
    );
    changed.emit();
    return true;
  };

  // ---- the auto-typist (Learn demos, auto-carry): types through the real keys ------------------------------
  const auto = (() => {
    let handle: EventHandle | null = null;
    let left = 0;
    const strokeUs = () => 60e6 / (wpm * 5);
    const o = {
      running: false,
      start(maxChars: number) {
        o.stop();
        left = maxChars;
        o.running = true;
        handle = sim.after(ms(400), step, 'the typist starts');
      },
      stop() {
        sim.cancel(handle);
        handle = null;
        o.running = false;
      },
    };
    const step = () => {
      handle = null;
      if (!o.running) return;
      if (basket.isJammed) {
        clearJam();
        handle = sim.after(sec(2), step, 'the typist frees the bars');
        return;
      }
      if (sheetErrors > 0) {
        // a wrong letter on the page: a careful typist starts a fresh sheet
        freshSheet(true);
        handle = sim.after(sec(8), step, 'the typist puts in a fresh sheet');
        return;
      }
      ensurePlan();
      if (left > 0 && cursor < wants.length && wants[cursor].f === '') {
        // a character the machine has no key for: left out
        left -= wants[cursor].n;
        const m = courier.message;
        const w = wants[cursor++];
        if (m && w.end > m.sent) courier.advance(w.end - m.sent);
        handle = sim.after(0, step, 'the typist skips a character');
        return;
      }
      const want = cursor < wants.length ? wants[cursor].f : null;
      if (want === null || left <= 0) {
        o.running = false;
        sendPage();
        changed.emit();
        return;
      }
      if (carriage.sheetFull) {
        freshSheet(false);
        handle = sim.after(sec(8), step, 'the typist puts in a fresh sheet');
        return;
      }
      if (want === ' ' || want === '\n') {
        // a typist ends the line at a word break when the next word won't fit
        let word = 0;
        for (let k = cursor + 1; k < wants.length && wants[k].f !== ' ' && wants[k].f !== '\n'; k++) if (wants[k].f) word++;
        if (want === '\n' || carriage.column + 1 + word > SHOLES_GLIDDEN_CARRIAGE.columns - 1) {
          left -= wants[cursor].n;
          pressTreadle();
          handle = sim.after(
            TREADLE_PRESS + carriage.spec.feedUs + carriage.spec.returnFixedUs + carriage.spec.returnUsPerColumn * SHOLES_GLIDDEN_CARRIAGE.columns,
            step,
            'the typist returns',
          );
          return;
        }
      } else if (carriage.atMargin) {
        pressTreadle(); // a word longer than the line: break it
        handle = sim.after(TREADLE_PRESS + ms(700), step, 'the typist returns');
        return;
      }
      left -= wants[cursor].n;
      typeChar(want, 'auto');
      handle = sim.after(strokeUs(), step, 'the typist strikes');
    };
    return o;
  })();

  // ---- the adapter (spec 2.2b) ----------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'machine', // the typewriter forms every letter; a person works the keys
    encode: 'none', // no code: the letters are the letters
    send: 'none', // nothing leaves the machine by itself
    carry: 'person', // a messenger boy carries the page
    route: 'none',
    hold: 'machine', // the typed page
    deliver: 'person',
    decode: 'none',
    understand: 'person',
    reply: 'none',
  };
  const encode = (text: string): Unit[] => {
    const out: Unit[] = [];
    for (const ch of Array.from(text.replace(/\r\n/g, '\n'))) {
      const f = typedForm(ch);
      if (f === '\n') out.push({ char: '\n', code: 'return (treadle)', kind: 'control' });
      else if (f === ' ') out.push({ char: ' ', code: 'spacer bar', kind: 'char' });
      else if (f) out.push({ char: f, code: `key ${f}, typebar ${basket.bar(f)?.slot ?? '?'}`, kind: 'char' });
    }
    return out;
  };
  const adapter: StationAdapter = {
    does,
    code: 'none: the letters themselves, capitals only',
    encode,
    decode: (units) => units.map((u) => u.char).join(''),
    carry(opts = {}) {
      ensurePlan();
      if (cursor >= wants.length) {
        // nothing left to type: whatever is on the page goes with the messenger
        const m = courier.message;
        if (m && !courier.allSent) courier.advance(Array.from(m.text).length - m.sent);
        if (sheetText.trim()) sendPage();
        return;
      }
      auto.start(opts.maxChars ?? Infinity);
    },
  };

  const stats = (): TypewriterStats => {
    const elapsed = firstKeyAt !== null && lastKeyAt !== null && lastKeyAt > firstKeyAt ? lastKeyAt - firstKeyAt : null;
    return {
      chars: charsTyped,
      words: wordsTyped,
      elapsed,
      wpm: elapsed ? charsTyped / 5 / (elapsed / minutes(1)) : null,
      tangles: basket.tangles,
      errors: errorsTotal,
      bells: carriage.bells,
      returns: carriage.returns,
    };
  };

  const pageIsClean = () => {
    ensurePlan();
    return wants.length > 0 && cursor >= wants.length && sheetErrors === 0 && basket.tangles === tanglesAtSheet && page.fate === 'in the machine';
  };

  const state = (): Record<string, unknown> => ({
    machine: 'Sholes & Glidden Type-Writer (1874), capitals only',
    column: carriage.column + 1,
    line: carriage.line + 1,
    sheet: carriage.sheet + 1,
    typebars: basket.isJammed ? `tangled: ${basket.jam!.a.char} and ${basket.jam!.b.char}` : `${basket.inFlight().length} in the air`,
    tangles: basket.tangles,
    'keys struck': keyboard.strokes,
    'wrong letters': errorsTotal,
    'copy so far': sheetText,
    page: page.fate,
    sent: courier.message?.sent ?? 0,
  });

  return {
    adapter,
    keyboard,
    basket,
    carriage,
    treadle,
    pressTreadle,
    clearJam,
    newSheet: () => freshSheet(true),
    typeChar,
    sendPage,
    typeAll: () => adapter.carry?.(),
    stopTypist: () => auto.stop(),
    get typing() {
      return auto.running;
    },
    get typistWpm() {
      return wpm;
    },
    set typistWpm(v: number) {
      wpm = Math.max(5, Math.min(120, v));
    },
    expected,
    pageIsClean,
    copy: () => {
      ensurePlan();
      return { typed: sheetText, whole: wants.map((w) => w.f).join(''), errors: sheetErrors, tangles: basket.tangles - tanglesAtSheet };
    },
    stats,
    page,
    setDestination(where, receive) {
      destination = where;
      receiveOnDelivery = receive;
      page.destination = where;
    },
    changed,
    state,
    dispose() {
      auto.stop();
      sim.cancel(delivery);
      keyboard.dispose();
      basket.dispose();
      carriage.dispose();
      changed.clear();
    },
  };
}

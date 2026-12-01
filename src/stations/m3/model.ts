/**
 * M3 · Ink, the alphabet, and the copied book: the headless machine.
 *
 *  v1  a papyrus roll: a Roman copyist writes the text out in book capitals
 *      with a reed pen, the words run together.
 *  v2  the monastery scriptorium: a monk copies it in Carolingian minuscule
 *      with a quill on parchment; a corrector checks the copy letter by letter.
 *
 * The scribe writes one letter at a time at a sourced pace (about 25 lines of
 * about 30 letters an hour); slips come at a sourced rate per word, of the
 * real kinds (a misread letter, a doubled word, a dropped word, a line skipped
 * between two that end alike). The corrector compares the copy with its
 * exemplar letter by letter and puts every slip right. Then the letter is
 * folded and sealed and a courier walks it to the next town or monastery.
 * Meanwhile other copyists fill the library shelf, a volume at a time.
 *
 * No perpetual timers.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import { boolSignal } from '../../core/signal';
import { days, minutes, ms, sec, type Time } from '../../core/time';
import { Pen } from '../../parts/writing/pen/model';
import { WrittenSheet, type Slip } from '../../parts/writing/sheet/model';
import { compareLetters, type Difference } from './copy';
import { decodeScript, encodeScript, foldText, LOOK_ALIKE, type Script } from './script';

export type M3Version = 'v1' | 'v2';

export function versionOf(v: string | null): M3Version {
  return v === 'v1' ? 'v1' : 'v2';
}

export interface Place {
  from: string;
  to: string;
  km: number;
}

/** v1: Rome to its port, Ostia (about 25 km); v2: Reichenau to St. Gall (about 40 km as the crow flies). */
export const ROUTES: Record<M3Version, Place> = {
  v1: { from: 'Rome', to: 'Ostia', km: 25 },
  v2: { from: 'Reichenau', to: 'St. Gall', km: 40 },
};

export interface CopyConfig {
  /** Letters written an hour: 25 lines of about 30 letters (Jackson, in Gullick 1995). */
  lettersPerHour: number;
  /** Slips per hundred words (Royse 2008: 1.0–7.9 in early papyri; Farnes 2019: 0.22 for the most careful copyist). */
  slipsPer100Words: number;
  /** Letters a corrector compares an hour (assumed). */
  checkPerHour: number;
  /** The corrector checks every copy before it goes. */
  check: boolean;
}

export const DEFAULTS: Record<M3Version, CopyConfig> = {
  v1: { lettersPerHour: 750, slipsPer100Words: 1.0, checkPerHour: 2250, check: false },
  v2: { lettersPerHour: 750, slipsPer100Words: 0.222, checkPerHour: 2250, check: true },
};

/** The kinds of slip in early copies, by share (Royse 2008, singular readings pooled): omissions 43.1%, additions 13.0%, the rest substitutions. */
export const SLIP_MIX = { omission: 0.431, addition: 0.13, substitution: 0.439 } as const;

/** Putting one slip right: scrape and rewrite, or dots under a doubled word (assumed). */
export const CORRECT_TIME = sec(30);
/** Folding and sealing the letter. */
export const FOLD_TIME = minutes(1);
/** The far end reads it (assumed: about four times the copying pace). */
export const READ_PER_HOUR = 3000;

/** The library: copyists at work, their leaves a day (Overgaauw 1995), and leaves to a volume (assumed). */
export const LIBRARY: Record<M3Version, { copyists: number; leavesPerDay: number; startVolumes: number; leavesPerVolume: number }> = {
  v1: { copyists: 3, leavesPerDay: 2.36, startVolumes: 18, leavesPerVolume: 200 },
  v2: { copyists: 3, leavesPerDay: 0.84, startVolumes: 11, leavesPerVolume: 200 },
};

export type Phase = 'copying' | 'copied' | 'checking' | 'checked' | 'correcting' | 'corrected' | 'folding' | 'ready' | 'on the road' | 'delivered' | 'read' | 'left without it';

export interface Line {
  /** Index of its first letter in the exemplar (folded text). */
  start: number;
  text: string;
}

export interface CopyModel extends StationModel {
  readonly version: M3Version;
  readonly script: Script;
  readonly config: Readonly<CopyConfig>;
  configure(patch: Partial<CopyConfig>): void;
  readonly changed: Emitter<void>;
  /** The exemplar: what a perfect copy would say, in the script. */
  readonly exemplar: string;
  readonly exemplarSheet: WrittenSheet;
  readonly lines: Line[];
  readonly sheet: WrittenSheet;
  readonly pen: Pen;
  readonly phase: Phase;
  /** Letters of the exemplar copied so far. */
  readonly at: number;
  readonly writing: ReturnType<typeof boolSignal>;
  readonly checkingSignal: ReturnType<typeof boolSignal>;
  /** The copy as it stands. */
  copyText(): string;
  /** Differences the corrector found (null before checking). */
  readonly found: Difference[] | null;
  /** Where the corrector's finger is, in the exemplar. */
  readonly checkAt: number;
  readonly route: Place;
  readonly journey: { from: string; to: string; km: number; departsAt: Time; arrivesAt: Time } | null;
  /** In the mission: when the courier leaves, with or without it. */
  readonly courierLeavesAt: Time | null;
  setCourierLeaves(t: Time | null): void;
  readonly deliveredAt: Time | null;
  readonly readAtFarEnd: string | null;
  /** Your hand: hold to keep writing, a tap for one letter. */
  hold(on: boolean): void;
  writeOne(): boolean;
  check(): boolean;
  correct(): boolean;
  send(): boolean;
  doAll(): void;
  /** Before the copying starts, re-plan from the message as it stands. */
  refresh(): void;
  /** Volumes on the library shelf at time t, and the fraction of the next. */
  library(t?: Time): { volumes: number; next: number; daysPerVolume: number };
  stats(): { letters: number; copyTime: Time | null; perPage: Time; perLine: Time; checkTime: Time | null; slips: ReturnType<WrittenSheet['slips']>; found: number };
}

/**
 * The exemplar laid out in lines, each with the index of its first letter: a
 * line breaks after `cols` letters (spaces count only between words, and on a
 * continuous page not at all), at a space between words unless the words run
 * together.
 */
export function layoutLines(text: string, cols: number, continuous: boolean): Line[] {
  const out: Line[] = [];
  const cs = Array.from(text);
  let start = 0;
  if (continuous) {
    let n = 0;
    for (let i = 0; i < cs.length; i++) {
      if (cs[i] !== ' ') n++;
      if (n === cols) {
        out.push({ start, text: cs.slice(start, i + 1).join('') });
        start = i + 1;
        n = 0;
      }
    }
    if (start < cs.length) out.push({ start, text: cs.slice(start).join('') });
    return out;
  }
  let lineLen = 0;
  let i = 0;
  while (i < cs.length) {
    let e = i;
    while (e < cs.length && cs[e] !== ' ') e++;
    const word = e - i;
    if (lineLen > 0 && lineLen + word > cols) {
      out.push({ start, text: cs.slice(start, i).join('') });
      start = i;
      lineLen = 0;
    }
    lineLen += word;
    i = e;
    if (i < cs.length && cs[i] === ' ') {
      lineLen++;
      i++;
    }
  }
  if (start < cs.length) out.push({ start, text: cs.slice(start).join('') });
  return out;
}

/** The last two letters of a line (spaces and points aside): lines that end alike invite the eye to jump. */
function ending(line: string): string {
  const s = line.replace(/[^A-Za-z]/g, '');
  return s.slice(-2).toLowerCase();
}

export function createCopy(ctx: ModelContext): CopyModel {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const script: Script = version === 'v1' ? 'capitals' : 'minuscule';
  const continuous = script === 'capitals';
  sim.clockStart = 7;
  const cfg: CopyConfig = { ...DEFAULTS[version] };
  const p = ctx.params;
  for (const k of ['lettersPerHour', 'slipsPer100Words', 'checkPerHour'] as const) if (typeof p[k] === 'number') cfg[k] = p[k] as number;
  if (typeof p.check === 'boolean') cfg.check = p.check;
  /** Tests and demos can force slips: [{ word: 3, kind: 'doubled' }]. */
  const forced = Array.isArray(p.slips) ? (p.slips as { word: number; kind: Slip }[]) : [];
  const route = ROUTES[version];

  const changed = new Emitter<void>();
  const writing = boolSignal(sim, 'pen on the page', false);
  const checkingSignal = boolSignal(sim, 'corrector checking', false);
  const pen = new Pen(sim, { kind: version === 'v1' ? 'reed-pen' : 'quill' });
  pen.heldBy = version === 'v1' ? 'the copyist' : 'the monk';
  const sheetOpts = version === 'v1'
    ? { material: 'papyrus' as const, width: 0.46, height: 0.25, lines: 18, cols: 22, columns: 3, continuous: true }
    : { material: 'parchment' as const, width: 0.24, height: 0.33, lines: 30, cols: 34, columns: 1, continuous: false };
  const sheet = new WrittenSheet(sim, sheetOpts);
  const exemplarSheet = new WrittenSheet(sim, sheetOpts);

  // ---- the plan: the text to copy, as it would be written ------------------------------------------------------------
  let planned: string | null = null;
  let planLimit: number | undefined;
  let source = '';
  let sourceLen = 0;
  let exemplar = '';
  let srcOf: number[] = [];
  let lines: Line[] = [];
  const plan = (text: string) => {
    planned = text;
    source = text;
    sourceLen = Array.from(text).length;
    const f = foldText(text, script);
    exemplar = f.out;
    srcOf = f.src;
    lines = layoutLines(exemplar, sheet.cols, continuous);
    exemplarSheet.clear();
    Array.from(exemplar).forEach((c, i) => exemplarSheet.write(c, i));
  };
  let phase: Phase = 'copying';
  let pos = 0; // next exemplar letter to copy
  let firstAt: Time | null = null;
  let copiedAt: Time | null = null;
  const refresh = () => {
    if (firstAt !== null || phase !== 'copying') return;
    const rest = Array.from(courier.remaining());
    const text = (planLimit !== undefined ? rest.slice(0, planLimit) : rest).join('');
    if (text !== planned) {
      plan(text);
      changed.emit();
    }
  };

  // ---- Wire lens ---------------------------------------------------------------------------------------------------------
  wire.span = minutes(2);
  const penTrack = wire.track({ id: 'pen', label: 'Pen on the page', kind: 'digital', high: 'writing', low: 'lifted', color: '#d8c08c' });
  penTrack.bind(writing);
  const slipTrack = wire.track({ id: 'slips', label: 'Slips', kind: 'digital', high: 'slip', low: '', color: '#ff5a5a' });
  const checkTrack = wire.track({ id: 'check', label: 'Corrector', kind: 'digital', high: 'checking', low: '', color: '#6fd3ff' });
  checkTrack.bind(checkingSignal);
  const road = wire.sequence({ id: 'courier', label: 'The courier', lanes: [route.from, 'on the road', route.to] });

  // ---- Paper lens: one row per line copied ---------------------------------------------------------------------------------
  paper.define('Lines copied', [
    { key: 'line', label: 'Line' },
    { key: 'exemplar', label: 'Exemplar', predict: false },
    { key: 'copy', label: 'Copy', hint: 'what went on the page for this line' },
    { key: 'slips', label: 'Slips', hint: 'misread, doubled, dropped, skipped' },
    { key: 'time', label: 'Time', predict: false },
  ]);

  // ---- writing --------------------------------------------------------------------------------------------------------------------
  const letterTime = () => 3.6e9 / cfg.lettersPerHour;
  let busyUntil: Time = 0;
  let holding = false;
  let wordNo = -1;
  /** Slip planned for the word under way. */
  let wordSlip: { kind: Slip; at?: number } | null = null;
  let pendingDouble: { text: string } | null = null;
  let lineNo = 0;
  let lineT0: Time = 0;
  let lineCopyFrom = 0;
  let lineSlips: string[] = [];
  let sentChars = 0;
  /** Glyph indices of the copy, by exemplar letter, as written (for the Paper rows). */
  const scribeName = version === 'v1' ? 'a copyist, with a reed pen' : 'a monk, with a quill';
  const advanceTo = (srcIndexExclusive: number) => {
    const d = Math.min(srcIndexExclusive, sourceLen) - sentChars;
    if (d > 0) {
      courier.advance(d);
      sentChars += d;
      // the trail shows the copy as it grows, one entry for this visit
      courier.record('encode', 'person', scribeName, sheet.text());
    }
  };
  const lineOf = (i: number) => {
    for (let k = lines.length - 1; k >= 0; k--) if (lines[k].start <= i) return k;
    return 0;
  };
  const wordAt = (i: number) => {
    let e = i;
    while (e < exemplar.length && exemplar[e] !== ' ') e++;
    return { start: i, end: e, text: exemplar.slice(i, e) };
  };
  const rollSlip = (): Slip | null => {
    const f = forced.find((x) => x.word === wordNo);
    if (f) return f.kind;
    const pw = cfg.slipsPer100Words / 100;
    if (!(pw > 0) || !sim.rng.chance(pw)) return null;
    const r = sim.rng.next();
    if (r < SLIP_MIX.omission) return 'dropped';
    if (r < SLIP_MIX.omission + SLIP_MIX.addition) return 'doubled';
    return 'misread';
  };

  const finishLine = (upTo: number) => {
    // a row for every exemplar line passed
    while (lineNo < lines.length && (lineNo + 1 >= lines.length ? upTo >= exemplar.length : lines[lineNo + 1].start <= upTo)) {
      const l = lines[lineNo];
      const copyNow = sheet.text();
      paper.row({
        line: lineNo + 1,
        exemplar: l.text,
        copy: copyNow.slice(lineCopyFrom).trim().slice(0, 60),
        slips: lineSlips.join(', ') || '—',
        time: `${Math.round((sim.now - lineT0) / 1e6)} s`,
      });
      lineCopyFrom = copyNow.length;
      lineT0 = sim.now;
      lineSlips = [];
      lineNo++;
    }
  };

  const markSlip = (kind: Slip, t0: Time) => {
    slipTrack.push(1, t0);
    slipTrack.push(0, sim.now + 1);
    slipTrack.mark(t0, sim.now + ms(500), kind, 1, '#ff8a7a');
    lineSlips.push(kind);
  };

  /** Write the next letter (or space, or point) of the exemplar. */
  const writeOne = (): boolean => {
    refresh();
    if (phase !== 'copying' || sim.now < busyUntil) return false;
    if (pos >= exemplar.length && !pendingDouble) {
      finishCopy();
      return false;
    }
    firstAt ??= sim.now;
    if (lineT0 === 0) lineT0 = sim.now;
    // a doubled word: the hand writes it again
    if (pendingDouble) {
      const text = pendingDouble.text;
      pendingDouble = null;
      const t0 = sim.now;
      const n = Array.from(text).filter((c) => !(continuous && c === ' ')).length;
      const dur = letterTime() * Math.max(1, n);
      busyUntil = sim.now + dur;
      writing.set(true);
      Array.from(text).forEach((c) => sheet.write(c, -1, 'doubled'));
      pen.letter(dur, 0.5);
      sim.after(dur, () => {
        writing.set(false);
        markSlip('doubled', t0);
        changed.emit();
        if (holding) writeOne();
      }, 'a word written twice');
      changed.emit();
      return true;
    }
    const i = pos;
    const wordStart = i === 0 || exemplar[i - 1] === ' ';
    if (wordStart && exemplar[i] !== ' ') {
      wordNo++;
      const k = rollSlip();
      wordSlip = k ? { kind: k } : null;
      if (k === 'misread' || k === 'skipped' || k === 'dropped') {
        const w = wordAt(i);
        if (k === 'misread') {
          const cand: number[] = [];
          for (let j = w.start; j < w.end; j++) if (LOOK_ALIKE[script][exemplar[j]]) cand.push(j);
          wordSlip = cand.length ? { kind: 'misread', at: cand[sim.rng.int(cand.length)] } : null;
        } else {
          // an omission: if this word starts a line that ends like the line before, the eye jumps the whole line
          const L = lineOf(i);
          const atLineStart = lines[L] && lines[L].start === i && L > 0;
          if (atLineStart && ending(lines[L].text) && ending(lines[L - 1].text) === ending(lines[L].text)) {
            const to = L + 1 < lines.length ? lines[L + 1].start : exemplar.length;
            sheet.omit(i, to, exemplar.slice(i, to), 'skipped');
            const t0 = sim.now;
            pos = to;
            advanceTo(pos < exemplar.length ? srcOf[pos] : sourceLen);
            markSlip('skipped', t0);
            finishLine(pos);
            changed.emit();
            if (holding) sim.after(1, () => holding && writeOne());
            return true;
          }
          // a word left out (and its space)
          let to = w.end;
          if (exemplar[to] === ' ') to++;
          sheet.omit(i, to, exemplar.slice(i, to), 'dropped');
          const t0 = sim.now;
          pos = to;
          advanceTo(pos < exemplar.length ? srcOf[pos] : sourceLen);
          markSlip('dropped', t0);
          finishLine(pos);
          wordSlip = null;
          changed.emit();
          if (pos >= exemplar.length) finishCopy();
          else if (holding) sim.after(1, () => holding && writeOne());
          return true;
        }
      }
    }
    const want = exemplar[i];
    const blank = continuous && want === ' ';
    const misread = wordSlip?.kind === 'misread' && wordSlip.at === i;
    const ch = misread ? LOOK_ALIKE[script][want][sim.rng.int(LOOK_ALIKE[script][want].length)] : want;
    const dur = blank ? 1 : letterTime();
    busyUntil = sim.now + dur;
    const t0 = sim.now;
    sheet.write(ch, i, misread ? 'misread' : null);
    if (!blank) {
      writing.set(true);
      pen.letter(dur, (i - (lines[lineOf(i)]?.start ?? 0)) / Math.max(1, sheet.cols));
    }
    pos++;
    sim.after(dur, () => {
      writing.set(false);
      if (!blank) penTrack.mark(t0, sim.now, ch, 0);
      if (misread) markSlip('misread', t0);
      // the word is done: a doubled word follows, if this one slipped that way
      const endOfWord = pos >= exemplar.length || exemplar[pos] === ' ';
      if (endOfWord && exemplar[i] !== ' ') {
        const w = wordAt(exemplar.lastIndexOf(' ', i) + 1);
        penTrack.mark(t0 - letterTime() * (w.text.length - 1), sim.now, w.text, 1);
        if (wordSlip?.kind === 'doubled') pendingDouble = { text: ' ' + w.text };
        wordSlip = null;
      }
      advanceTo(pos < exemplar.length ? srcOf[pos] : sourceLen);
      finishLine(pos);
      if (pos >= exemplar.length && !pendingDouble) finishCopy();
      changed.emit();
      if (holding) writeOne();
    }, blank ? 'a word break' : 'a letter is written');
    changed.emit();
    return true;
  };

  const finishCopy = () => {
    if (phase !== 'copying') return;
    advanceTo(sourceLen);
    finishLine(exemplar.length);
    copiedAt = sim.now;
    phase = 'copied';
    courier.record('encode', 'person', scribeName, sheet.text() || '(nothing to write)');
    courier.record('hold', 'person', version === 'v1' ? 'the copyist' : 'the scriptorium', `${sheet.written} letters in ink on ${sheet.material}`);
    changed.emit();
  };

  // ---- checking and correcting ------------------------------------------------------------------------------------------------------
  let found: Difference[] | null = null;
  let checkAt = 0;
  let checkStart: Time | null = null;
  let checkEnd: Time | null = null;
  const checkTime = () => 3.6e9 / cfg.checkPerHour;
  const check = (): boolean => {
    if (phase !== 'copied' && phase !== 'corrected') return false;
    phase = 'checking';
    checkingSignal.set(true);
    checkStart = sim.now;
    checkAt = 0;
    const diffs = compareLetters(exemplar, sheet.text());
    // the finger moves along, letter by letter
    const step = () => {
      checkAt = Math.min(exemplar.length, checkAt + 1);
      changed.emit();
      if (checkAt < exemplar.length) sim.after(exemplar[checkAt - 1] === ' ' ? 1 : checkTime(), step, 'the corrector compares a letter');
      else {
        found = diffs;
        for (const d of diffs) checkTrack.mark(sim.now, sim.now + sec(1), d.kind === 'sub' ? `${d.got}→${d.want}` : d.kind === 'ins' ? `+${d.got.trim()}` : `−${d.want.trim().slice(0, 12)}`, 1, '#6fd3ff');
        checkEnd = sim.now;
        checkingSignal.set(false);
        phase = 'checked';
        changed.emit();
      }
    };
    sim.after(checkTime(), step, 'the corrector begins');
    changed.emit();
    return true;
  };

  /** Map the copy's text positions to glyphs (or to margin additions). */
  const textMap = (): number[] => {
    const map: number[] = [];
    const supplied = sheet.omissions.filter((o) => o.supplied).sort((a, b) => a.at - b.at);
    let k = 0;
    sheet.glyphs.forEach((g, i) => {
      while (k < supplied.length && supplied[k].at === i) {
        for (const _ of Array.from(supplied[k].text)) map.push(-1);
        k++;
      }
      if (!g.erased) map.push(i);
    });
    return map;
  };

  const correct = (): boolean => {
    if (phase !== 'checked' || !found) return false;
    const todo = [...found];
    if (!todo.length) {
      phase = 'corrected';
      changed.emit();
      return true;
    }
    phase = 'correcting';
    const map = textMap();
    // decide every fix against the copy as it was checked, then make them one by one
    const fixes = todo.map((d) => {
      if (d.kind === 'sub') return { d, apply: () => [...Array.from(d.want)].forEach((c, k) => sheet.rewrite(map[d.b + k], c)), time: CORRECT_TIME };
      if (d.kind === 'ins') return { d, apply: () => sheet.erase(map[d.b], map[d.b + Array.from(d.got).length - 1] + 1), time: CORRECT_TIME };
      const glyphAt = d.b < map.length ? map[d.b] : sheet.glyphs.length;
      return {
        d,
        apply: () => {
          const om = sheet.omissions.find((o) => !o.supplied && o.text === d.want) ?? sheet.omit(d.a, d.a + d.want.length, d.want, 'dropped');
          om.at = glyphAt >= 0 ? glyphAt : om.at;
          sheet.supply(om);
        },
        time: CORRECT_TIME + letterTime() * Array.from(d.want).filter((c) => c !== ' ').length,
      };
    });
    let t = 0;
    fixes.forEach((f, k) => {
      t += f.time;
      sim.after(t, () => {
        f.apply();
        changed.emit();
        if (k === fixes.length - 1) {
          phase = 'corrected';
          courier.record('encode', 'person', version === 'v1' ? 'a copyist, checked by a corrector' : 'a monk, checked by the corrector', sheet.text());
          changed.emit();
        }
      }, 'a slip is put right');
    });
    changed.emit();
    return true;
  };

  // ---- the courier --------------------------------------------------------------------------------------------------------------------------
  let courierLeavesAt: Time | null = null;
  let leaveEvent: ReturnType<typeof sim.at> | null = null;
  let journey: CopyModel['journey'] = null;
  let deliveredAt: Time | null = null;
  let readAtFarEnd: string | null = null;
  let handed = false;
  const depart = () => {
    if (journey) return;
    if (!handed) {
      phase = 'left without it';
      changed.emit();
      return;
    }
    const departsAt = sim.now;
    const arrivesAt = departsAt + travelTime(route.km, 'foot');
    journey = { from: route.from, to: route.to, km: route.km, departsAt, arrivesAt };
    phase = 'on the road';
    road.send({ t0: departsAt, t1: arrivesAt, from: route.from, to: route.to, label: 'the letter, folded and sealed', detail: `${route.km} km on foot` });
    courier.record('carry', 'person', 'a courier on foot', `the letter, folded and sealed, ${route.km} km`);
    courier.record('route', 'person', 'the courier', `the road from ${route.from} to ${route.to}`);
    courier.record('hold', 'person', 'the courier', 'the letter, in his bag');
    changed.emit();
    sim.at(arrivesAt, () => {
      deliveredAt = sim.now;
      phase = 'delivered';
      courier.record('deliver', 'person', 'the courier', `the letter, into the hands of the reader at ${route.to}`);
      changed.emit();
      const text = sheet.text();
      const letters = Array.from(text).filter((c) => c !== ' ').length;
      sim.after(minutes(2) + (letters * 3.6e9) / READ_PER_HOUR, () => {
        const units = encodeScript(text, script);
        const reading = decodeScript(units.length ? units : []);
        readAtFarEnd = reading;
        phase = 'read';
        const before = courier.message?.received ?? '';
        if (reading) courier.receive((before && !before.endsWith(' ') ? ' ' : '') + reading);
        courier.record('decode', 'person', `a reader at ${route.to}`, reading || '(a blank page)');
        courier.record('understand', 'person', `the reader at ${route.to}`, reading || '(nothing)');
        changed.emit();
      }, `the letter is read at ${route.to}`);
    }, `the courier reaches ${route.to}`);
  };

  const send = (): boolean => {
    if (!(phase === 'copied' || phase === 'checked' || phase === 'corrected')) return false;
    phase = 'folding';
    changed.emit();
    sim.after(FOLD_TIME, () => {
      handed = true;
      courier.record('send', 'person', 'you, folding and sealing it for the courier', `a folded ${sheet.material} letter, sealed`);
      if (courierLeavesAt === null) {
        phase = 'ready';
        changed.emit();
        sim.after(minutes(1), depart, 'the courier sets out');
      } else if (sim.now >= courierLeavesAt) {
        phase = 'left without it';
        changed.emit();
      } else {
        phase = 'ready';
        changed.emit();
      }
    }, 'the letter is folded and sealed');
    return true;
  };

  const setCourierLeaves = (t: Time | null) => {
    courierLeavesAt = t;
    sim.cancel(leaveEvent);
    leaveEvent = t === null ? null : sim.at(t, depart, 'the courier leaves');
    changed.emit();
  };

  // ---- auto: the people do it all --------------------------------------------------------------------------------------------------------
  let auto = false;
  const doAll = () => {
    if (auto) return;
    auto = true;
    const tick = () => {
      if (phase === 'copying') {
        if (sim.now >= busyUntil) writeOne();
        sim.at(Math.max(busyUntil, sim.now + 1), tick, 'the scribe writes on');
        return;
      }
      if (phase === 'copied') {
        if (cfg.check) check();
        else send();
        sim.after(sec(1), tick);
        return;
      }
      if (phase === 'checking' || phase === 'correcting' || phase === 'folding') {
        sim.after(sec(5), tick);
        return;
      }
      if (phase === 'checked') {
        correct();
        sim.after(sec(1), tick);
        return;
      }
      if (phase === 'corrected') send();
    };
    tick();
  };

  const does: Record<Step, Doer> = {
    write: 'none', // you wrote it; here it is written out fair
    encode: 'person', // the scribe's hand, letter by letter in ink
    send: 'person', // folded, sealed and given to a courier
    carry: 'person', // the courier walks it
    route: 'person', // the courier finds the way
    hold: 'person', // the courier keeps it on the road (and the library keeps copies)
    deliver: 'person', // into the reader's hands
    decode: 'person', // the reader reads the letters
    understand: 'person',
    reply: 'none', // a reply is another letter, copied and carried the same way
  };
  const adapter: StationAdapter = {
    does,
    code: script === 'capitals' ? 'the Latin alphabet in book capitals, the words run together' : 'the Latin alphabet in Carolingian minuscule',
    encode: (t) => encodeScript(t, script),
    decode: decodeScript,
    carry(opts = {}) {
      if (firstAt === null) planLimit = opts.maxChars;
      refresh();
      doAll();
    },
  };

  // ---- the library ---------------------------------------------------------------------------------------------------------------------------
  const lib = LIBRARY[version];
  const library = (t: Time = sim.now) => {
    const leaves = lib.copyists * lib.leavesPerDay * (t / days(1));
    const v = leaves / lib.leavesPerVolume;
    return { volumes: lib.startVolumes + Math.floor(v), next: v - Math.floor(v), daysPerVolume: lib.leavesPerVolume / (lib.copyists * lib.leavesPerDay) };
  };

  refresh();
  const lettersPerPage = sheet.lines * sheet.cols * sheet.columns;
  return {
    adapter,
    version,
    script,
    get config() {
      return cfg;
    },
    configure(patch) {
      Object.assign(cfg, patch);
      changed.emit();
    },
    changed,
    get exemplar() {
      return exemplar;
    },
    exemplarSheet,
    get lines() {
      return lines;
    },
    sheet,
    pen,
    get phase() {
      return phase;
    },
    get at() {
      return pos;
    },
    writing,
    checkingSignal,
    copyText: () => sheet.text(),
    get found() {
      return found;
    },
    get checkAt() {
      return checkAt;
    },
    route,
    get journey() {
      return journey;
    },
    get courierLeavesAt() {
      return courierLeavesAt;
    },
    setCourierLeaves,
    get deliveredAt() {
      return deliveredAt;
    },
    get readAtFarEnd() {
      return readAtFarEnd;
    },
    hold(on) {
      holding = on;
      if (on) writeOne();
    },
    writeOne,
    check,
    correct,
    send,
    doAll,
    refresh,
    library,
    stats: () => ({
      letters: sheet.written,
      copyTime: firstAt !== null && copiedAt !== null ? copiedAt - firstAt : null,
      perPage: letterTime() * lettersPerPage,
      perLine: letterTime() * sheet.cols,
      checkTime: checkStart !== null && checkEnd !== null ? checkEnd - checkStart : null,
      slips: sheet.slips(),
      found: found?.length ?? 0,
    }),
    state: () => ({
      version,
      phase,
      copied: `${pos} of ${exemplar.length} letters`,
      slips: (() => {
        const s = sheet.slips();
        return s.made ? `${s.made} (${s.open} not yet put right)` : 'none';
      })(),
      'copy time per page': `${Math.round((letterTime() * lettersPerPage) / 6e7)} min`,
      courier: journey ? (deliveredAt !== null ? 'delivered' : 'on the road') : courierLeavesAt !== null ? 'waiting to leave' : 'waiting',
    }),
    dispose() {
      pen.dispose();
      sheet.dispose();
      exemplarSheet.dispose();
      changed.clear();
    },
  };
}

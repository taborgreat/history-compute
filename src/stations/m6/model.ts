/**
 * M6 · The printing press (about 1450): the headless model.
 *
 * A notice is set in type letter by letter (each sort taken from the case and
 * set backwards in the composing stick, lines justified to the measure and
 * emptied into the galley), locked up in a forme, and printed on the hand
 * press: the beater inks the type, the puller lays a sheet and pulls twice,
 * once for each half of the forme. Every copy comes from the same forme, so
 * every copy reads the same. Then boys carry the copies to every house.
 *
 * The shared message is the notice: set from what is left of it (`courier`),
 * printed, and read at your friend's house when the boy brings a copy.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type StationAdapter, type Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, sec, type Time } from '../../core/time';
import {
  ComposingStick,
  COPY_TIME,
  Forme,
  HandPress,
  PRESS_CYCLE,
  settable,
  sortFor,
  sortWidth,
  TypeCase,
  type PrintedSheet,
} from '../../parts/press/model';

/**
 * Setting pace: 1,000 ens an hour, the compositor's norm at the Cambridge
 * University Press about 1700 (McKenzie), justifying included: 3.6 s a sort.
 */
export const SET_TIME: Time = sec(3.6);
/** Making the page up, tying it, and locking it in the chase with quoins (assumed). */
export const LOCK_UP: Time = minutes(10);
/** Putting a sort back in its box after the run (assumed: a quarter of the time it took to set). */
export const DISTRIBUTE_TIME: Time = sec(0.9);
/**
 * A scribe copying by hand, letters a minute: 25 lines of about 30 letters an
 * hour, 750 letters (Donald Jackson's pace, in Gullick 1995): M3's copyist's pace.
 * Spaces are not counted.
 */
export const SCRIBE_CHARS_PER_MINUTE = 12.5;
/** The boys' round through the town's streets, km, and the time at each door (assumed). */
export const ROUND_KM = 3;
export const AT_DOOR: Time = sec(20);
export const BOYS = 2;

export interface M6Config {
  /** The measure, ems (the width of a line). */
  measure: number;
  /** Copies to print. */
  copies: number;
}

export const DEFAULT_CONFIG: M6Config = { measure: 26, copies: 100 };

export type JobPhase = 'idle' | 'setting' | 'locking' | 'ready' | 'printing' | 'printed' | 'delivering' | 'delivered';

export interface Job {
  phase: JobPhase;
  /** The copy as written (this visit's part of the message), and as the case can set it. */
  copy: string;
  settable: string;
  /** Characters of the copy dealt with so far. */
  pos: number;
  startedAt: Time;
  setAt: Time | null;
  lockedAt: Time | null;
  printStartedAt: Time | null;
  printedAt: Time | null;
  deliveredAt: Time | null;
  /** When the boy put a copy in your friend's hands. */
  friendAt: Time | null;
  copiesWanted: number;
  /** Doors reached so far. */
  doors: number;
  boyRounds: { departsAt: Time; arrivesAt: Time; houses: number }[];
}

export interface M6Model extends StationModel {
  readonly config: Readonly<M6Config>;
  configure(patch: Partial<M6Config>): void;
  readonly case: TypeCase;
  readonly stick: ComposingStick;
  /** The forme being made up, then on the press. */
  readonly forme: Forme;
  readonly press: HandPress;
  readonly job: Job | null;
  readonly changed: Emitter<void>;
  /** The compositor's hand: the sort in flight (for the view). */
  readonly picking: { ch: string; t0: Time; t1: Time } | null;
  /** Set the next letter of the copy (a press of the space bar). */
  setNext(): void;
  /** Set the rest of the copy. */
  setAll(maxChars?: number): void;
  /** Lock up the forme and put it on the press. */
  lockUp(): void;
  /** Pull one copy. */
  pullOne(): void;
  /** Print the run. */
  printRun(): void;
  /** Send the boys out with the copies. */
  deliver(): void;
  /** Every copy printed reads the same as the first, both halves inked. */
  identical(): boolean;
  /** Time for `n` copies by hand at a scribe's pace, µs. */
  handTime(n: number): Time;
  /** Time for `n` copies on the press for this copy: setting, lock-up, and the press run, µs. */
  pressTime(n: number): Time;
}

export function createM6(ctx: ModelContext): M6Model {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = 15;
  const p = ctx.params;
  const config: M6Config = { ...DEFAULT_CONFIG };
  if (typeof p.copies === 'number') config.copies = Math.max(1, Math.round(p.copies as number));
  if (typeof p.measure === 'number') config.measure = Math.max(8, p.measure as number);
  const changed = new Emitter<void>();

  const typeCase = new TypeCase();
  let stick = new ComposingStick(config.measure);
  let forme = new Forme(config.measure, 40);
  const press = new HandPress(sim);
  let job: Job | null = null;
  let picking: { ch: string; t0: Time; t1: Time } | null = null;
  let timer: EventHandle | null = null;
  let budget = Infinity;
  let autoSet = false;
  let autoPrint = false;
  let printLeft = 0;

  wire.span = minutes(12);
  paper.define('The job, step by step', [
    { key: 'step', label: 'Step', predict: false },
    { key: 'who', label: 'Who', predict: false },
    { key: 'what', label: 'What', predict: false },
    { key: 'copies', label: 'Copies' },
    { key: 'reads', label: 'The copy reads', predict: false },
  ]);
  const compTrack = wire.track({ id: 'compositor', label: 'The compositor', kind: 'digital', high: 'setting', low: 'idle' });
  const pressTrack = wire.track({ id: 'platen', label: 'The platen', kind: 'digital', high: 'down', low: 'up' });
  const inkTrack = wire.track({ id: 'ink', label: 'Ink on the type', kind: 'analog', interp: 'step', min: 0, max: 1 });
  const countTrack = wire.track({ id: 'copies', label: 'Copies printed', kind: 'analog', interp: 'step', min: 0, max: config.copies });
  compTrack.push(0);
  pressTrack.push(0);
  inkTrack.push(0);
  countTrack.push(0);

  const emit = () => changed.emit();
  /** The copy to reckon with: what is left to set, or (all sent) the whole message. */
  const theCopy = () => courier.remaining() || courier.message?.text || '';

  // --- setting --------------------------------------------------------------------------------------------
  const lookAheadWidth = (from: number, chars: string[]): number => {
    let w = 0;
    for (let i = from; i < chars.length; i++) {
      const s = sortFor(chars[i]);
      if (s === null) continue;
      if (s === ' ' || s === '\n') break;
      w += sortWidth(s);
    }
    return w;
  };

  const endLine = (last: boolean) => {
    if (!stick.line.sorts.length) return;
    stick.justify(last);
    const l = stick.empty();
    forme.add(l);
    paper.row({ step: `line ${forme.lines.length}`, who: 'the compositor', what: 'justified and emptied into the galley', copies: 0, reads: forme.text()[forme.lines.length - 1] });
  };

  /** Deal with the next character of the copy; returns false when the copy is all set. */
  const setOne = (): boolean => {
    if (!job || job.phase !== 'setting') return false;
    const chars = Array.from(job.copy);
    if (job.pos >= chars.length || budget <= 0) return false;
    const ch = chars[job.pos];
    const s = sortFor(ch);
    const t0 = sim.now;
    if (s === '\n') endLine(true);
    else if (s === ' ') {
      if (stick.line.sorts.length) {
        const need = sortWidth(' ') + lookAheadWidth(job.pos + 1, chars);
        if (stick.width + need <= stick.measure) stick.set(typeCase.take(' '));
        else endLine(false);
      }
    } else if (s !== null) {
      if (stick.width + sortWidth(s) > stick.measure) endLine(false);
      stick.set(typeCase.take(s));
      compTrack.mark(t0, t0 + SET_TIME, s, 0);
    }
    job.pos++;
    budget--;
    courier.advance(1);
    courier.record('write', 'person', 'the author of the notice', job.copy);
    courier.record('encode', 'person', 'the compositor', `in type, every line backwards: ${[...forme.text(), stickText()].filter(Boolean).map(mirror).join(' / ')}`);
    emit();
    return true;
  };

  const stickText = () => stick.line.sorts.map((x) => (x.ch === '' ? ' ' : x.ch)).join('');

  const scheduleSet = () => {
    if (!job || job.phase !== 'setting' || timer) return;
    const chars = Array.from(job.copy);
    if (job.pos >= chars.length || budget <= 0) {
      finishSetting();
      return;
    }
    const ch = chars[job.pos];
    const t0 = sim.now;
    const s = sortFor(ch);
    const dt = s === null ? sec(0.5) : SET_TIME;
    picking = s && s !== ' ' && s !== '\n' ? { ch: s, t0, t1: t0 + dt } : null;
    compTrack.push(1);
    timer = sim.after(dt, () => {
      timer = null;
      picking = null;
      setOne();
      compTrack.push(0);
      if (autoSet) scheduleSet();
      else if (job && (job.pos >= Array.from(job.copy).length || budget <= 0)) finishSetting();
      emit();
    }, `the compositor sets “${ch}”`);
    emit();
  };

  const finishSetting = () => {
    if (!job || job.phase !== 'setting') return;
    endLine(true);
    job.setAt = sim.now;
    autoSet = false;
    paper.row({ step: 'set', who: 'the compositor', what: `${Array.from(job.settable).length} sorts in ${forme.lines.length} lines`, copies: 0, reads: '' });
    if (budget <= 0 || courier.allSent || job.pos >= Array.from(job.copy).length) lockUp();
  };

  const startJob = (maxChars: number) => {
    if (job && !['delivered', 'idle'].includes(job.phase) && job.phase !== 'printed') return false;
    if (courier.allSent) return false;
    // a fresh job: the old type goes back in the case
    if (forme.lines.length) {
      typeCase.distribute(forme.sorts);
      press.unload();
    }
    stick = new ComposingStick(config.measure);
    forme = new Forme(config.measure, 40);
    const rest = Array.from(courier.remaining());
    const copy = rest.slice(0, Math.min(rest.length, maxChars)).join('');
    budget = Array.from(copy).length;
    job = {
      phase: 'setting',
      copy,
      settable: settable(copy),
      pos: 0,
      startedAt: sim.now,
      setAt: null,
      lockedAt: null,
      printStartedAt: null,
      printedAt: null,
      deliveredAt: null,
      friendAt: null,
      copiesWanted: config.copies,
      doors: 0,
      boyRounds: [],
    };
    emit();
    return true;
  };

  // --- locking up and printing ------------------------------------------------------------------------------
  const lockUp = () => {
    if (!job || job.phase !== 'setting') return;
    if (job.pos < Array.from(job.copy).length && budget > 0) return; // not all set yet
    endLine(true);
    job.phase = 'locking';
    emit();
    sim.after(LOCK_UP, () => {
      if (!job) return;
      forme.lock();
      press.load(forme);
      job.lockedAt = sim.now;
      job.phase = 'ready';
      paper.row({ step: 'lock up', who: 'the compositor', what: `the page locked in the chase with quoins, on the press`, copies: 0, reads: forme.text().join(' / ') });
      emit();
      if (autoPrint) printRun();
    }, 'the forme is locked up and laid on the press');
  };

  const cycle = (done: () => void) => {
    if (!job) return;
    const t0 = sim.now;
    // the beater inks while the puller lays the sheet
    press.run('ink', PRESS_CYCLE[0].us);
    let t = 0;
    const steps = PRESS_CYCLE.slice(1);
    const next = (i: number) => {
      if (i >= steps.length) {
        const sheet = press.printed[press.printed.length - 1];
        onCopy(sheet, t0);
        done();
        return;
      }
      const s = steps[i];
      if (s.step === 'pull-1' || s.step === 'pull-2') {
        pressTrack.push(1);
        sim.after(s.us * 0.55, () => pressTrack.push(0), 'the platen rises');
        pressTrack.mark(sim.now, sim.now + s.us, s.step === 'pull-1' ? 'pull 1' : 'pull 2', 0);
      }
      t += s.us;
      press.run(s.step, s.us, () => {
        if (s.step === 'pull-1' || s.step === 'pull-2') inkTrack.push(press.ink);
        next(i + 1);
      });
    };
    sim.after(0, () => inkTrack.push(1), 'the type is inked');
    next(0);
    void t;
  };

  const onCopy = (sheet: PrintedSheet | undefined, t0: Time) => {
    if (!job || !sheet) return;
    countTrack.push(press.printed.length);
    pressTrack.mark(t0, sim.now, `copy ${sheet.n}`, 1);
    const same = sheet.lines.join('\n') === press.printed[0].lines.join('\n');
    paper.row({ step: `copy ${sheet.n}`, who: 'the pressmen', what: 'inked, two pulls, off the tympan', copies: sheet.n, reads: same ? 'the same as copy 1' : 'DIFFERENT' });
    courier.record('send', 'person', 'the pressmen', `${sheet.n} printed cop${sheet.n === 1 ? 'y' : 'ies'}, every one the same`);
    courier.record('hold', 'person', 'the printer', `a stack of ${sheet.n} printed notices`);
    emit();
  };

  const pullOne = () => {
    if (!job || (job.phase !== 'ready' && job.phase !== 'printed') || printLeft > 0) return;
    job.phase = 'printing';
    job.printStartedAt ??= sim.now;
    emit();
    cycle(() => {
      if (!job) return;
      job.phase = press.printed.length >= job.copiesWanted ? 'printed' : 'ready';
      if (job.phase === 'printed') job.printedAt = sim.now;
      emit();
    });
  };

  const printRun = () => {
    if (!job || (job.phase !== 'ready' && job.phase !== 'printing')) return;
    if (printLeft > 0) return;
    printLeft = Math.max(0, job.copiesWanted - press.printed.length);
    if (!printLeft) return;
    job.phase = 'printing';
    job.printStartedAt ??= sim.now;
    const go = () => {
      cycle(() => {
        printLeft--;
        if (printLeft > 0) go();
        else if (job) {
          job.phase = 'printed';
          job.printedAt = sim.now;
          paper.row({ step: 'the run', who: 'the pressmen', what: `${press.printed.length} copies, ${press.pulls} pulls`, copies: press.printed.length, reads: identical() ? 'every copy the same' : 'NOT all the same' });
          emit();
          if (autoPrint) deliver();
        }
      });
    };
    go();
    emit();
  };

  // --- delivering ---------------------------------------------------------------------------------------------
  const deliver = () => {
    if (!job || job.phase !== 'printed') return;
    const J = job;
    J.phase = 'delivering';
    const n = press.printed.length;
    const per = Math.ceil(n / BOYS);
    const text = job.settable;
    for (let b = 0; b < BOYS; b++) {
      const houses = Math.min(per, n - b * per);
      if (houses <= 0) continue;
      const departsAt = sim.now;
      const arrivesAt = departsAt + travelTime(ROUND_KM, 'messenger-boy') + houses * AT_DOOR;
      J.boyRounds.push({ departsAt, arrivesAt, houses });
      // each door along the round
      for (let k = 1; k <= houses; k++) {
        const at = departsAt + ((arrivesAt - departsAt) * k) / houses;
        sim.at(at, () => {
          J.doors++;
          // your friend's house is the last on the first boy's round
          if (b === 0 && k === houses) {
            J.friendAt = sim.now;
            courier.receive(text);
            courier.record('deliver', 'person', 'a boy from the print shop', 'a printed notice, handed in at the door');
            courier.record('decode', 'person', 'your friend', courier.message?.received ?? text);
            if (courier.allSent) courier.record('understand', 'person', 'your friend', courier.message?.received ?? text);
          }
          if (J.doors >= n) {
            J.phase = 'delivered';
            J.deliveredAt = sim.now;
            paper.row({ step: 'delivered', who: `${BOYS} boys`, what: `a notice at every one of ${n} doors`, copies: n, reads: '' });
          }
          emit();
        }, `a notice at door ${k} of round ${b + 1}`);
      }
    }
    courier.record('carry', 'person', `${BOYS} boys from the print shop`, `${n} printed notices, carried door to door`);
    courier.record('route', 'person', 'the boys', `street by street, about ${ROUND_KM} km each`);
    emit();
  };

  // --- the whole job, as the shop does it (auto-carry) ----------------------------------------------------------
  const carry = (opts: { maxChars?: number } = {}) => {
    if (!startJob(opts.maxChars ?? Infinity)) return;
    autoSet = true;
    autoPrint = true;
    scheduleSet();
  };

  const identical = () => {
    const ps = press.printed;
    if (!ps.length) return false;
    const first = ps[0].lines.join('\n');
    return ps.every((s) => s.lines.join('\n') === first && s.inked[0] && s.inked[1]);
  };

  const does = Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>;
  does.reply = 'none'; // a notice is set once and printed for many: no one answers it here
  const adapter: StationAdapter = {
    does,
    code: 'Latin letters, cast in type',
    encode: (text) => {
      const out: { char: string; code: string; kind: 'char' }[] = [];
      for (const ch of Array.from(text)) {
        const s = sortFor(ch);
        if (s !== null) out.push({ char: s, code: s === ' ' || s === '\n' ? s : mirrorGlyph(s), kind: 'char' });
      }
      return out;
    },
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };

  const model: M6Model = {
    adapter,
    config,
    changed,
    case: typeCase,
    get stick() {
      return stick;
    },
    get forme() {
      return forme;
    },
    press,
    get job() {
      return job;
    },
    get picking() {
      return picking;
    },
    configure(patch) {
      if (patch.copies !== undefined) {
        config.copies = Math.max(1, Math.round(patch.copies));
        if (job && (job.phase === 'setting' || job.phase === 'locking' || job.phase === 'ready')) job.copiesWanted = config.copies;
      }
      if (patch.measure !== undefined && (!job || job.phase === 'idle' || job.phase === 'delivered')) config.measure = patch.measure;
      emit();
    },
    setNext() {
      if (!job || job.phase === 'delivered') {
        if (!startJob(Infinity)) return;
      }
      if (job?.phase === 'setting' && !timer) {
        autoSet = false;
        scheduleSet();
      }
    },
    setAll(maxChars) {
      if (!job || job.phase === 'delivered') {
        if (!startJob(maxChars ?? Infinity)) return;
      }
      if (job?.phase !== 'setting') return;
      autoSet = true;
      if (!timer) scheduleSet();
    },
    lockUp: () => {
      if (job?.phase === 'setting' && !timer && job.pos >= Array.from(job.copy).length) lockUp();
    },
    pullOne,
    printRun,
    deliver,
    identical,
    handTime: (n) => minutes((n * lettersIn(job?.settable ?? settable(theCopy()))) / SCRIBE_CHARS_PER_MINUTE),
    pressTime(n) {
      const chars = Array.from(job?.copy ?? theCopy()).length;
      return chars * SET_TIME + LOCK_UP + n * COPY_TIME;
    },
    state() {
      const j = job;
      return {
        job: j?.phase ?? 'idle',
        'sorts set': j ? Array.from(forme.sorts).filter((s) => s.ch !== '').length + stick.line.sorts.filter((s) => s.ch !== '').length : 0,
        lines: forme.lines.length,
        'forme locked': forme.locked,
        'every copy the same': press.printed.length ? identical() : '—',
        doors: j?.doors ?? 0,
        ...press.state(),
      };
    },
    dispose() {
      sim.cancel(timer);
    },
  };
  return model;
}

/** The letters a scribe writes for a text: everything but the spaces. */
export function lettersIn(text: string): number {
  return Array.from(text).filter((c) => c.trim()).length;
}

/** A letter as it stands on the type's face: mirrored. Shown with the combining mark for a reversed letter where there is no mirrored glyph. */
export function mirrorGlyph(ch: string): string {
  const M: Record<string, string> = { b: 'd', d: 'b', p: 'q', q: 'p', E: 'Ǝ', R: 'Я', N: 'И', S: 'Ƨ', s: 'ƨ', J: 'Ⴑ', L: '⅃', e: 'ɘ', a: 'ɒ', c: 'ɔ', C: 'Ɔ', '(': ')', ')': '(', '/': '\\', '?': '⸮', z: 'ƹ', Z: 'Ƹ', k: 'ʞ', K: 'ꓘ', r: 'ɿ', y: 'γ', F: 'ꟻ', P: 'ꟼ', G: '⅁' };
  return M[ch] ?? ch;
}

/** A line as the type's faces read it: right to left, every letter mirrored. */
export function mirror(text: string): string {
  return Array.from(text).reverse().map(mirrorGlyph).join('');
}

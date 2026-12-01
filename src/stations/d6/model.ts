/**
 * D6 · Colossus (Bletchley Park, 1943–1944): the headless bench.
 *
 *   the German end              the air          Knockholt (Kent)            Bletchley Park
 *   teleprinter → Lorenz SZ42 → radio, 50 baud → receiver → reperforator → landline → the Newmanry:
 *                                                                              the Wrens make a tape loop,
 *                                                                              Colossus counts (χ settings),
 *                                                                              the Testery sets ψ and μ (crib),
 *                                                                              Tunny deciphers, codebreakers read
 *
 * The message: the German operator's teleprinter encodes it, the SZ42
 * enciphers it and the radio carries it; at Knockholt it is punched on tape
 * as it comes in; at Bletchley the Wrens put the tape loop on Colossus,
 * which finds the χ wheels' settings by counting; the Testery finds the rest
 * by hand; a British "Tunny" machine set the same way prints the plain text,
 * and the codebreakers read it. A message too short for the statistics
 * (Colossus wanted thousands of letters) is never read.
 */
import { decodeIta2, ita2Decoder } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { encodeIta2 } from '../../codes';
import { Emitter } from '../../core/emitter';
import { Rng } from '../../core/rng';
import type { EventHandle } from '../../core/sim';
import { minutes, ms, sec, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { Colossus, CHAR_US, COUNTER_LETTERS, LOOP, RUNS, SHORT_WHEELS, SHORTEST_TAPE, type RunId, type Score } from './colossus';
import { TunnyLink, type Transmission } from './link';
import { addKey, bpChar, keyStreams, makePatterns, makeSettings, settingText, type Patterns, type Settings } from './lorenz';
import { INTERCEPT_TEXT, operatorTyping } from './message';
import { setFromCrib } from './testery';

/** The month's wheel patterns (all twelve; Bletchley had broken them already): a fixed seed, so every visit has the same month. */
export const PATTERN_SEED = 1944;
/** Each message's settings, as from the QEP book: a fixed sequence. */
export const SETTINGS_SEED = 4400;

/** The opening every report on this (made-up) link began with: the Testery's crib. */
export const CRIB_TEXT = 'SITUATION REPORT FOR THE TWENTY FOUR HOURS TO 1800 HOURS';

/** How long the people's parts take (assumed, named in the Then panel). */
export const TIMES = {
  /** At Knockholt: registering the intercept and waiting for the landline, before it is sent on. */
  knockholt: minutes(10),
  /** The Wrens check the tape, punch the start and stop holes, glue it into a loop. */
  loop: minutes(10),
  /** Onto the bedstead and threaded past the photocells. */
  load: minutes(2),
  /** Setting the switches and plugs for a run. */
  switches: minutes(2),
  /** A codebreaker reads the printout and takes the setting. */
  readScores: minutes(3),
  /** The Testery sets the ψ and motor wheels by hand from the de-chi and a crib. */
  testery: minutes(90),
  /** Reading the decrypt. */
  read: minutes(15),
};

export type D6Stage =
  | 'quiet'
  | 'on the air'
  | 'to Bletchley'
  | 'making the loop'
  | 'on Colossus'
  | 'too short'
  | 'de-chi'
  | 'Testery'
  | 'no crib fits'
  | 'deciphering'
  | 'reading'
  | 'read';

export interface D6Log {
  sendStart: Time | null;
  sendEnd: Time | null;
  atBletchley: Time | null;
  loaded: Time | null;
  run12: { t0: Time; t1: Time } | null;
  short: { t0: Time; t1: Time } | null;
  chiSetAt: Time | null;
  testeryStart: Time | null;
  testeryEnd: Time | null;
  decryptStart: Time | null;
  decryptEnd: Time | null;
  readAt: Time | null;
}

export interface D6Model extends StationModel {
  readonly patterns: Patterns;
  readonly link: TunnyLink;
  readonly colossus: Colossus;
  readonly stage: D6Stage;
  readonly log: D6Log;
  /** The Newmanry's routine runs itself (auto-carry, or the button). */
  readonly auto: boolean;
  /** Settings found so far (0-based), by wheel name 'χ1' …, 'ψ1' …, 'μ61', 'μ37'. */
  readonly found: Partial<Record<string, number>>;
  /** The plain text Tunny has printed so far. */
  readonly decrypt: string;
  readonly changed: Emitter<void>;
  /** What the people are doing now, for the HUD and the Inside cards. */
  readonly doing: string;
  /** The message on the bench (the true settings, for the Then panel and the tests). */
  transmission(): Transmission | null;
  /** The German operator sends the message (or the next `maxChars` of it). */
  send(maxChars?: number): boolean;
  /** Put tonight's long situation report on the link as the message (a fresh message, written at the German end). */
  takeReport(): void;
  /** The Wrens set up a run and start the tape. */
  runColossus(id: RunId, setTotal?: number): boolean;
  /** The codebreaker takes the best score(s) of a run as the setting(s). */
  accept(id: RunId): boolean;
  /** Set a χ wheel by hand (the setting jacks). */
  setChi(wheel: number, setting: number): void;
  /** Send the χ settings to the Testery: the de-chi, the hand work, then Tunny deciphers. */
  toTestery(): boolean;
  /** Let the people carry on by themselves from here (or stop them). */
  setAuto(on: boolean): void;
  /** The view asks for the photocells' every character on the Wire lens while you watch in slow motion. */
  setWatching(on: boolean): void;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written by the German staff before the operator punched it
  encode: 'machine', // the teleprinter's code, and the SZ42 adds the key
  send: 'machine', // the radio transmitter
  carry: 'machine', // radio
  route: 'none',
  hold: 'machine', // the tape loop on Colossus's bedstead; its counters hold the counts
  deliver: 'person', // the Wrens make the tape into a loop and put it on Colossus
  decode: 'machine', // Colossus finds the χ settings; Tunny deciphers (the Testery's part is by hand)
  understand: 'person', // the codebreakers read the decrypt
  reply: 'none',
};

export function createD6(ctx: ModelContext): D6Model {
  const { sim, courier, wire, paper } = ctx;
  if (sim.clockStart === null) sim.clockStart = 0 + 40 / 60; // 00:40
  if (!sim.calendar) sim.calendar = { year: 1944, month: 6, day: 2 };
  const changed = new Emitter<void>();
  const patterns = makePatterns(new Rng(PATTERN_SEED));
  const settingsFor = (n: number): Settings => makeSettings(new Rng(SETTINGS_SEED + n));
  const link = new TunnyLink(sim, courier, patterns, settingsFor);
  const colossus = new Colossus(sim, patterns);
  const log: D6Log = { sendStart: null, sendEnd: null, atBletchley: null, loaded: null, run12: null, short: null, chiSetAt: null, testeryStart: null, testeryEnd: null, decryptStart: null, decryptEnd: null, readAt: null };
  const found: Partial<Record<string, number>> = {};
  let stage: D6Stage = 'quiet';
  let auto = false;
  let doing = 'nothing yet: the link is quiet';
  let decrypt = '';
  let bletchleyTape: Uint8Array | null = null;
  const timers: EventHandle[] = [];
  const later = (dt: Time, fn: () => void, label: string) => timers.push(sim.after(dt, fn, label));
  const set = (s: D6Stage, what: string) => {
    stage = s;
    doing = what;
    changed.emit();
  };

  // ---- the German end and Knockholt -----------------------------------------------------------------------
  link.done.on((tr) => {
    log.sendEnd = sim.now;
    const z = Uint8Array.from(link.receivedCodes);
    set('to Bletchley', 'Knockholt registers the intercept and sends it on to Bletchley Park by landline');
    // registering at Knockholt, then the landline at the link's own speed
    const landline = z.length * TunnyLink.charSeconds() * 1e6;
    later(TIMES.knockholt + landline, () => arrive(z, tr), 'the intercept reaches Bletchley Park');
  });

  const arrive = (z: Uint8Array, tr: Transmission) => {
    log.atBletchley = sim.now;
    bletchleyTape = z;
    courier.record('deliver', 'person', 'the Wrens of the Newmanry', `a loop of ${z.length} characters of tape for Colossus`, `from Knockholt by landline; ${tr.text.length} letters of the message`);
    set('making the loop', 'the Wrens check the tape, punch the start and stop holes and glue it into a loop');
    later(TIMES.loop + TIMES.load, () => {
      colossus.load(z, `message ${tr.n}`);
      log.loaded = sim.now;
      courier.record('hold', 'machine', 'the tape loop on Colossus’s bedstead', `${z.length} characters going round at 5,000 a second`);
      if (z.length < SHORTEST_TAPE) {
        set('too short', `${z.length} characters: too short for Colossus’s statistics (it wanted a few thousand); the message is not read`);
        courier.record('decode', 'machine', 'Colossus', 'not broken: too short for the counts to stand out', `${z.length} characters`);
        return;
      }
      set('on Colossus', 'the tape loop is on the bedstead: Colossus is ready for a run');
      if (auto) routineStep();
    }, 'the tape loop goes on the bedstead');
  };

  // ---- Colossus and the codebreakers ------------------------------------------------------------------------
  const runColossus = (id: RunId, setTotal?: number) => {
    if (stage !== 'on Colossus' || colossus.phase === 'running') return false;
    if (id === 'short' && (found['χ1'] === undefined || found['χ2'] === undefined)) return false;
    colossus.found.chi1 = found['χ1'] ?? null;
    colossus.found.chi2 = found['χ2'] ?? null;
    doing = `the Wrens set the switches and plugs for the ${id === '1+2' ? '1+2 break in' : 'short runs'}`;
    changed.emit();
    later(TIMES.switches, () => {
      const t0 = sim.now;
      if (!colossus.start(id, setTotal)) return;
      doing = `Colossus runs: ${RUNS[id].name}`;
      if (id === '1+2') log.run12 = { t0, t1: t0 };
      else log.short = { t0, t1: t0 };
      changed.emit();
    }, 'the run is set up');
    return true;
  };

  colossus.finished.on((id) => {
    if (id === '1+2' && log.run12) log.run12.t1 = sim.now;
    if (id === 'short' && log.short) log.short.t1 = sim.now;
    doing = `the run is done: ${colossus.printing ? 'the typewriter is printing the scores' : 'the scores are printed'}`;
    changed.emit();
    if (auto) {
      const waitPrint = () => {
        if (colossus.printing) later(sec(1), waitPrint, 'the typewriter finishes');
        else later(TIMES.readScores, () => {
          accept(id);
          routineStep();
        }, 'a codebreaker reads the scores');
      };
      waitPrint();
    }
  });

  const accept = (id: RunId): boolean => {
    if (id === '1+2') {
      const b = colossus.best('1+2');
      if (!b) return false;
      found['χ1'] = b.setting.chi1;
      found['χ2'] = b.setting.chi2;
    } else {
      let any = false;
      for (const w of SHORT_WHEELS) {
        const b = colossus.best('short', w);
        if (!b) continue;
        found[`χ${w}`] = b.setting[`chi${w}`];
        any = true;
      }
      if (!any) return false;
    }
    if (CHI_NAMES.every((n) => found[n] !== undefined)) log.chiSetAt = sim.now;
    doing = `the setting taken: ${CHI_NAMES.filter((n) => found[n] !== undefined).map((n) => `${n} ${settingText(found[n]!)}`).join(', ')}`;
    changed.emit();
    return true;
  };

  const routineStep = () => {
    if (!auto) return;
    if (stage !== 'on Colossus' || colossus.phase === 'running') return;
    if (found['χ1'] === undefined || found['χ2'] === undefined) runColossus('1+2');
    else if (CHI_NAMES.some((n) => found[n] === undefined)) runColossus('short');
    else toTestery();
  };

  // ---- the Testery and Tunny ----------------------------------------------------------------------------------
  const toTestery = (): boolean => {
    if (stage !== 'on Colossus' || !bletchleyTape || colossus.phase === 'running') return false;
    if (CHI_NAMES.some((n) => found[n] === undefined)) return false;
    const z = bletchleyTape;
    const chi = CHI_NAMES.map((n) => found[n]!);
    const tunnySeconds = z.length * TunnyLink.charSeconds();
    set('de-chi', 'Tunny, set to the χ settings, makes the de-chi (D = Z + χ) for the Testery');
    later(sec(tunnySeconds), () => {
      log.testeryStart = sim.now;
      set('Testery', 'the Testery sets the ψ and motor wheels by hand from the de-chi and a crib');
      later(TIMES.testery, () => {
        log.testeryEnd = sim.now;
        const crib = operatorTyping(CRIB_TEXT).codes;
        const r = setFromCrib(z, patterns, chi, crib);
        if (!r.settings) {
          set('no crib fits', 'no setting of the ψ and motor wheels fits the crib: the message is not read');
          courier.record('decode', 'machine', 'Colossus and the Testery', 'χ set, but the ψ and motors could not be set: no crib');
          return;
        }
        r.settings.forEach((v, i) => (found[WHEEL_NAMES[i]] = v));
        decipher(z, r.settings);
      }, 'the Testery has set the ψ and motor wheels');
    }, 'the de-chi is made');
    return true;
  };

  const decipher = (z: Uint8Array, settings: Settings) => {
    const ks = keyStreams(patterns, settings, z.length);
    const plain = addKey(z, ks.key);
    const dec = ita2Decoder();
    log.decryptStart = sim.now;
    set('deciphering', 'Tunny, set to all twelve wheels, prints the plain text');
    const per = TunnyLink.charSeconds() * 1e6;
    let i = 0;
    const next = () => {
      if (i >= plain.length) {
        log.decryptEnd = sim.now;
        set('reading', 'the codebreakers read the decrypt');
        later(TIMES.read, () => {
          log.readAt = sim.now;
          courier.record('understand', 'person', 'the codebreakers at Bletchley Park', decrypt.trim());
          set('read', 'the message has been read');
        }, 'the decrypt has been read');
        return;
      }
      const ch = dec.push(plain[i++]);
      if (ch) {
        decrypt += ch;
        courier.receive(ch);
        courier.record('decode', 'machine', 'Colossus (the χ settings) and the Tunny machine', decrypt.length > 80 ? `…${decrypt.slice(-80)}` : decrypt);
      }
      changed.emit();
      later(per, next, 'Tunny prints a character');
    };
    next();
  };

  // ---- the Wire lens ------------------------------------------------------------------------------------------
  wire.span = sec(2);
  const radio = wire.track({ id: 'radio', label: 'The Tunny link (radio): cipher text', kind: 'digital', high: 'mark', low: 'space', color: '#6fd3ff' });
  radio.bind(link.line);
  const charT = TunnyLink.charSeconds() * 1e6;
  link.charSent.on((c) => {
    radio.mark(sim.now - charT, sim.now, bpChar(c.code), 1);
    radio.mark(sim.now - charT, sim.now, `P ${bpChar(c.plain)}`, 2);
  });
  const watchTracks: WireTrack[] = [];
  const cell = (id: string, label: string, color: string) => {
    const t = wire.track({ id, label, kind: 'digital', high: '×', low: '•', color });
    watchTracks.push(t);
    return t;
  };
  const photo = [1, 2, 3, 4, 5].map((i) => cell(`z${i}`, `Colossus photocell ${i} (Z${i}, × = hole)`, '#e9dfb9'));
  const ring1 = cell('chi1', 'χ1 thyratron ring (counter a’s setting)', '#9d7bff');
  const ring2 = cell('chi2', 'χ2 thyratron ring', '#9d7bff');
  const cond = wire.track({ id: 'count', label: 'Counter a: the condition holds (a count)', kind: 'digital', high: 'count', low: '', color: '#7ee081' });
  let watching = false;
  let wireAt = -1; // the next character index to record in the watched pass
  let wirePass = -1;
  let watchTimer: EventHandle | null = null;
  const recordChars = () => {
    watchTimer = null;
    if (!watching || colossus.phase !== 'running') return;
    if (wirePass !== colossus.pass) {
      wirePass = colossus.pass;
      wireAt = 0;
    }
    const upto = colossus.charIndexNow();
    const z = colossus.z;
    const s = colossus.passSettings[0];
    const end = upto < 0 ? (colossus.placeNow() > LOOP.startBefore ? z.length : 0) : upto + 1;
    for (; wireAt < end && wireAt < z.length; wireAt++) {
      const t0 = colossus.passStart + (wireAt + LOOP.startBefore) * CHAR_US;
      const t1 = t0 + CHAR_US;
      const code = z[wireAt];
      for (let b = 0; b < 5; b++) {
        photo[b].push(((code >> b) & 1) === 1, t0);
        photo[b].push(false, t0 + CHAR_US * 0.6);
      }
      if (s && s.chi1 !== undefined) {
        ring1.push(patterns[0][(s.chi1 + wireAt) % 41] === 1, t0);
        ring2.push(patterns[1][(s.chi2 + wireAt) % 31] === 1, t0);
      }
      const counted = colossus.conditionAt(0, wireAt);
      cond.push(counted, t0);
      cond.push(false, t0 + CHAR_US * 0.5);
      photo[0].mark(t0, t1, bpChar(code), 1);
    }
    watchTimer = sim.after(ms(1), recordChars, 'the Wire lens follows the photocells');
  };
  colossus.passed.on(({ pass, scores }) => {
    for (const sc of scores) if (sc.counter === 0) cond.mark(sim.now - colossus.places * CHAR_US, sim.now, `pass ${pass + 1}: a ${sc.count}`, 2);
  });
  const startWatch = () => {
    if (watching && !watchTimer && colossus.phase === 'running') recordChars();
  };
  colossus.changed.on(startWatch);

  // ---- the Paper lens ------------------------------------------------------------------------------------------
  paper.define('Colossus: every score', [
    { key: 'run', label: 'Run', predict: false },
    { key: 'pass', label: 'Pass', hint: 'times round the tape loop in this run' },
    { key: 'counter', label: 'Counter', hint: 'a–e: five counters, five settings a pass on the 1+2 run' },
    { key: 'setting', label: 'Setting', hint: 'the wheel settings this counter tried (Bletchley numbered cams from 01)' },
    { key: 'count', label: 'Count', hint: 'places on the tape where the condition held' },
    { key: 'sigma', label: 'Above chance', hint: 'standard deviations above half the places', predict: false },
    { key: 'printed', label: 'Printed?', hint: 'over the set total: the typewriter prints it' },
  ]);
  colossus.passed.on(({ scores }) => {
    for (const sc of scores) {
      paper.row({
        run: sc.run,
        pass: sc.pass + 1,
        counter: COUNTER_LETTERS[sc.counter],
        setting: Object.entries(sc.setting).map(([w, v]) => `${w.replace('chi', 'χ')} ${settingText(v)}`).join(' '),
        count: sc.count,
        sigma: sc.run === '1+2' ? `${colossus.sigma(sc.count).toFixed(1)} σ` : '',
        printed: sc.printed ? 'yes' : 'no',
      });
    }
  });
  colossus.changed.on(() => changed.emit());

  // ---- the adapter ---------------------------------------------------------------------------------------------
  const send = (maxChars?: number) => {
    if (link.sending || stage === 'on the air') return false;
    const tr = link.send(maxChars);
    if (!tr) return false;
    // a new message: everything at Bletchley starts again
    for (const n of Object.keys(found)) delete found[n];
    decrypt = '';
    bletchleyTape = null;
    colossus.stop();
    log.sendStart = sim.now;
    log.sendEnd = log.atBletchley = log.loaded = log.chiSetAt = log.testeryStart = log.testeryEnd = log.decryptStart = log.decryptEnd = log.readAt = null;
    log.run12 = log.short = null;
    set('on the air', 'the German operator runs the punched tape through the SZ42 onto the air; Knockholt punches what it hears');
    return true;
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ITA2, enciphered by the Lorenz SZ42',
    encode: (text: string): Unit[] => encodeIta2(text),
    decode: (units: Unit[]) => decodeIta2(units),
    carry: (opts) => {
      auto = true;
      if (!send(opts?.maxChars)) routineStep();
      changed.emit();
    },
  };

  return {
    adapter,
    patterns,
    link,
    colossus,
    get stage() {
      return stage;
    },
    log,
    get auto() {
      return auto;
    },
    found,
    get decrypt() {
      return decrypt;
    },
    changed,
    get doing() {
      return doing;
    },
    transmission: () => link.current,
    send,
    takeReport() {
      if (link.sending) return;
      courier.write(INTERCEPT_TEXT, { from: 'you', to: 'friend', by: 'person', who: 'the German high command’s staff' });
      changed.emit();
    },
    runColossus,
    accept,
    setChi(wheel, setting) {
      const w = WHEEL_NAMES[wheel - 1];
      found[w] = setting;
      if (CHI_NAMES.every((n) => found[n] !== undefined)) log.chiSetAt = sim.now;
      changed.emit();
    },
    toTestery,
    setAuto(on) {
      auto = on;
      if (on) routineStep();
      changed.emit();
    },
    setWatching(on) {
      if (on === watching) return;
      watching = on;
      wirePass = -1;
      if (on) startWatch();
      else {
        sim.cancel(watchTimer);
        watchTimer = null;
      }
    },
    state() {
      const tr = link.current;
      const best = colossus.best('1+2');
      return {
        stage,
        doing,
        'on the air': tr ? `${link.sentCodes} of ${tr.cipher.length} characters` : 'nothing',
        'tape loop': colossus.tape ? `${colossus.z.length} characters` : 'none',
        colossus: colossus.phase === 'running' ? `${colossus.run?.name}: pass ${colossus.pass + 1} of ${colossus.run?.passes}` : colossus.phase,
        'best 1+2 score': best ? `${Colossus.lineFor(best)} (${colossus.sigma(best.count).toFixed(1)} σ)` : '—',
        found: CHI_NAMES.filter((n) => found[n] !== undefined).map((n) => `${n} ${settingText(found[n]!)}`).join(', ') || 'nothing yet',
        decrypt: decrypt.length,
        auto,
      };
    },
    dispose() {
      for (const h of timers) sim.cancel(h);
      sim.cancel(watchTimer);
      link.dispose();
      colossus.dispose();
      changed.clear();
    },
  };
}

export const CHI_NAMES = ['χ1', 'χ2', 'χ3', 'χ4', 'χ5'];
export const WHEEL_NAMES = ['χ1', 'χ2', 'χ3', 'χ4', 'χ5', 'ψ1', 'ψ2', 'ψ3', 'ψ4', 'ψ5', 'μ61', 'μ37'];

/** For tests and the mission: the scores of a finished run, best first. */
export function ranked(scores: Score[], run: RunId): Score[] {
  return scores.filter((s) => s.run === run).sort((a, b) => b.count - a.count);
}

export { INTERCEPT_TEXT };

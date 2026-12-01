/**
 * D1 · Boole's algebra (1847, 1854). The headless bench: a chalkboard with an
 * expression on it, in today's notation or Boole's own; its truth table, which
 * a clerk works by hand, row by row (the Paper lens is his sheet); and the
 * routing rule as logic: the clerk applies the rule on the board to a telegram
 * (its city and the clock) and the operator sends it by the line it chose.
 * Nothing here computes for the clerk: a person applies the rule, every time.
 */
import { decodeMorse, encodeMorse } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { hours, sec, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { readBoard, rowFor, type BoardNotation, type BoardReading } from './board';
import { LineSender } from '../../parts/office';

export const ROUTING_RULE = "south = (L + M)·C'";
export const CITIES = ['Lyon', 'Marseille', 'Bordeaux', 'Lille', 'Strasbourg', 'Nantes', 'Rouen'] as const;
/** The south line's offices open at 8 and close at 9 in the evening (assumed, as at D2). */
export const OPENS = 8;
export const CLOSES = 21;
/** The clerk's pace (assumed): writing a row's letters, then each worked column; reading an address and the clock. */
export const PACE = { letters: sec(1.5), perColumn: sec(2), read: sec(4), lookUp: sec(3), handOver: sec(2) };

export type Route = 'south' | 'hold' | 'other';
export type OfficePhase = 'waiting' | 'reading' | 'working' | 'no rule' | 'unreadable' | 'held' | 'sending' | 'sent';

export interface D1Model extends StationModel {
  readonly source: string;
  readonly notation: BoardNotation;
  readonly reading: BoardReading;
  write(text: string): void;
  setNotation(n: BoardNotation): void;
  /** The clerk works the truth table, row by row. */
  check(): void;
  readonly working: boolean;
  /** Rows worked so far for what is on the board now. */
  readonly rowsWorked: number;
  /** The board's table has been worked through for what is on it now. */
  readonly checked: boolean;
  /** How long the last full check took. */
  readonly checkTime: Time | null;
  readonly office: {
    destination: string;
    phase: OfficePhase;
    route: Route | null;
    /** How long applying the rule to the telegram took the clerk. */
    applyTime: Time | null;
    /** The letters as the clerk set them for the telegram. */
    values: Record<string, boolean> | null;
    setDestination(d: string): void;
  };
  readonly sender: LineSender;
  readonly changed: Emitter<void>;
  /** The board means the routing rule: the south line exactly when Lyon or Marseille and not after closing (a telegram goes to one city). */
  ruleOnBoard(): boolean;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it reached the office
  encode: 'person', // the operator's hand
  send: 'machine', // the key and the office battery
  carry: 'machine', // the line (its far end is off the bench)
  route: 'person', // the clerk applies the rule, worked by hand from Boole's algebra
  hold: 'person', // the clerk keeps the form until it goes
  deliver: 'none',
  decode: 'none',
  understand: 'none',
  reply: 'none',
};

export function afterClosing(h: number): boolean {
  return h >= CLOSES || h < OPENS;
}

/** The rule's three letters for a telegram. */
export function lettersFor(destination: string, hourOfDay: number): Record<string, boolean> {
  return { L: destination === 'Lyon', M: destination === 'Marseille', C: afterClosing(hourOfDay) };
}

export function createD1(ctx: ModelContext): D1Model {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 15.5;
  const changed = new Emitter<void>();
  let source = typeof params.board === 'string' ? params.board : ROUTING_RULE;
  let notation: BoardNotation = params.notation === 'boole' ? 'boole' : 'modern';
  let reading = readBoard(source, notation);
  const sender = new LineSender(sim, courier, { wpm: 15, variant: 'international', volts: 60, lineOhms: 1200, who: 'the line’s operator' });

  // ---- the clerk working the table --------------------------------------------------------------------------------
  let timers: EventHandle[] = [];
  let working = false;
  let rowsWorked = 0;
  let checkedSource: string | null = null;
  let checkStart: Time | null = null;
  let checkTime: Time | null = null;

  wire.span = sec(90);
  let varTracks: WireTrack[] = [];
  let resultTrack: WireTrack | null = null;
  const tracksFor = () => {
    // one level track per letter, and the result: the table as a timing diagram, written as the clerk works it
    varTracks = reading.vars.map((v) => wire.tracks.find((t) => t.def.id === `var-${v}`) ?? wire.track({ id: `var-${v}`, label: `${v}`, kind: 'digital', high: '1', low: '0', color: '#e3c06b' }));
    resultTrack ??= wire.track({ id: 'result', label: 'The board’s answer', kind: 'digital', high: '1', low: '0', color: '#7ee081' });
  };

  tracksFor();
  const defineSheet = () => {
    paper.define(
      'The clerk’s sheet: the truth table, worked row by row',
      reading.columns.map((c, i) => ({ key: `c${i}`, label: c.label, hint: i < reading.vars.length ? `the letter ${c.label}: 1 true, 0 false` : `work out ${c.label} from the columns before it` })),
    );
  };
  defineSheet();
  sender.bindWire(wire);

  const stopWorking = () => {
    for (const h of timers) sim.cancel(h);
    timers = [];
    working = false;
  };

  const write = (text: string) => {
    if (text === source) return;
    stopWorking();
    source = text;
    reading = readBoard(source, notation);
    rowsWorked = 0;
    if (!reading.error) tracksFor();
    defineSheet();
    changed.emit();
  };

  const setNotation = (n: BoardNotation) => {
    if (n === notation) return;
    stopWorking();
    notation = n;
    reading = readBoard(source, notation);
    rowsWorked = 0;
    defineSheet();
    changed.emit();
  };

  const check = () => {
    if (reading.error || working) return;
    stopWorking();
    tracksFor();
    defineSheet();
    working = true;
    rowsWorked = 0;
    checkStart = sim.now;
    const n = reading.results.length;
    const perRow = PACE.letters + PACE.perColumn * (reading.columns.length - reading.vars.length);
    const r0 = reading;
    for (let r = 0; r < n; r++) {
      timers.push(
        sim.after(perRow * (r + 1), () => {
          const cells: Record<string, number> = {};
          r0.columns.forEach((c, i) => (cells[`c${i}`] = c.values[r]));
          paper.row(cells, r0.uninterpretable.includes(r) ? 'Boole could not interpret this row: the classes overlap' : undefined);
          r0.vars.forEach((_, i) => varTracks[i]?.push(r0.columns[i].values[r] === 1));
          resultTrack?.push(r0.results[r] === 1);
          rowsWorked = r + 1;
          if (r === n - 1) {
            working = false;
            checkedSource = `${notation}:${source}`;
            checkTime = sim.now - (checkStart ?? sim.now);
            timers = [];
          }
          changed.emit();
        }, `the clerk works row ${r + 1}`),
      );
    }
    changed.emit();
  };

  // ---- the office: applying the rule to a telegram ----------------------------------------------------------------------
  const office: D1Model['office'] = {
    destination: typeof params.destination === 'string' ? params.destination : 'Marseille',
    phase: 'waiting',
    route: null,
    applyTime: null,
    values: null,
    setDestination(d) {
      office.destination = d;
      changed.emit();
    },
  };
  let officeTimers: EventHandle[] = [];
  let pendingChars: number | undefined;
  const setPhase = (p: OfficePhase) => {
    office.phase = p;
    changed.emit();
  };
  sender.done.on(() => {
    if (office.phase === 'sending') setPhase('sent');
  });
  const lineName = (r: Route) => (r === 'other' ? `the line to ${office.destination}` : 'the south line (Lyon, Marseille)');

  const route = (maxChars?: number) => {
    if (['reading', 'working', 'held', 'sending'].includes(office.phase)) return;
    pendingChars = maxChars;
    const start = sim.now;
    setPhase('reading');
    office.route = null;
    officeTimers.push(
      sim.after(PACE.read, () => {
        const values = lettersFor(office.destination, sim.timeOfDay() ?? 12);
        office.values = values;
        const r = reading;
        const unknown = r.vars.filter((v) => !(v in values));
        if (r.error || !r.vars.length || unknown.length) {
          setPhase('no rule');
          return;
        }
        setPhase('working');
        // with the table already worked, the clerk looks up the row; otherwise he works this row out
        const t = checkedSource === `${notation}:${source}` ? PACE.lookUp : PACE.letters + PACE.perColumn * (r.columns.length - r.vars.length);
        officeTimers.push(
          sim.after(t, () => {
            const v = rowFor(r, values);
            if (v === null || (v !== 0 && v !== 1)) {
              setPhase('unreadable');
              return;
            }
            const southish = values.L || values.M;
            const decided: Route = v === 1 ? 'south' : southish ? 'hold' : 'other';
            office.route = decided;
            office.applyTime = sim.now - start;
            const letters = r.vars.map((x) => `${x}=${values[x] ? 1 : 0}`).join(' ');
            courier.record('route', 'person', 'the clerk', `${r.label ?? 'the rule'}: ${source.replace(/^[^=]*=\s*/, '')} with ${letters} → ${v}: ${decided === 'south' ? 'the south line' : decided === 'hold' ? 'not now: the south line is closed' : 'not the south line'}`);
            if (decided === 'hold') {
              courier.record('hold', 'person', 'the clerk', `held for the south line until ${String(OPENS).padStart(2, '0')}:00`);
              setPhase('held');
              const h = sim.timeOfDay() ?? 0;
              const wait = ((OPENS - h + 24) % 24 || 24) * hours(1);
              officeTimers.push(
                sim.after(wait, () => {
                  office.phase = 'waiting';
                  route(pendingChars);
                }, 'the south line opens'),
              );
              return;
            }
            courier.record('hold', 'person', 'the clerk', `on the desk, then handed to the operator of ${lineName(decided)}`);
            officeTimers.push(
              sim.after(PACE.handOver, () => {
                setPhase('sending');
                sender.send(lineName(decided), pendingChars);
                if (!sender.sending) setPhase('sent');
              }, 'the clerk hands it to the operator'),
            );
          }, 'the clerk works the rule for this telegram'),
        );
      }, `the clerk reads the address (${office.destination}) and the clock`),
    );
  };

  const ruleOnBoard = (): boolean => {
    const r = reading;
    if (r.error || !r.vars.length || r.vars.some((v) => !['L', 'M', 'C'].includes(v))) return false;
    for (let L = 0; L < 2; L++)
      for (let M = 0; M < 2; M++)
        for (let C = 0; C < 2; C++) {
          if (L && M) continue; // a telegram goes to one city: Boole's premise lm = 0
          const v = rowFor(r, { L: !!L, M: !!M, C: !!C });
          if (v !== ((L || M) && !C ? 1 : 0)) return false;
        }
    return true;
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Morse (International)',
    encode: (text) => encodeMorse(text, { variant: 'international' }),
    decode: (units) => decodeMorse(units, { variant: 'international' }),
    carry: (opts) => route(opts?.maxChars),
  };

  return {
    adapter,
    get source() {
      return source;
    },
    get notation() {
      return notation;
    },
    get reading() {
      return reading;
    },
    write,
    setNotation,
    check,
    get working() {
      return working;
    },
    get rowsWorked() {
      return rowsWorked;
    },
    get checked() {
      return checkedSource === `${notation}:${source}`;
    },
    get checkTime() {
      return checkTime;
    },
    office,
    sender,
    changed,
    ruleOnBoard,
    state() {
      return {
        board: source,
        notation: notation === 'boole' ? 'Boole (1854)' : 'today’s',
        letters: reading.vars.join(', '),
        rows: reading.results.length,
        'rows worked': rowsWorked,
        uninterpretable: reading.uninterpretable.length,
        telegram: `for ${office.destination}`,
        office: office.phase,
        route: office.route ?? '—',
        sent: courier.message?.sent ?? 0,
      };
    },
    dispose() {
      stopWorking();
      for (const h of officeTimers) sim.cancel(h);
      officeTimers = [];
      sender.dispose();
      changed.clear();
    },
  };
}

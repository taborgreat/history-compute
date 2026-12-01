/**
 * G6 · SCCS, the Source Code Control System, headless: Marc Rochkind's
 * history file, on PWB/UNIX (1977) on a PDP-11/45 (src/systems/unix), with
 * two people at two Model 33s writing one letter.
 *
 *   tty0  ann ─┐                         /usr/proj/s.note   the letter's whole history, woven
 *   tty1  bob ─┴─ the PDP-11 (PWB/UNIX) ─ /usr/proj/p.note   the lock: who is editing which version
 *                                         /usr/proj/ann/note, /usr/proj/bob/note   the copies being edited
 *
 * The letter was begun the day before yesterday (1.1, ann) and changed
 * yesterday (1.2, bob). Today ann checks it out (get -e: 1.3), and bob's
 * get -e is refused while she has it; when she makes her delta he can take
 * his turn (1.4). Any version can be rebuilt with get -r: yesterday's is 1.2.
 *
 * The message: typed into the letter while ann edits it (ed, after get -e),
 * kept in the s-file by delta, rebuilt and printed on bob's Model 33 by get.
 */
import { decodeAscii, encodeAscii, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { Model33, traceModel33, Typist } from '../../systems/terminal';
import { line, Operator, think, until, type Step as OpStep } from '../../systems/timeshare';
import { EDITIONS, inspect, uidNames, UnixSystem, type Kernel, type KernelView, type Tty } from '../../systems/unix';
import { lineBytes, MessageDesk } from '../../systems/unix/desk';
import { newSFile, parseSFile, rebuild, rebuildTrace, serialOf, weave, writeSFile, type SFile } from '../../systems/unix/sccs';

export const PROJECT = '/usr/proj';
export const SFILE = `${PROJECT}/s.note`;
export const PFILE = `${PROJECT}/p.note`;
export const PEOPLE = {
  ann: { name: 'ann', uid: 10, home: `${PROJECT}/ann` },
  bob: { name: 'bob', uid: 11, home: `${PROJECT}/bob` },
};

/** The letter's history before today: typed on Model 33s, so in small letters. */
export const HISTORY: { sid: string; user: string; date: string; comment: string; lines: string[] }[] = [
  { sid: '1.1', user: 'ann', date: '77/05/30 16:02:11', comment: '', lines: ['dear sir,', 'thank you for your letter of may 23.', 'we would be glad to show you the system.', 'yours,', 'ann'] },
  {
    sid: '1.2',
    user: 'bob',
    date: '77/05/31 11:40:52',
    comment: 'asked for a day',
    lines: ['dear sir,', 'thank you for your letter of may 23.', 'we would be glad to show you the system.', 'could you come on thursday, june 9?', 'yours,', 'ann and bob'],
  },
];
/** Bob's change today: the day. */
export const BOB_EDIT = { command: '4s/thursday, june 9/friday, june 10/', comment: 'friday suits us better' };

export interface Seat {
  index: number;
  label: string;
  user: string;
  uid: number;
  tty: Model33;
  typist: Typist;
  op: Operator;
  line: Tty;
  present: boolean;
  color: string;
}

export interface G6Stats {
  /** Ann's get -e (the lock taken), the refusal bob met, ann's delta, bob's get -e, bob's delta. */
  annGotAt: Time | null;
  bobRefusedAt: Time | null;
  refusal: string;
  annDeltaAt: Time | null;
  bobGotAt: Time | null;
  bobDeltaAt: Time | null;
  /** Versions rebuilt by get -r and printed, and whether each came out exactly as it was made. */
  rebuilt: { sid: string; exact: boolean; t: Time }[];
  /** How long bob waited from the refusal to his get -e. */
  bobWaited: Time | null;
  /** Characters of the message typed into the letter. */
  composed: number;
}

export interface G6Model extends StationModel {
  readonly unix: UnixSystem;
  readonly kernel: Kernel;
  readonly seats: Seat[];
  readonly changed: Emitter<void>;
  active: number;
  /** The s-file now (parsed), its raw text, the p-file's lines. */
  sfile(): SFile | null;
  sfileText(): string;
  pfile(): string[];
  /** Each version as it was made (to check a rebuild against). */
  readonly made: Map<string, string[]>;
  /** The last get's rebuild, step by step (the Paper lens has it as rows). */
  readonly lastWalk: { sid: string; steps: ReturnType<typeof rebuildTrace>['steps']; applied: number[] } | null;
  inspect(): KernelView;
  /** The scene, step by step (the HUD's buttons): each person's next part. */
  annChecksOut(): void;
  bobTries(): void;
  annDelta(): void;
  bobsTurn(): void;
  rebuildYesterday(who?: 0 | 1): void;
  /** All of it, one after another. */
  playScene(): void;
  stats(): G6Stats;
  readonly operatorBusy: boolean;
  stopOperators(): void;
}

const COLORS = ['#e8b04a', '#5fb0e0'];
/** One colour per delta, by serial: 1.1, 1.2, then today's. */
export const DELTA_COLORS = ['#9aa3ad', '#79d08a', '#e8b04a', '#5fb0e0', '#e07a9a', '#b392f0', '#e0915a', '#58c8b8'];

export function createG6(ctx: ModelContext): G6Model {
  const { sim, courier, wire, paper, params } = ctx;
  const edition = EDITIONS.pwb;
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
  sim.calendar = edition.calendar;
  sim.clockStart = typeof params.clockStart === 'number' ? params.clockStart : 9;

  // ---- the machine, and the letter's history so far ------------------------------------------------------------
  const unix = new UnixSystem(sim, {
    hostname: 'pwb',
    edition,
    users: [
      { name: PEOPLE.ann.name, uid: PEOPLE.ann.uid, home: PEOPLE.ann.home },
      { name: PEOPLE.bob.name, uid: PEOPLE.bob.uid, home: PEOPLE.bob.home },
    ],
    lines: 2,
    boot: false,
  });
  unix.fs.mkdir(PROJECT, { mode: 0o777 });
  const s0 = newSFile(HISTORY[0].lines, HISTORY[0].user, HISTORY[0].date);
  {
    const h = HISTORY[1];
    const stats = weave(s0, 1, 2, h.lines);
    s0.deltas.unshift({ type: 'D', sid: h.sid, date: h.date, user: h.user, serial: 2, pred: 1, stats, mrs: [], comments: [h.comment] });
  }
  const yesterday = unix.fs.clock() - 86400;
  unix.fs.writeFile(SFILE, writeSFile(s0), { mode: 0o444, uid: PEOPLE.bob.uid, gid: 1, mtime: yesterday });
  const kernel = unix.kernel;
  kernel.userColors.set(PEOPLE.ann.uid, COLORS[0]);
  kernel.userColors.set(PEOPLE.bob.uid, COLORS[1]);
  const made = new Map<string, string[]>(HISTORY.map((h) => [h.sid, h.lines]));

  // ---- two Model 33s ---------------------------------------------------------------------------------------------
  const cps = typeof params.cps === 'number' ? params.cps : 3.3;
  const seats: Seat[] = [PEOPLE.ann, PEOPLE.bob].map((u, i) => {
    const label = unix.lineName(i);
    const tty = new Model33(sim, { set: 'KSR', ascii: 1963, duplex: 'full', name: label });
    const tline = unix.attach(i, tty.port, { upperOnly: true });
    const typist = new Typist(sim, tty, { cps });
    const op = new Operator(sim, tty, typist, tline, { reaction: sec(1.2), newline: '\r' });
    return { index: i, label, user: u.name, uid: u.uid, tty, typist, op, line: tline, present: true, color: COLORS[i] };
  });
  const [ann, bob] = seats;
  unix.boot();

  wire.span = sec(3);
  for (const s of seats) offs.push(traceModel33(wire, s.tty, { prefix: `${s.label}: `, host: 'the PDP-11 (DC11)', selector: false }));

  // ---- reading the files -----------------------------------------------------------------------------------------
  const sfileText = () => unix.fs.readFile(SFILE) ?? '';
  const sfile = (): SFile | null => {
    try {
      return parseSFile(sfileText());
    } catch {
      return null;
    }
  };
  const pfile = () => (unix.fs.readFile(PFILE) ?? '').split('\n').filter(Boolean);

  // ---- Paper lens: get's one pass over the body ---------------------------------------------------------------------
  paper.define('Rebuilding a version in one pass over the s-file’s body (each get)', [
    { key: 'get', label: 'Version', hint: 'the SID get is rebuilding, and the deltas it applies', predict: false },
    { key: 'n', label: 'Body line', predict: false },
    { key: 'line', label: 'Line', hint: '^AI n: delta n inserted what follows; ^AD n: delta n deleted it; ^AE n: the end of delta n’s block', predict: false },
    { key: 'queue', label: 'Open blocks, newest first', hint: 'an insertion is kept if its delta is applied; a deletion drops its lines if its delta is applied; the newest block with a say decides' },
    { key: 'kept', label: 'Kept?', hint: 'for a text line: is it in this version?' },
  ]);
  let lastWalk: G6Model['lastWalk'] = null;
  const recordWalk = (sid: string) => {
    const s = sfile();
    const d = s ? serialOf(s, sid || undefined) : null;
    if (!s || !d) return;
    const t = rebuildTrace(s, d.serial);
    lastWalk = { sid: d.sid, steps: t.steps, applied: t.applied };
    const appliedSids = t.applied.map((n) => s.deltas.find((x) => x.serial === n)?.sid ?? String(n)).join(', ');
    t.steps.forEach((st, i) => paper.row({ get: i === 0 ? `${d.sid} (applies ${appliedSids})` : '', n: st.at + 1, line: st.line, queue: st.queue, kept: st.kept === null ? '' : st.kept ? 'yes' : 'no' }));
    changed.emit();
  };

  // ---- watching what happens -----------------------------------------------------------------------------------------
  let annGotAt: Time | null = null;
  let bobRefusedAt: Time | null = null;
  let refusal = '';
  let annDeltaAt: Time | null = null;
  let bobGotAt: Time | null = null;
  let bobDeltaAt: Time | null = null;
  const rebuilt: G6Stats['rebuilt'] = [];
  const getArgs = new Map<number, string[]>();
  offs.push(
    kernel.execed.on(({ p, argv }) => {
      if (p.name === 'get' || p.name === 'delta') getArgs.set(p.pid, argv);
      if (p.name === 'ed' && p.tty === ann.line) composing = p.pid;
    }),
  );
  offs.push(
    kernel.exited.on((p) => {
      const argv = getArgs.get(p.pid);
      getArgs.delete(p.pid);
      if (p.pid === composing) composing = null;
      if (!argv) return;
      const ok = (p.exitStatus & 0xffff) === 0;
      const who = p.ruid === PEOPLE.ann.uid ? 'ann' : p.ruid === PEOPLE.bob.uid ? 'bob' : '';
      if (p.name === 'get') {
        const edit = argv.includes('-e');
        const r = argv.find((a) => a.startsWith('-r'))?.slice(2) ?? '';
        recordWalk(r);
        if (edit && ok && who === 'ann' && annGotAt === null) annGotAt = sim.now;
        if (edit && ok && who === 'bob' && bobGotAt === null && bobRefusedAt !== null) bobGotAt = sim.now;
      }
      if (p.name === 'delta' && ok) {
        const s = sfile();
        const d = s?.deltas[0];
        if (d) {
          const text = s ? rebuild(s, d.serial).lines : [];
          made.set(d.sid, text);
          if (who === 'ann' && annDeltaAt === null) annDeltaAt = sim.now;
          if (who === 'bob' && bobDeltaAt === null && bobGotAt !== null) bobDeltaAt = sim.now;
          if (typedText && text.join('\n').includes(typedText.toLowerCase().split('\n')[0])) {
            courier.record('hold', 'machine', 'delta, into the s-file', `${SFILE}: delta ${d.sid} by ${d.user}, woven into the body between ^AI ${d.serial} and ^AE ${d.serial}`);
          }
        }
      }
      changed.emit();
    }),
  );
  // the refusal on bob's roll
  offs.push(
    bob.line.wrote.on(({ p, data }) => {
      if (p.name === 'get' && /being edited/.test(data) && bobRefusedAt === null) {
        bobRefusedAt = sim.now;
        refusal = data.trim();
        changed.emit();
      }
    }),
  );
  // a version printed by get -p: was it rebuilt exactly?
  for (const s of seats) {
    offs.push(
      s.line.wrote.on(({ p, data }) => {
        if (p.name !== 'get') return;
        const argv = getArgs.get(p.pid);
        if (!argv?.includes('-p')) return;
        // with -p the SID, the line count and any warning go to the diagnostic output: only the text counts
        if (/^(\d+(\.\d+){1,3}|\d+ lines|No id keywords.*|ERROR.*|WARNING.*)\n$/.test(data)) return;
        const r = argv.find((a) => a.startsWith('-r'))?.slice(2);
        const sf = sfile();
        const d = sf ? serialOf(sf, r) : null;
        if (!d) return;
        const want = made.get(d.sid);
        if (!want) return;
        rebuilt.push({ sid: d.sid, exact: data === want.map((l) => l + '\n').join(''), t: sim.now });
        changed.emit();
      }),
    );
  }

  // ---- the message: typed into the letter on ann's terminal, read on bob's ---------------------------------------
  const desk = new MessageDesk(courier, ann.tty);
  let composing: number | null = null;
  let composed = 0;
  let typedText = '';
  offs.push(
    ann.tty.port.received.on((c) => {
      if (c.framingError || composing === null) return;
      if (!desk.typed(c.code)) return;
      composed++;
      typedText += c.code === 0x0d ? '\n' : String.fromCharCode(c.code);
      courier.record('encode', 'machine', 'ann’s Model 33 keyboard (ASCII, capitals only)', `typed into the letter with ed: ${typedText.slice(-30)}`);
      courier.record('send', 'machine', 'ann’s Model 33’s distributor', '110 baud, 10 characters a second');
      courier.record('carry', 'machine', `ann’s line, ${ann.label}, to the PDP-11`, 'a current loop into the DC11');
      changed.emit();
    }),
  );
  let recvCount = 0;
  let watch: { start: number; end: number; got: string } | null = null;
  offs.push(
    bob.tty.received.on((cyc) => {
      const k = recvCount++;
      const w = watch;
      if (!w || k < w.start || k >= w.end) return;
      const code = cyc.code & 0x7f;
      const ch = code === 0x0d ? '' : code === 0x0a ? '\n' : String.fromCharCode(code);
      if (ch) {
        w.got += ch;
        courier.receive(ch);
      }
      if (k === w.end - 1) {
        watch = null;
        courier.record('decode', 'machine', 'bob’s Model 33', w.got.trim());
        later(sec(3) + w.got.length * ms(60), () => courier.record('understand', 'person', 'bob, reading the roll', w.got.replace(/\n/g, ' ').trim()), 'bob reads it');
        changed.emit();
      }
    }),
  );
  offs.push(
    bob.line.wrote.on(({ p, data, start }) => {
      if (watch || p.name !== 'get' || !typedText) return;
      const body = typedText.toLowerCase().replace(/\n$/, '');
      const at = data.indexOf(body.split('\n')[0]);
      if (at < 0) return;
      const s0b = start + lineBytes(data.slice(0, at), true);
      watch = { start: s0b, end: s0b + lineBytes(body, true), got: '' };
      courier.record('deliver', 'machine', 'get, run by bob', 'the letter rebuilt from the s-file and printed on bob’s terminal');
    }),
  );

  // ---- the people's parts -------------------------------------------------------------------------------------------
  const loggedIn = (s: Seat) => kernel.live.some((p) => p.tty === s.line && p.uid === s.uid);
  const loginSteps = (s: Seat): OpStep[] => (loggedIn(s) ? [] : [line(s.user)]);
  const wrap = (text: string): string[] => {
    const out: string[] = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        if (cur && cur.length + 1 + word.length > 60) {
          out.push(cur);
          cur = word;
        } else cur = cur ? `${cur} ${word}` : word;
      }
      out.push(cur);
    }
    return out;
  };
  /** Ann checks the letter out and types the message into it, as a postscript. */
  const annChecksOut = (opts: { text?: string; delta?: boolean } = {}) => {
    ann.op.stop();
    const text = opts.text ?? desk.remainingText();
    const steps: OpStep[] = [...loginSteps(ann), line('get -e ../s.note'), line('ed note'), line('$a'), ...wrap(text ? `p.s. ${text}` : 'p.s. see you then.').map((l) => line(l)), line('.'), line('w'), line('q')];
    if (opts.delta) steps.push(line('delta ../s.note'), line('added a postscript'));
    ann.op.run(steps);
    changed.emit();
  };
  const bobTries = () => {
    bob.op.stop();
    bob.op.run([...loginSteps(bob), line('get -e ../s.note'), think(sec(3)), line('help ge17')]);
    changed.emit();
  };
  const annDelta = () => {
    ann.op.stop();
    ann.op.run([...loginSteps(ann), line('delta ../s.note'), line('added a postscript')]);
    changed.emit();
  };
  const bobsTurn = () => {
    bob.op.stop();
    bob.op.run([...loginSteps(bob), line('get -e ../s.note'), line('ed note'), line(BOB_EDIT.command), line('w'), line('q'), line('delta ../s.note'), line(BOB_EDIT.comment)]);
    changed.emit();
  };
  const rebuildYesterday = (who: 0 | 1 = 0) => {
    const s = seats[who];
    s.op.stop();
    s.op.run([...loginSteps(s), line('get -r1.2 -p ../s.note')]);
    changed.emit();
  };
  const playScene = () => {
    for (const s of seats) s.op.stop();
    const annOn = () => kernel.live.some((p) => p.name === 'ed' && p.tty === ann.line);
    ann.op.run([...loginSteps(ann), line('get -e ../s.note'), line('ed note'), line('$a'), ...wrap(`p.s. ${desk.remainingText() || 'see you then.'}`).map((l) => line(l)), line('.'), line('w'), line('q'), until(() => bobRefusedAt !== null, sec(90)), think(sec(4)), line('delta ../s.note'), line('added a postscript')]);
    bob.op.run([...loginSteps(bob), until(annOn, sec(120)), line('get -e ../s.note'), think(sec(3)), line('help ge17'), until(() => annDeltaAt !== null, sec(300)), think(sec(3)), line('get -e ../s.note'), line('ed note'), line(BOB_EDIT.command), line('w'), line('q'), line('delta ../s.note'), line(BOB_EDIT.comment), think(sec(4)), line('get -r1.2 -p ../s.note')]);
    changed.emit();
  };

  // ---- auto-carry: ann types the message into the letter, makes her delta; bob prints the letter -----------------
  const carry = (opts: { maxChars?: number } = {}) => {
    if (ann.op.busy) return;
    const rest = Array.from(desk.remainingText());
    if (!rest.length) return;
    const chunk = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    ann.op.run([...loginSteps(ann), line('get -e ../s.note'), line('ed note'), line('$a'), ...wrap(chunk).map((l) => line(l)), line('.'), line('w'), line('q'), line('delta ../s.note'), line('added a line')], () => {
      // bob prints the letter as it is now
      bob.op.run([...loginSteps(bob), think(sec(3)), line('get -p ../s.note')]);
    });
    changed.emit();
  };

  const does: Record<Step, Doer> = { write: 'none', encode: 'machine', send: 'machine', carry: 'machine', route: 'none', hold: 'machine', deliver: 'machine', decode: 'machine', understand: 'person', reply: 'person' };
  const encode = (text: string): Unit[] => {
    const units: Unit[] = [];
    for (const ch of text) {
      if (ch === '\n') units.push(...encodeAscii('\r', { version: 1963, parity: 'even' }).map((u) => ({ ...u, char: '\n' })));
      else if (/[`{|}~]/.test(ch)) continue;
      else units.push(...encodeAscii(ch, { version: 1963, parity: 'even', lowercase: 'fold' }));
    }
    return units;
  };
  const decode = (units: Unit[]): string => decodeAscii(units, { version: 1963, parity: 'even' }).replace(/\r/g, '\n').toUpperCase();
  const adapter: StationAdapter = { does, code: 'ASCII on the line (the Model 33, capitals only); the letter kept in the s-file, every version woven together', encode, decode, carry };

  const stats = (): G6Stats => ({
    annGotAt,
    bobRefusedAt,
    refusal,
    annDeltaAt,
    bobGotAt,
    bobDeltaAt,
    rebuilt: [...rebuilt],
    bobWaited: bobRefusedAt !== null && bobGotAt !== null ? bobGotAt - bobRefusedAt : null,
    composed,
  });

  const names = uidNames(unix);
  const state = (): Record<string, unknown> => ({
    deltas: sfile()?.deltas.map((d) => `${d.sid} ${d.user} ${d.date}`) ?? [],
    locked: pfile(),
    sent: courier.message?.sent ?? 0,
  });

  offs.push(kernel.changed.on(() => changed.emit()));

  return {
    unix,
    kernel,
    seats,
    changed,
    active: 0,
    sfile,
    sfileText,
    pfile,
    made,
    get lastWalk() {
      return lastWalk;
    },
    inspect: () => inspect(kernel, { names, keep: 6e6 }),
    annChecksOut: () => annChecksOut(),
    bobTries,
    annDelta,
    bobsTurn,
    rebuildYesterday,
    playScene,
    stats,
    get operatorBusy() {
      return seats.some((s) => s.op.busy);
    },
    stopOperators() {
      for (const s of seats) s.op.stop();
    },
    adapter,
    state,
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      for (const s of seats) {
        s.op.dispose();
        s.typist.dispose();
      }
      unix.dispose();
      for (const s of seats) s.tty.dispose();
      changed.clear();
    },
  };
}


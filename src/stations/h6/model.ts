/**
 * H6 · Email, UUCP and Usenet (1971–1980), headless.
 *
 *   1971, BBN:  BBN-TENEXA ─ IMP ─ BBN-TENEXB      SNDMSG with CPYNET: you@BBN-TENEXA mails FRIEND@BBN-TENEXB
 *
 *   1979, four Unix machines that are not on the ARPANET, joined only by the telephone:
 *     alder ══ birch ══ cedar ══ dogwood        (each ══ a dialled call at night: two Bell 103s)
 *     you        ann      bob      your friend
 *
 * You write a letter on alder to birch!cedar!dogwood!friend: the whole path,
 * machine by machine. Your mail program hands it to UUCP: a job in alder's
 * spool for birch. At the hour alder's L.sys allows, its calling unit dials
 * birch; the modems connect; the uucicos log in, start the g protocol and
 * copy the files; birch's uuxqt runs rmail cedar!dogwood!friend, which puts a
 * job in birch's spool for cedar, to go when birch next calls cedar. Each
 * call is only as soon as the schedule says: with the default hours birch
 * calls cedar before alder has called birch, so the letter waits a night.
 * News goes the same way to every machine, each one keeping a history so a
 * repeat is thrown away.
 *
 * Everything runs on the network system's UUCP (src/systems/net/uucp.ts):
 * the calls go through the modem part's Bell 103s, dialled with the dial
 * part's pulses; the 1971 pair is the network system's nodes and a plain
 * store-and-forward node for the IMP (H2 has the IMP's full workings).
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { FORMATS } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { formatTimeOfDay, hours, minutes, sec, type Time } from '../../core/time';
import { LINE_NOISE, type LineNoiseSpec } from '../../parts/modem';
import { IMP_HOST_RATE, NetNode, Network, Router, routesFromTopology, type Packet } from '../../systems/net';
import { dateText, UucpCall, UucpSystem, type Letter, type UucpEvent, type UucpMachine } from '../../systems/net/uucp';
import { TerminalLine } from '../../systems/terminal';

/** The four machines, left to right, each with its user and its (made-up) telephone number. */
export const MACHINES = [
  { name: 'alder', user: 'you', phone: '5552010', place: 'your university' },
  { name: 'birch', user: 'ann', phone: '5553020', place: 'a lab two states away' },
  { name: 'cedar', user: 'bob', phone: '5554030', place: 'a company across the country' },
  { name: 'dogwood', user: 'friend', phone: '5555040', place: 'your friend’s university' },
] as const;
export type MachineName = (typeof MACHINES)[number]['name'];

/** The path to your friend, as you must spell it. */
export const FRIEND_PATH = 'birch!cedar!dogwood!friend';
/** Monday 19 November 1979, 21:00: you write the letter. */
export const START_DATE = { year: 1979, month: 11, day: 19 };
export const START_HOUR = 21;
/** Who calls whom, and when (the L.sys hours); the default: birch calls cedar before alder has called birch. */
export const DEFAULT_SCHEDULE: { from: MachineName; to: MachineName; hour: number }[] = [
  { from: 'alder', to: 'birch', hour: 23.5 },
  { from: 'birch', to: 'cedar', hour: 22 },
  { from: 'cedar', to: 'dogwood', hour: 2 },
];
/** AT&T's interstate direct-dial discounts of the late 1970s: evening (5–11 pm) 40 % off, night (11 pm–8 am) 60 % off. */
export function rateAt(hourOfDay: number): { name: string; factor: number } {
  if (hourOfDay >= 23 || hourOfDay < 8) return { name: 'night rate (60% off)', factor: 0.4 };
  if (hourOfDay >= 17) return { name: 'evening rate (40% off)', factor: 0.6 };
  return { name: 'day rate', factor: 1 };
}

export interface H6Machine {
  name: MachineName;
  user: string;
  place: string;
  sys: UucpSystem;
  line: TerminalLine;
  machine: UucpMachine;
  /** On the telephone now (its calling unit or its data set has the line). */
  onPhone: Signal<boolean>;
}

export interface CallRecord {
  from: MachineName;
  to: MachineName;
  startedAt: Time;
  endedAt: Time | null;
  ok: boolean | null;
  why: string;
  /** Jobs copied each way. */
  out: number;
  in: number;
  /** Minutes on the line and what they cost, in day-rate minutes. */
  minutes: number;
  cost: number;
  rate: string;
  call: UucpCall;
}

export interface H6Model extends StationModel {
  readonly machines: H6Machine[];
  machine(name: MachineName): H6Machine;
  /** The calls each night: who calls whom and at what hour. */
  readonly schedule: { from: MachineName; to: MachineName; hour: number }[];
  setCallHour(from: MachineName, to: MachineName, hour: number): void;
  /** Call now, whatever the hour (and whatever it costs). */
  callNow(from: MachineName, to: MachineName): void;
  readonly calls: CallRecord[];
  readonly current: CallRecord | null;
  readonly noise: keyof typeof LINE_NOISE;
  setNoise(n: keyof typeof LINE_NOISE): void;
  /** Your mail program on alder. */
  writeLetter(address: string, text: string): 'queued' | 'delivered' | 'bounced';
  /** Post to net.general from alder. */
  post(title: string, text: string): void;
  /** Letters in your friend's mailbox on dogwood. */
  readonly friendMail: Letter[];
  readonly events: UucpEvent[];
  /** 1971: two TENEX machines at BBN and their IMP. */
  readonly arpanet: { net: Network; mailbox: { from: string; text: string; t: Time }[]; send(text: string): void; sending: boolean };
  /** The time of day (hours) and date now. */
  clock(): { hour: number; date: string; night: boolean };
  readonly changed: Emitter<void>;
  stats(): H6Stats;
}

export interface H6Stats {
  calls: number;
  callMinutes: number;
  /** In day-rate minutes. */
  cost: number;
  letters: number;
  /** The last letter to reach your friend: when it left, when it arrived, through which machines. */
  last: { sentAt: Time; arrivedAt: Time; route: string[]; from: string } | null;
  bounced: number;
  newsAt: Record<string, number>;
}

const DOES: Record<Step, Doer> = {
  write: 'person', // you write the letter at alder's terminal
  encode: 'machine', // the terminal and the mail program: ASCII
  send: 'machine', // uucico, at the hour L.sys allows
  carry: 'machine', // Bell 103 modems on dialled telephone calls
  route: 'person', // you spell out the whole path; each rmail only takes the next name off it
  hold: 'machine', // the spool on each machine, waiting for the night's call
  deliver: 'machine', // rmail puts it in your friend's mailbox on dogwood
  decode: 'machine', // the mail program shows it on your friend's terminal
  understand: 'person', // your friend reads it in the morning
  reply: 'none',
};

export function createUucpNet(ctx: ModelContext): H6Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = START_DATE;
  sim.clockStart = START_HOUR;
  const changed = new Emitter<void>();
  const timers = new Set<EventHandle>();
  const offs: (() => void)[] = [];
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

  // ---- the four machines ------------------------------------------------------------------------------------------------------
  const machines: H6Machine[] = MACHINES.map((m) => {
    const line = new TerminalLine(sim, FORMATS.bell103, `${m.name}: its modem`);
    const sys = new UucpSystem(sim, m.name, [m.user]);
    return { name: m.name, user: m.user, place: m.place, sys, line, machine: { sys, port: line.port, td: line.toTerminal, rd: line.toHost, phone: m.phone }, onPhone: boolSignal(sim, `${m.name}: on the telephone`, false) };
  });
  const byName = (n: string) => machines.find((m) => m.name === n)!;
  const schedule = DEFAULT_SCHEDULE.map((s) => ({ ...s }));
  if (Array.isArray(ctx.params.schedule)) {
    for (const s of ctx.params.schedule as { from: MachineName; to: MachineName; hour: number }[]) {
      const e = schedule.find((x) => x.from === s.from && x.to === s.to);
      if (e) e.hour = s.hour;
    }
  }
  // L.sys: each neighbour, its number, and whether this machine calls it (and when)
  for (const s of schedule) {
    byName(s.from).sys.addNeighbor({ name: s.to, phone: byName(s.to).machine.phone, callAt: s.hour });
    byName(s.to).sys.addNeighbor({ name: s.from, phone: byName(s.from).machine.phone, callAt: null });
  }
  let noise: keyof typeof LINE_NOISE = (ctx.params.noise as keyof typeof LINE_NOISE) in LINE_NOISE ? (ctx.params.noise as keyof typeof LINE_NOISE) : 'ordinary';

  // ---- the night's calls ------------------------------------------------------------------------------------------------------
  const calls: CallRecord[] = [];
  let current: CallRecord | null = null;
  const nextAt = (hour: number): Time => {
    const now = sim.timeOfDay() ?? 0;
    let dh = hour - now;
    if (dh <= 1e-6) dh += 24;
    return sim.now + hours(dh);
  };
  const callHandles = new Map<string, EventHandle>();
  const planCall = (s: { from: MachineName; to: MachineName; hour: number }) => {
    const key = `${s.from}>${s.to}`;
    const old = callHandles.get(key);
    if (old) {
      sim.cancel(old);
      timers.delete(old);
    }
    callHandles.set(key, later(nextAt(s.hour) - sim.now, () => placeCall(s.from, s.to, true), `${s.from} calls ${s.to} (cron and L.sys)`));
  };
  const busy = (m: H6Machine) => m.onPhone.value;
  const placeCall = (from: MachineName, to: MachineName, scheduled: boolean) => {
    const a = byName(from);
    const b = byName(to);
    if (scheduled) planCall(schedule.find((x) => x.from === from && x.to === to)!);
    if (busy(a) || busy(b)) {
      // a line is in use: uucico tries again in ten minutes
      later(minutes(10), () => placeCall(from, to, false), `${from} tries ${to} again`);
      return;
    }
    a.onPhone.set(true);
    b.onPhone.set(true);
    const call = new UucpCall(sim, a.machine, b.machine, { noise: LINE_NOISE[noise] as LineNoiseSpec, numberFor: (num) => machines.find((m) => m.machine.phone === num)?.machine ?? null });
    const rate = rateAt(sim.timeOfDay() ?? 0);
    const rec: CallRecord = { from, to, startedAt: sim.now, endedAt: null, ok: null, why: '', out: 0, in: 0, minutes: 0, cost: 0, rate: rate.name, call };
    calls.push(rec);
    current = rec;
    callSeq.send({ t0: sim.now, t1: sim.now + sec(1), from, to, label: `${from} dials ${to}`, color: '#ffb347' });
    call.said.on((x) => {
      conv.push(`${x.who}: ${x.text}\n`, x.who === from ? 'tx' : 'rx', x.t);
    });
    call.changed.on(() => changed.emit());
    call.done.on(({ ok, why, result }) => {
      rec.endedAt = sim.now;
      rec.ok = ok;
      rec.why = why;
      rec.out = result?.sent.length ?? 0;
      rec.in = call.called?.jobsSent ?? 0;
      rec.minutes = Math.ceil((sim.now - rec.startedAt) / minutes(1));
      rec.cost = rec.minutes * rate.factor;
      a.onPhone.set(false);
      b.onPhone.set(false);
      if (current === rec) current = null;
      callSeq.send({ t0: rec.startedAt, t1: sim.now, from, to, label: `${ok ? '' : '✗ '}call: ${rec.minutes} min, ${rec.out} job${rec.out === 1 ? '' : 's'} out${ok ? '' : ` (${why})`}`, color: ok ? '#7ee081' : undefined, lost: ok ? undefined : true });
      paper.row({ when: stamp(), where: `${from} → ${to}`, what: ok ? 'call ends' : 'call fails', job: `${rec.minutes} min at the ${rate.name}`, ...spoolCells(), note: ok ? 'hung up: the spool jobs copied are gone from the caller' : why });
      changed.emit();
      // the call's modems and sessions are done with
      later(sec(1), () => call.dispose(), 'the call is put away');
    });
    paper.row({ when: stamp(), where: `${from} → ${to}`, what: 'call', job: `dial ${b.machine.phone.replace(/^(\d{3})/, '$1-')}`, ...spoolCells(), note: `${scheduled ? 'the hour in L.sys' : 'called now'}: ${rate.name}` });
    changed.emit();
  };
  for (const s of schedule) planCall(s);

  const setCallHour = (from: MachineName, to: MachineName, hour: number) => {
    const s = schedule.find((x) => x.from === from && x.to === to);
    if (!s) return;
    s.hour = ((hour % 24) + 24) % 24;
    const n = byName(from).sys.neighbors.get(to);
    if (n) n.callAt = s.hour;
    planCall(s);
    changed.emit();
  };

  // ---- mail and news on alder ------------------------------------------------------------------------------------------------
  const alder = byName('alder');
  const dogwood = byName('dogwood');
  const events: UucpEvent[] = [];
  const spoolCells = () => Object.fromEntries(machines.map((m) => [m.name, m.sys.spool.length]));
  const stamp = () => {
    const tod = sim.timeOfDay();
    return `${dateText(sim).slice(0, 10)} ${tod === null ? '' : formatTimeOfDay(tod)}`;
  };
  for (const m of machines) {
    offs.push(
      m.sys.events.on((e) => {
        events.push(e);
        if (events.length > 2000) events.splice(0, 500);
        if (e.what === 'queued' || e.what === 'forwarded' || e.what === 'delivered' || e.what === 'bounced' || e.what === 'news' || e.what === 'duplicate' || e.what === 'got' || e.what === 'posted') {
          paper.row({ when: stamp(), where: m.name, what: e.what, job: e.job?.summary ?? '', ...spoolCells(), note: e.note });
        }
        changed.emit();
      }),
    );
  }
  let lettersSeen = 0;
  offs.push(
    dogwood.sys.events.on((e) => {
      if (e.what !== 'delivered') return;
      const box = dogwood.sys.mailboxes.get('friend') ?? [];
      const fresh = box.slice(lettersSeen);
      lettersSeen = box.length;
      for (const l of fresh) {
        if (!courierLetters.has(l.body)) continue;
        courier.receive(l.body);
        courier.record('carry', 'machine', 'Bell 103 modems on dialled calls, one machine to the next', `${l.route.length - 1} calls: ${l.route.join(' → ')}`);
        courier.record('hold', 'machine', 'the spool on each machine', `waited ${Math.round((l.arrivedAt - l.sentAt) / hours(1))} hours in spools between the calls`);
        courier.record('deliver', 'machine', 'rmail on dogwood', `into friend’s mailbox, from ${l.from}`);
        courier.record('decode', 'machine', 'the mail program on dogwood', l.body);
        // your friend reads the mail in the morning
        const tod = sim.timeOfDay() ?? 9;
        const wait = tod >= 8 && tod < 22 ? hours(0.2) : hours(((8 - tod + 24) % 24) + 0.25);
        later(wait, () => courier.record('understand', 'person', 'your friend, over breakfast', l.body), 'your friend reads the mail');
      }
    }),
  );
  const courierLetters = new Set<string>();
  const writeLetter = (address: string, text: string) => {
    const r = alder.sys.mail('you', address.trim(), text);
    changed.emit();
    return r;
  };
  const post = (title: string, text: string) => {
    alder.sys.post('net.general', title, text, 'you');
    changed.emit();
  };

  // ---- 1971: mail with @ between two TENEX machines at BBN ------------------------------------------------------------------
  const arpanet = new Network(sim, 'the ARPANET at BBN, 1971');
  const tenexA = new NetNode(arpanet, 'TENEXA', 'BBN-TENEXA');
  const tenexB = new NetNode(arpanet, 'TENEXB', 'BBN-TENEXB');
  const imp = new Router(arpanet, 'IMP5', 'the IMP at BBN');
  const la = arpanet.link(tenexA, imp, { name: 'BBN-TENEXA–IMP', bitsPerSecond: IMP_HOST_RATE, delay: 0.05 });
  arpanet.link(imp, tenexB, { name: 'IMP–BBN-TENEXB', bitsPerSecond: IMP_HOST_RATE, delay: 0.05 });
  imp.table = routesFromTopology(arpanet, imp);
  const mailbox1971: { from: string; text: string; t: Time }[] = [];
  let sending1971 = false;
  offs.push(
    tenexB.received.on(({ packet }) => {
      const p = packet as Packet<{ to: string; from: string; text: string }>;
      mailbox1971.push({ from: p.payload.from, text: p.payload.text, t: sim.now });
      sending1971 = false;
      paper.row({ when: stamp(), where: 'BBN-TENEXB', what: 'delivered', job: `mail for ${p.payload.to}`, ...spoolCells(), note: 'CPYNET appended it to FRIEND’s MAILBOX file' });
      changed.emit();
    }),
  );
  const send1971 = (text: string) => {
    sending1971 = true;
    const bytes = text.length + 40;
    la.a.send(arpanet.packet({ kind: 'mail', src: 'TENEXA', dst: 'TENEXB', bits: 32 + bytes * 8, header: { to: 'FRIEND@BBN-TENEXB', from: 'YOU@BBN-TENEXA' }, payload: { to: 'FRIEND@BBN-TENEXB', from: 'YOU@BBN-TENEXA', text }, label: 'FRIEND@BBN-TENEXB', color: '#ffb347' }));
    changed.emit();
  };

  // ---- Wire lens -------------------------------------------------------------------------------------------------------------
  wire.span = hours(8);
  const callSeq = wire.sequence({ id: 'calls', label: 'Every night’s calls (an arrow from the caller to the machine it called; green: work copied)', lanes: machines.map((m) => m.name) });
  for (const m of machines) {
    const tr = wire.track({ id: `phone-${m.name}`, label: `${m.name}: on the telephone`, kind: 'digital', high: 'on a call', low: 'idle' });
    offs.push(tr.bind(m.onPhone));
  }
  const conv = wire.bytes({ id: 'conversation', label: 'The conversations, as each uucico said them (tx: the caller; rx: the machine it called)' });

  // ---- Paper lens -------------------------------------------------------------------------------------------------------------
  paper.define('The spools, night by night', [
    { key: 'when', label: 'When', predict: false },
    { key: 'where', label: 'Where', predict: false },
    { key: 'what', label: 'What', predict: false },
    { key: 'job', label: 'Job', predict: false },
    ...machines.map((m) => ({ key: m.name, label: `${m.name} spool`, hint: `jobs waiting in ${m.name}’s spool for a call` })),
    { key: 'note', label: 'Why', predict: false },
  ]);

  // ---- auto-carry ---------------------------------------------------------------------------------------------------------------
  const carry = (opts?: { maxChars?: number }) => {
    if (courier.allSent) return;
    const rest = Array.from(courier.remaining());
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    const text = rest.slice(0, n).join('');
    // you type the letter at alder's terminal: about three characters a second, then the mail program takes it
    later(sec(Math.max(2, n / 3)), () => {
      courier.advance(n);
      courier.record('encode', 'machine', 'alder’s terminal and mail program', `ASCII: ${encodeAscii(text.slice(0, 16), { version: 1967 }).map((u) => u.code).join(' ')}${text.length > 16 ? ' …' : ''}`);
      courier.record('route', 'person', 'you, spelling out the whole path', FRIEND_PATH);
      courierLetters.add(text);
      writeLetter(FRIEND_PATH, text);
      courier.record('send', 'machine', 'uucico on alder', `a job in alder’s spool for birch: D. and X. files; rmail ${FRIEND_PATH.split('!').slice(1).join('!')} at birch`);
    }, 'you write the letter');
  };

  const setNoise = (n: keyof typeof LINE_NOISE) => {
    noise = n;
    changed.emit();
  };

  const clock = () => {
    const hour = sim.timeOfDay() ?? 0;
    return { hour, date: dateText(sim), night: hour >= 21 || hour < 7 };
  };

  const stats = (): H6Stats => {
    const box = dogwood.sys.mailboxes.get('friend') ?? [];
    const last = box[box.length - 1] ?? null;
    return {
      calls: calls.filter((c) => c.endedAt !== null).length,
      callMinutes: calls.reduce((s, c) => s + c.minutes, 0),
      cost: calls.reduce((s, c) => s + c.cost, 0),
      letters: box.length,
      last: last ? { sentAt: last.sentAt, arrivedAt: last.arrivedAt, route: last.route, from: last.from } : null,
      bounced: machines.reduce((s, m) => s + m.sys.bounced.length, 0),
      newsAt: Object.fromEntries(machines.map((m) => [m.name, m.sys.news.length])),
    };
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII letters in UUCP spool files, copied by the g protocol over Bell 103 calls',
    encode: (t) => encodeAscii(t, { version: 1967 }),
    decode: (u) => decodeAscii(u, { version: 1967 }),
    carry,
  };

  const state = (): Record<string, unknown> => {
    const s = stats();
    const c = clock();
    return {
      now: `${c.date}${c.night ? ' (night)' : ''}`,
      schedule: schedule.map((x) => `${x.from}→${x.to} ${formatTimeOfDay(x.hour)}`).join(', '),
      'calling now': current ? `${current.from} → ${current.to}` : 'nobody',
      spools: machines.map((m) => `${m.name} ${m.sys.spool.length}`).join(', '),
      'letters for your friend': s.letters,
      'calls made': `${s.calls} (${s.callMinutes} min)`,
      'news at each machine': Object.entries(s.newsAt).map(([k, v]) => `${k} ${v}`).join(', '),
    };
  };

  return {
    adapter,
    machines,
    machine: (n) => byName(n),
    schedule,
    setCallHour,
    callNow: (from, to) => placeCall(from, to, false),
    calls,
    get current() {
      return current;
    },
    get noise() {
      return noise;
    },
    setNoise,
    writeLetter,
    post,
    get friendMail() {
      return dogwood.sys.mailboxes.get('friend') ?? [];
    },
    events,
    arpanet: {
      net: arpanet,
      mailbox: mailbox1971,
      send: send1971,
      get sending() {
        return sending1971;
      },
    },
    clock,
    changed,
    stats,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      for (const c of calls) c.call.dispose();
      for (const m of machines) {
        m.sys.dispose();
        m.line.dispose();
      }
      arpanet.dispose();
      changed.clear();
    },
  };
}

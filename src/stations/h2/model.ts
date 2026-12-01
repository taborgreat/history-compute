/**
 * H2 · ARPANET (1969), headless.
 *
 *   Model 33 ─(110 baud)─ Sigma 7 at UCLA ─(1822)─ IMP 1 ═══ 50 kbit/s ═══ IMP 2 ─(1822)─ SDS 940 at SRI
 *                                                     ╚══ IMP 3 (UCSB) ══╝   ╚══ IMP 4 (Utah)
 *
 * A character typed at UCLA goes to the Sigma 7 on the Model 33's line; the
 * network program there hands it to IMP 1 as a one-character message; the
 * IMPs carry it as a packet to IMP 2, which hands it to the SDS 940; the 940
 * echoes it, and the echo comes back the same way to be printed. On 29
 * October 1969 the 940's Exec, given L, O and G, recognised LOG and began to
 * type back the rest of LOGIN, and the system crashed: the first message
 * across the ARPANET was "LO". An hour or so later it worked.
 *
 * Eras: 'first-try' (29 October 1969, the first attempt: it crashes after LO),
 * 'after-fix' (the same evening, 22:30: the log-in goes through). Mail (1971):
 * the UCLA host's mail program sends your message to FRIEND@SRI as one network
 * message, filed in your friend's mailbox at SRI.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { Imp, ImpHost, IMP_HOST_RATE, IMP_LINE_RATE, IMP_US_PER_MILE, Network, traceHops, type ImpEvent, type ImpMessage, type Link } from '../../systems/net';
import { Model33, model33Name, strokesFor, traceModel33, Typist, type PortChar } from '../../systems/terminal';
import { LINES, milesBetween, site, SITES, type SiteId } from './sites';

export type Era = 'first-try' | 'after-fix';
export type ExecState = 'command' | 'name' | 'password' | 'logged in' | 'crashed';

/** The links (host-to-host channels) this bench uses: remote typing, and mail. */
export const LINK_TERMINAL = 1;
export const LINK_MAIL = 2;
/** The 940's Exec, from a character arriving to its echo going out (not found; assumed). */
export const EXEC_US = ms(1);
/** The Sigma 7's network program, a character from the terminal to the IMP and back (not found; assumed). */
export const PROGRAM_US = ms(1);

const IMP_OF: Record<SiteId, string> = { UCLA: 'IMP1', SRI: 'IMP2', UCSB: 'IMP3', UTAH: 'IMP4' };
const HOST_OF: Record<SiteId, string> = { UCLA: 'SIGMA7', SRI: 'SDS940', UCSB: 'IBM360', UTAH: 'PDP10' };

export interface H2Line {
  index: number;
  a: SiteId;
  b: SiteId;
  miles: number;
  link: Link;
}

export interface Talk {
  who: 'kline' | 'duvall';
  text: string;
  t: Time;
}

export interface H2Model extends StationModel {
  readonly net: Network;
  readonly imps: Map<SiteId, Imp>;
  readonly hosts: Map<SiteId, ImpHost>;
  readonly lines: H2Line[];
  readonly tty: Model33;
  readonly typist: Typist;
  readonly era: Era;
  /** Go to an era: SRI's host is started afresh. */
  setEra(e: Era): void;
  /** 'login': the UCLA terminal talks to SRI; 'mail': to the Sigma 7's own mail program (1971). */
  readonly mode: 'login' | 'mail';
  startMail(): void;
  stopMail(): void;
  readonly exec: { state: ExecState; line: string; name: string };
  readonly loggedIn: boolean;
  readonly crashed: boolean;
  /** FRIEND's (and anyone's) mailbox at SRI. */
  readonly mailbox: Map<string, string[]>;
  /** 29 October 1969: type L, O, G as Kline did, a few seconds apart, on the first try. */
  replay(): void;
  /** The operator logs in at SRI (after the fix): LOG, a name, a password. */
  logIn(): void;
  /** Phone talk between UCLA and SRI. */
  readonly talk: Emitter<Talk>;
  /** Every character's round trip, terminal to SRI and back to the printer, µs. */
  readonly roundTrips: Time[];
  readonly events: ImpEvent[];
  readonly changed: Emitter<void>;
  cut(i: number): void;
  mend(i: number): void;
  toggle(i: number): void;
  stats(): H2Stats;
}

export interface H2Stats {
  /** Characters that went across to SRI and came back. */
  echoed: number;
  meanRoundTrip: Time | null;
  /** Packets on the IMP-to-IMP lines (not counting acknowledgments and routing). */
  packets: number;
  /** Hops they made. */
  hops: number;
  mails: number;
  /** Packets in the last mail. */
  mailPackets: number;
  retransmits: number;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the terminal
  encode: 'machine', // the Model 33's keyboard sets the ASCII bits
  send: 'machine', // the Sigma 7's network program hands it to IMP 1
  carry: 'machine', // the IMPs and the 50 kbit/s leased lines
  route: 'machine', // each IMP's routing table
  hold: 'machine', // the IMPs' buffers, then your friend's mailbox file at SRI
  deliver: 'machine', // the SDS 940 files it in the mailbox
  decode: 'machine', // the terminal at SRI prints it
  understand: 'person', // your friend reads it
  reply: 'none',
};

const fold = (ch: string) => decodeAscii(encodeAscii(ch.toUpperCase(), { version: 1967 }), { version: 1967 });

export function createArpanet(ctx: ModelContext): H2Model {
  const { sim, courier, wire, paper } = ctx;
  const changed = new Emitter<void>();
  const talk = new Emitter<Talk>();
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

  // ---- the network: four IMPs, four hosts, four leased lines --------------------------------------------------------------------
  const net = new Network(sim, 'the ARPANET');
  const imps = new Map<SiteId, Imp>();
  const hosts = new Map<SiteId, ImpHost>();
  for (const s of SITES) {
    const imp = new Imp(net, s.name, s.imp);
    const host = new ImpHost(net, HOST_OF[s.id], `${s.host} (${s.name})`, IMP_OF[s.id]);
    const cable = net.link(host, imp, { name: `${s.host}–IMP ${s.imp}`, bitsPerSecond: IMP_HOST_RATE, delay: 0.05 });
    host.port = cable.a;
    imp.hostPort = cable.b;
    imps.set(s.id, imp);
    hosts.set(s.id, host);
  }
  const lines: H2Line[] = LINES.map(([a, b], index) => {
    const miles = milesBetween(a, b);
    const link = net.link(imps.get(a)!, imps.get(b)!, { name: `${site(a).name}–${site(b).name}`, bitsPerSecond: IMP_LINE_RATE, delay: miles * IMP_US_PER_MILE });
    return { index, a, b, miles, link };
  });
  for (const imp of imps.values()) imp.start(SITES.length);
  const ucla = hosts.get('UCLA')!;
  const sri = hosts.get('SRI')!;
  const sriImp = imps.get('SRI')!;

  // ---- the terminal at UCLA -----------------------------------------------------------------------------------------------------
  const tty = new Model33(sim, { set: 'KSR', ascii: 1967, duplex: 'full', name: 'the Model 33 at UCLA' });
  const typist = new Typist(sim, tty, { cps: typeof ctx.params.cps === 'number' ? ctx.params.cps : 3 });
  const port = tty.port;

  // ---- the era and the date -----------------------------------------------------------------------------------------------------
  let era: Era = ctx.params.era === 'after-fix' ? 'after-fix' : 'first-try';
  let mode: 'login' | 'mail' = 'login';
  const setDate = () => {
    if (mode === 'mail') {
      sim.calendar = null;
      sim.clockStart = null;
      sim.dateStart = 'Late 1971';
    } else {
      sim.calendar = { year: 1969, month: 10, day: 29 };
      sim.dateStart = null;
      // the first try at about nine in the evening; "22:30 Talked to SRI ImpHost to ImpHost" (the IMP log)
      sim.clockStart = era === 'first-try' ? 21 : 22.5;
    }
  };
  setDate();

  // ---- the SDS 940's Exec at SRI ---------------------------------------------------------------------------------------------------
  const exec = { state: 'command' as ExecState, line: '', name: '' };
  let crashed = false;
  const mailbox = new Map<string, string[]>();
  const echoToUcla = (bytes: number[], label: string) => {
    // a crashed host sends nothing more
    if (!crashed) sri.send({ toImp: 'IMP1', toHost: ucla.address, link: LINK_TERMINAL, bytes, purpose: 'echo', label });
  };
  const sriChar = (code: number) => {
    if (crashed) return;
    const ch = String.fromCharCode(code);
    if (exec.state === 'password') {
      // "the teletype echo… suppressed"
      if (ch === '.') {
        exec.state = 'logged in';
        const t = sim.timeOfDay();
        const hh = t === null ? '' : ` ${String(Math.floor(t)).padStart(2, '0')}:${String(Math.floor((t % 1) * 60)).padStart(2, '0')}`;
        later(EXEC_US, () => echoToUcla(asciiBytes(`\r\nOK 29 OCT 69${hh}\r\n`), 'OK'), 'the Exec logs you in');
        changed.emit();
      }
      return;
    }
    later(EXEC_US, () => echoToUcla([code], model33Name(code, 1967)), 'the Exec echoes the character');
    if (exec.state === 'command') {
      if (code === 13 || code === 10) {
        exec.line = '';
        return;
      }
      exec.line += ch.toUpperCase();
      if (exec.line === 'LOG') {
        // command recognition: "the computer immediately responds by 'taking wings' and typing back the remainder of the command"
        if (era === 'first-try') {
          crashed = true;
          sri.dead = true;
          sriImp.hostDead = true;
          talk.emit({ who: 'duvall', text: 'It crashed.', t: sim.now });
          changed.emit();
          return;
        }
        later(EXEC_US * 2, () => echoToUcla(asciiBytes('IN '), 'IN'), 'the Exec types back the rest of LOGIN');
        exec.state = 'name';
        exec.line = '';
      }
    } else if (exec.state === 'name') {
      if (ch === '.') {
        exec.name = exec.line;
        exec.line = '';
        exec.state = 'password';
        later(EXEC_US * 2, () => echoToUcla(asciiBytes('\r\nPASSWORD-'), 'PASSWORD-'), 'the Exec asks for the password');
      } else exec.line += ch.toUpperCase();
    }
    changed.emit();
  };
  sri.got.on(({ msg }) => {
    if (msg.link === LINK_TERMINAL) {
      for (const b of msg.bytes) {
        const code = b & 0x7f;
        if (mode === 'login' && code >= 32 && code < 127) talk.emit({ who: 'duvall', text: `Got the ${String.fromCharCode(code)}.`, t: sim.now });
        sriChar(code);
      }
    } else if (msg.link === LINK_MAIL) fileMail(msg);
  });

  // ---- the Sigma 7 at UCLA: the network program (1969) and the mail program (1971) -----------------------------------------------
  const sentAt: Time[] = []; // when each character left the terminal, in order, waiting for its echo
  const roundTrips: Time[] = [];
  let mailLine = '';
  let mailBody: string[] = [];
  let mails = 0;
  let mailPackets = 0;
  const toTty = (bytes: number[]) => port.send(bytes);
  port.received.on((c: PortChar) => onTerminalChar(c));
  const onTerminalChar = (c: PortChar) => {
    const code = c.code;
    if (mode === 'login') {
      // Kline's program: each character goes straight to SRI, a one-character message
      later(
        PROGRAM_US,
        () => {
          if (code >= 32 && code < 127) {
            sentAt.push(c.t - port.charUs);
            talk.emit({ who: 'kline', text: `Did you get the ${String.fromCharCode(code)}?`, t: sim.now });
          }
          ucla.send({ toImp: 'IMP2', toHost: sri.address, link: LINK_TERMINAL, bytes: [code], purpose: 'char', label: model33Name(code, 1967) });
        },
        'the network program hands the character to IMP 1',
      );
      return;
    }
    // the mail program echoes what you type itself, and keeps the lines
    later(PROGRAM_US, () => toTty(code === 13 ? [13, 10] : code === 10 ? [] : [code]), 'the mail program echoes the character');
    if (code === 10) return;
    if (code === 13) {
      if (mailLine === '' && mailBody.length) sendMail();
      else if (mailLine !== '') mailBody.push(mailLine);
      mailLine = '';
      return;
    }
    if (code < 32 || code === 127) return;
    const ch = String.fromCharCode(code);
    mailLine += ch;
    matchCourier(ch);
  };
  ucla.got.on(({ msg, t }) => {
    if (msg.link !== LINK_TERMINAL) return;
    toTty(msg.bytes);
    // the echo of a character typed here: its round trip ends when its last unit is printed
    for (const b of msg.bytes) {
      const code = b & 0x7f;
      if (code < 32 || code >= 127 || msg.purpose !== 'echo' || msg.label !== model33Name(code, 1967)) continue;
      const t0 = sentAt.shift();
      if (t0 !== undefined) roundTrips.push(t + port.charUs * (1 + port.queued) - t0);
    }
    changed.emit();
  });
  ucla.answered.on(({ msg }) => {
    if (msg.link === LINK_MAIL && msg.kind === 'rfnm') {
      later(PROGRAM_US, () => toTty(asciiBytes(`SENT TO FRIEND@SRI\r\n`)), 'the mail program reports');
    }
    changed.emit();
  });

  // ---- mail (1971) ----------------------------------------------------------------------------------------------------------------
  const skipUntypeable = () => {
    for (let ch = courier.peek(); ch !== null && strokesFor(tty, ch) === null; ch = courier.peek()) courier.advance();
  };
  const matchCourier = (ch: string) => {
    skipUntypeable();
    const next = courier.peek();
    if (next !== null && fold(next) === ch) {
      courier.advance();
      courier.record('encode', 'machine', 'the Model 33 at UCLA', `${encodeAscii(mailBody.concat(mailLine).join(' ').slice(-40), { version: 1967 }).map((u) => u.code).join(' ')}`);
    }
  };
  const startMail = () => {
    if (mode === 'mail') return;
    mode = 'mail';
    mailLine = '';
    mailBody = [];
    setDate();
    later(PROGRAM_US, () => toTty(asciiBytes('\r\nMAIL TO FRIEND@SRI\r\n')), 'the mail program starts');
    changed.emit();
  };
  const stopMail = () => {
    if (mode === 'login') return;
    mode = 'login';
    setDate();
    changed.emit();
  };
  const sendMail = () => {
    const text = mailBody.join('\n');
    mailBody = [];
    const bytes = asciiBytes(`FRIEND@SRI\r\n${text.replace(/\n/g, '\r\n')}`);
    mailPackets = Math.max(1, Math.ceil(bytes.length / 126));
    ucla.send({ toImp: 'IMP2', toHost: sri.address, link: LINK_MAIL, bytes, purpose: 'mail', label: `mail (${bytes.length} bytes)` });
    courier.record('send', 'machine', 'the Sigma 7’s mail program, through the 1822 interface to IMP 1', `one message of ${32 + bytes.length * 8} bits (a 32-bit leader and ${bytes.length} bytes) for FRIEND@SRI`);
    changed.emit();
  };
  const fileMail = (msg: ImpMessage) => {
    const raw = decodeAscii(msg.bytes.map((b) => b & 0x7f), { version: 1967 });
    const nl = raw.indexOf('\r\n');
    const to = (nl >= 0 ? raw.slice(0, nl) : 'FRIEND@SRI').split('@')[0];
    const text = (nl >= 0 ? raw.slice(nl + 2) : raw).replace(/\r\n/g, '\n');
    let box = mailbox.get(to);
    if (!box) mailbox.set(to, (box = []));
    box.push(text);
    mails++;
    courier.receive(text.replace(/\n/g, ' '));
    courier.record('carry', 'machine', 'IMPs 1 and 2 and the 50 kbit/s line', `${mailPackets} packet${mailPackets === 1 ? '' : 's'} of up to 1008 bits, each acknowledged by the next IMP; RFNM back to UCLA`);
    courier.record('route', 'machine', 'each IMP’s routing table', `IMP 1 → IMP 2 by the best estimate (the routing tables pass between IMPs every half-second)`);
    courier.record('hold', 'machine', 'the IMPs’ buffers, then the mailbox file at SRI', `${to}’s mailbox at SRI: ${box.length} message${box.length === 1 ? '' : 's'}`);
    courier.record('deliver', 'machine', 'the SDS 940 at SRI', `filed in ${to}’s mailbox`);
    courier.record('decode', 'machine', 'the terminal at SRI', text);
    courier.record('understand', 'person', 'your friend', text);
    changed.emit();
  };

  // ---- auto-carry and the replays ---------------------------------------------------------------------------------------------------
  const typeAt = (dt: Time, text: string) => later(dt, () => typist.type(text), 'the operator types');
  const replay = () => {
    setEra('first-try');
    stopMail();
    typeAt(sec(0.5), 'L');
    typeAt(sec(4), 'O');
    typeAt(sec(7.5), 'G');
  };
  const logIn = () => {
    if (era !== 'after-fix') setEra('after-fix');
    stopMail();
    typeAt(sec(0.3), 'LOG');
    typeAt(sec(3.5), 'KLINE.');
    typeAt(sec(7), 'CSK.');
  };
  const carry = (opts?: { maxChars?: number }) => {
    if (courier.allSent) return;
    startMail();
    skipUntypeable();
    const rest = Array.from(courier.remaining());
    const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
    typeAt(ms(200), rest.slice(0, n).join('') + '\n\n');
  };

  const setEra = (e: Era) => {
    era = e;
    crashed = false;
    sri.dead = false;
    sriImp.hostDead = false;
    exec.state = 'command';
    exec.line = '';
    exec.name = '';
    setDate();
    changed.emit();
  };

  // ---- Wire lens --------------------------------------------------------------------------------------------------------------------
  wire.span = sec(0.6);
  const offs: (() => void)[] = [];
  offs.push(traceModel33(wire, tty, { host: 'the Sigma 7', selector: false, bytes: false }));
  const lanes = ['Sigma 7 (UCLA)', 'IMP 1 (UCLA)', 'IMP 3 (UCSB)', 'IMP 2 (SRI)', 'SDS 940 (SRI)', 'IMP 4 (Utah)'];
  const laneOf: Record<string, string> = { SIGMA7: lanes[0], IMP1: lanes[1], IMP3: lanes[2], IMP2: lanes[3], SDS940: lanes[4], IMP4: lanes[5] };
  const hopSeq = wire.sequence({ id: 'net', label: 'Every message and packet: host → IMP → IMP → host (acknowledgments and routing left out)', lanes });
  offs.push(traceHops(net, hopSeq, { filter: (r) => r.packet.kind !== 'routing' && r.packet.kind !== 'ack', lane: (a) => laneOf[a] ?? null }));
  const bytesLog = wire.bytes({ id: 'ucla-sri', label: 'Between UCLA and SRI (tx: typed at UCLA; rx: back from SRI)' });
  offs.push(
    ucla.got.on(({ msg, t }) => msg.link === LINK_TERMINAL && msg.bytes.forEach((b) => bytesLog.push(b & 0x7f, 'rx', t))),
    sri.got.on(({ msg, t }) => msg.link === LINK_TERMINAL && msg.bytes.forEach((b) => bytesLog.push(b & 0x7f, 'tx', t))),
  );

  // ---- Paper lens: what each IMP did --------------------------------------------------------------------------------------------------
  paper.define('What each IMP did', [
    { key: 'imp', label: 'IMP', predict: false },
    { key: 'what', label: 'Event', hint: 'from its host, onto a line, acknowledged, to its host, a RFNM, a line declared dead' },
    { key: 'ref', label: 'Message · packet', predict: false },
    { key: 'bits', label: 'Bits', hint: 'on the line (17 characters of overhead and the text) or the 1822 cable (the 32-bit leader and the text)' },
    { key: 'via', label: 'Line to', hint: 'the IMP it went to: the routing table’s best estimate' },
    { key: 'note', label: 'Why', predict: false },
  ]);
  const events: ImpEvent[] = [];
  let packets = 0;
  let hops = 0;
  let retransmits = 0;
  for (const imp of imps.values()) {
    offs.push(
      imp.events.on((e) => {
        events.push(e);
        if (events.length > 3000) events.splice(0, 1000);
        if (e.what === 'retransmit') retransmits++;
        paper.row({ imp: imp.name, what: e.what, ref: e.ref, bits: e.bits || '', via: e.via ?? '', note: e.note ?? '' });
      }),
    );
  }
  offs.push(
    net.hopArrived.on((r) => {
      if (r.packet.kind === 'packet' && r.from.startsWith('IMP') && r.to.startsWith('IMP')) {
        hops++;
        if ((r.packet.payload as { pkt?: number }).pkt === 1) packets++;
      }
    }),
  );

  const cut = (i: number) => {
    lines[i]?.link.cut();
    changed.emit();
  };
  const mend = (i: number) => {
    lines[i]?.link.mend();
    changed.emit();
  };

  const stats = (): H2Stats => ({
    echoed: roundTrips.length,
    meanRoundTrip: roundTrips.length ? roundTrips.reduce((a, b) => a + b, 0) / roundTrips.length : null,
    packets,
    hops,
    mails,
    mailPackets,
    retransmits,
  });

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII (1968, the network standard of RFC 20), capitals from the Model 33, in IMP packets',
    encode: (t) => encodeAscii(t.toUpperCase(), { version: 1967 }),
    decode: (u) => decodeAscii(u, { version: 1967 }),
    carry,
  };

  const state = (): Record<string, unknown> => ({
    era: era === 'first-try' ? '29 October 1969, about 9 pm: the first try' : mode === 'mail' ? 'late 1971: mail' : '29 October 1969, 22:30',
    terminal: mode === 'login' ? 'talking to SRI' : 'the mail program',
    'SRI’s Exec': crashed ? 'crashed' : exec.state,
    'characters echoed': roundTrips.length,
    'mean round trip': roundTrips.length ? `${Math.round(stats().meanRoundTrip! / 1000)} ms` : '—',
    'mail at SRI': [...mailbox.values()].reduce((s, b) => s + b.length, 0),
    'lines cut': lines.filter((l) => !l.link.up).map((l) => `${l.a}–${l.b}`).join(', ') || 'none',
  });

  return {
    adapter,
    net,
    imps,
    hosts,
    lines,
    tty,
    typist,
    get era() {
      return era;
    },
    setEra,
    get mode() {
      return mode;
    },
    startMail,
    stopMail,
    exec,
    get loggedIn() {
      return exec.state === 'logged in';
    },
    get crashed() {
      return crashed;
    },
    mailbox,
    replay,
    logIn,
    talk,
    roundTrips,
    events,
    changed,
    cut,
    mend,
    toggle: (i) => (lines[i]?.link.up ? cut(i) : mend(i)),
    stats,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      typist.dispose();
      tty.dispose();
      net.dispose();
      changed.clear();
      talk.clear();
    },
  };
}

function asciiBytes(text: string): number[] {
  return Array.from(text).map((c) => c.charCodeAt(0) & 0x7f);
}

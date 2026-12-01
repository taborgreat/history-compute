/**
 * I5 · Sun workstations (1982–1986), headless.
 *
 *   the lab        two Sun-3/50s and a Sun-3/160S file server on one Ethernet (lab.ts)
 *   each Sun       SunOS (the Unix system), its 1152 × 900 screen and the window system,
 *                  its keyboard and optical mouse on their serial lines (systems/sun)
 *   your files     on the server, mounted by NFS: ~/.profile, ~/.suntools, your notes,
 *                  and /usr/spool/mail (systems/unix/nfs)
 *   the people     you at sun1, your friend at sun2, each an auto-operator when the
 *                  bench works the machine (operator.ts); your own hands otherwise
 *
 * The message: you write it in the mail tool, which hands it to the mail
 * host (the server) by SMTP over TCP; the server puts it in your friend's
 * mailbox on its disk; your friend's mail tool, looking every 30 seconds,
 * reads the mailbox over NFS and draws the letter on their screen.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step as ThreadStep } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { ipText, type IpAddr } from '../../systems/net/tcpip';
import type { SunWorkstation } from '../../systems/sun';
import { describeCall, describeReply, NFS_PROGRAM, NFSPROC, nfsRes, traceRpc, XdrReader, xidText, type RpcEvent, type RpcHost } from '../../systems/unix/nfs';
import { MailWindow, parseDraft } from '../../systems/windows';
import { buildLab, ETC_HOSTS, FS, LAB_CLOCK, LAB_DATE, SUN1, SUN2, USERS, type Lab } from './lab';
import { Operator, type Doing } from './operator';

export type DeskId = 'sun1' | 'sun2';

export interface Desk {
  id: DeskId;
  sun: SunWorkstation;
  /** Whose desk it is. */
  owner: 'you' | 'friend';
  /** The person sitting at it now (null: nobody), and what they are doing. */
  person: { who: 'you' | 'friend'; op: Operator } | null;
}

/** One NFS call, as the Paper lens shows it. */
export interface NfsRow {
  t: Time;
  xid: string;
  client: string;
  server: string;
  call: string;
  reply: string;
  bytes: number;
  took: Time;
}

export interface I5Model extends StationModel {
  readonly lab: Lab;
  readonly desks: Record<DeskId, Desk>;
  readonly changed: Emitter<void>;
  /** The desk your hands (the bench's keyboard and pointer) are at. */
  active: DeskId;
  setActive(id: DeskId): void;
  /** Where a person sits (the mission moves you). */
  deskOf(who: 'you' | 'friend'): Desk;
  /** The NFS calls so far (newest last), and counts. */
  readonly nfs: NfsRow[];
  /** Let the people carry the rest of the message (the writer writes it, the reader reads it). */
  sendAll(maxChars?: number): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
  /** A person logs in at a desk (the bench's button: the person types the name). */
  logIn(desk: DeskId, who: 'you' | 'friend'): void;
  /** The mission: your friend writes to you from sun2 and goes home; your Sun is left at its login. */
  arrangeMission(): void;
  /** A letter with the message has been read on this desk's screen, by this person. */
  readAt(desk: DeskId, who: 'you' | 'friend'): boolean;
  stats(): I5Stats;
}

export interface I5Stats {
  nfsCalls: number;
  nfsBytes: number;
  byProc: Record<string, number>;
  /** NFS calls each desk has made. */
  callsFrom: Record<DeskId, number>;
  smtpLetters: number;
  /** The letters read on each desk (who, and when). */
  reads: { desk: DeskId; who: string; t: Time }[];
}

/** The message as a Sun keyboard types it: ASCII (a character with no ASCII code loses its accent or is left out). */
export function asAscii(text: string): string {
  return decodeAscii(encodeAscii(text, { version: 1967 }), { version: 1967 });
}

export function buildAdapter(carry: (o?: { maxChars?: number }) => void): StationAdapter {
  const does: Record<ThreadStep, Doer> = {
    write: 'none', // written before it came here
    encode: 'machine', // the Sun keyboard's key numbers up its line, the kernel's table to ASCII, into the mail tool's letter
    send: 'machine', // the mail tool hands it to the mail host by SMTP, over TCP/IP
    carry: 'machine', // the Ethernet
    route: 'none', // one cable: every machine hears every frame; no path to choose
    hold: 'machine', // the recipient's mailbox file, on the server's disk
    deliver: 'machine', // the recipient's mail tool reads the mailbox over NFS
    decode: 'machine', // the mail tool draws each letter from its font, by rasterop, on the recipient's screen
    understand: 'person', // your friend reads it
    reply: 'none',
  };
  return {
    does,
    code: 'ASCII, in a letter (RFC 822) sent by SMTP and read back over NFS (Sun RPC, XDR, on UDP)',
    encode: (text) => encodeAscii(text, { version: 1967 }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry,
  };
}

/** Reading speed: about four words a second (the bench's), and a moment to look. */
const readTime = (text: string): Time => sec(1.5 + text.split(/\s+/).filter(Boolean).length / 4);

export function createI5(ctx: ModelContext): I5Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = LAB_DATE;
  sim.clockStart = LAB_CLOCK;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(dt, () => {
      timers.delete(h);
      fn();
    }, label);
    timers.add(h);
  };

  const lab = buildLab(sim);
  const desks: Record<DeskId, Desk> = {
    sun1: { id: 'sun1', sun: lab.sun1, owner: 'you', person: { who: 'you', op: new Operator(sim, lab.sun1, 'you') } },
    sun2: { id: 'sun2', sun: lab.sun2, owner: 'friend', person: { who: 'friend', op: new Operator(sim, lab.sun2, 'your friend') } },
  };
  let active: DeskId = 'sun1';
  const where: Record<'you' | 'friend', DeskId> = { you: 'sun1', friend: 'sun2' };
  const deskOf = (who: 'you' | 'friend') => desks[where[who]];

  // ---- the morning: each person logs in at their own desk ------------------------------------------------------------------------
  let missionMode = false;
  desks.sun1.person!.op.run([{ label: 'sitting down', act: () => sim.now + ms(600) }, ...desks.sun1.person!.op.logIn('you')]);
  desks.sun2.person!.op.run([{ label: 'sitting down', act: () => sim.now + ms(1100) }, ...desks.sun2.person!.op.logIn('friend')]);

  // ---- the message ----------------------------------------------------------------------------------------------------------------------
  const personOf = (id: string | undefined, fallback: 'you' | 'friend'): 'you' | 'friend' => (id === 'you' || id === 'friend' ? id : fallback);
  const sender = () => personOf(courier.message?.from, 'you');
  const recipient = () => personOf(courier.message?.to, 'friend');
  /** The message still to go, as the keyboard types it, and how many of the message's characters each typed character stands for. */
  const remaining = () => asAscii(courier.remaining());
  /** Letters carrying the message, by their text: how many of its characters, and what of it they carry. */
  const carried = new Map<string, { chars: string; count: number; deliveredAt: Time; receivedAt: Time | null; readOn: DeskId | null }>();
  let typedRecorded = 0;
  const reads: I5Stats['reads'] = [];

  /** How much of what is still to send this draft's text holds, from its start. */
  const matched = (body: string): { count: number; chars: string } => {
    const want = [...remaining()];
    const rest = [...courier.remaining()];
    let i = 0;
    let j = 0;
    let chars = '';
    const typed = body.replace(/\n$/, '');
    while (i < want.length && j < typed.length) {
      if (want[i] === typed[j]) {
        chars += rest[i] ?? want[i];
        i++;
        j++;
      } else if (want[i] === '' || !/[\x20-\x7e\n]/.test(want[i])) i++;
      else break;
    }
    return { count: i, chars };
  };

  // encode: what is typed into a letter on the sender's desk
  const hooked = new WeakSet<MailWindow>();
  for (const d of Object.values(desks)) {
    const watch = () => {
      for (const t of d.sun.ws.tools.values()) {
        if (!(t.content instanceof MailWindow) || hooked.has(t.content)) continue;
        const mw = t.content;
        hooked.add(mw);
        offs.push(
          mw.typed.on((draft) => {
            if (deskOf(sender()) !== d) return;
            const { body } = parseDraft(draft);
            const m = matched(body);
            if (m.count > typedRecorded) {
              typedRecorded = m.count;
              courier.record('encode', 'machine', `${d.id}’s keyboard: each key’s number up its serial line, turned into ASCII by the kernel’s table, into the mail tool’s letter`, m.chars);
            }
            changed.emit();
          }),
          mw.shown.on(({ text }) => letterShown(d, text)),
        );
      }
    };
    offs.push(d.sun.ws.windowsChanged.on(watch));
  }

  // send, carry, hold: the mail host has the letter
  const mail = lab.fs.mail!;
  offs.push(
    mail.delivered.on((dl) => {
      const from = sender();
      const to = recipient();
      if (dl.user !== to || !dl.received.from.startsWith(from)) return;
      const body = dl.received.body;
      const m = matched(body);
      if (m.count <= 0) return;
      carried.set(body.replace(/\n+$/, ''), { chars: m.chars, count: m.count, deliveredAt: sim.now, receivedAt: null, readOn: null });
      courier.advance(m.count);
      typedRecorded = 0;
      const fromDesk = deskOf(from);
      courier.record('send', 'machine', `${fromDesk.id}’s mail tool, by SMTP: a TCP connection to the mail host ${FS.name} (${FS.addr}), port 25`, `MAIL FROM:<${dl.received.from}> RCPT TO:<${dl.received.rcpt}> DATA (${dl.received.data.length} bytes)`);
      courier.record('carry', 'machine', 'the lab’s Ethernet: 10 Mbit/s coax, every frame heard by every machine', `${lab.segment.totals.frames} frames on the cable so far`);
      courier.record('hold', 'machine', `${FS.name}: ${dl.box}, a file on its Eagle disk`, `${dl.letter.length} bytes: "From ${dl.received.from} …"`);
      changed.emit();
    }),
  );

  // deliver, decode, understand: the recipient's mail tool shows it; the person reads it
  function letterShown(d: Desk, text: string): void {
    const who = d.person?.who;
    for (const [body, c] of carried) {
      if (c.receivedAt !== null || !text.includes(body)) continue;
      const to = recipient();
      if (who !== to) continue;
      c.receivedAt = sim.now;
      c.readOn = d.id;
      courier.receive(c.chars);
      courier.record('deliver', 'machine', `${d.id}’s mail tool reads /usr/spool/mail/${to} from ${FS.name} over NFS (READ calls on UDP)`, `the mailbox, ${text.length} bytes of it shown`);
      courier.record('decode', 'machine', `${d.id}’s mail tool: each letter drawn from the screen font by rasterop into the frame buffer`, c.chars);
      const reader = d.person;
      if (reader) reader.op.doing = 'reading';
      later(readTime(c.chars), () => {
        if (reader) reader.op.doing = 'idle';
        reads.push({ desk: d.id, who: to, t: sim.now });
        courier.record('understand', 'person', to === 'friend' ? 'your friend, at their Sun' : `you, at ${d.id}`, c.chars);
        changed.emit();
      }, `${to} reads the letter`);
      changed.emit();
    }
  }

  // ---- the Wire lens ----------------------------------------------------------------------------------------------------------------
  // 20 ms across: a READ call and its reply (the server’s disk between them) side by side, labels clear
  wire.span = ms(20);
  const lanes = [SUN1.name, FS.name, SUN2.name];
  const laneOf = (a: IpAddr): string | null => (a === lab.sun1.node.addresses[0] ? SUN1.name : a === lab.sun2.node.addresses[0] ? SUN2.name : a === lab.fs.node.addresses[0] ? FS.name : null);
  const rpcSeq = wire.sequence({ id: 'rpc', label: 'NFS: Sun RPC calls and replies on UDP (decoded from their XDR)', lanes });
  const hosts: RpcHost[] = [lab.sun1.rpc, lab.sun2.rpc, lab.fs.rpc];
  offs.push(traceRpc(hosts, rpcSeq, { lane: laneOf }));
  const smtpSeq = wire.sequence({ id: 'smtp', label: 'Mail: SMTP over TCP, port 25', lanes });
  const ether = wire.track({ id: 'ether', label: 'The Ethernet: a frame on the cable', kind: 'digital', high: 'busy', low: 'quiet', color: '#ffb347' });
  ether.push(false);
  let onCable = 0;
  offs.push(
    lab.segment.burstStarted.on((b) => {
      onCable++;
      ether.push(true, b.t0);
    }),
    lab.segment.burstEnded.on((b) => {
      onCable = Math.max(0, onCable - 1);
      if (!onCable) ether.push(false, b.t1);
    }),
  );
  const keyLine = wire.track({ id: 'keys', label: 'sun1’s keyboard line (1200 baud): key numbers down and up', kind: 'digital', high: 'mark', low: 'space', color: '#c3a6ff' });
  offs.push(keyLine.bind(lab.sun1.kbd.link.line));
  const fileBytes = wire.bytes({ id: 'nfs-data', label: 'NFS READ replies: the file’s bytes as they arrive' });
  // SMTP: each line, from the machine that wrote it to the one that read it (one conversation at a time in this lab)
  const smtpOut: { t: number; host: string; line: string }[] = [];
  for (const d of Object.values(desks))
    offs.push(
      d.sun.inet.events.on((e) => {
        if (e.prog !== 'mailtool' || (e.call !== 'write' && e.call !== 'read') || !e.data) return;
        const lines = e.data.split('\r\n').filter((l) => l.length);
        if (e.call === 'write') for (const l of lines) smtpOut.push({ t: e.t, host: d.id, line: l });
        else for (const l of lines) smtpSeq.send({ t0: Math.max(0, e.t - ms(1)), t1: e.t, from: FS.name, to: d.id, label: l.slice(0, 64), color: '#7ee081' });
      }),
    );
  offs.push(
    mail.lines.on(({ dir, line, t }) => {
      if (dir !== 'in') return;
      const w = smtpOut.shift();
      if (w) smtpSeq.send({ t0: w.t, t1: t, from: w.host, to: FS.name, label: line.slice(0, 64), color: '#ffb347' });
    }),
  );

  // ---- the Paper lens: every NFS call --------------------------------------------------------------------------------------------
  paper.define('Every NFS call: a Sun RPC call and its reply, on UDP', [
    { key: 'xid', label: 'xid', predict: false },
    { key: 'client', label: 'From', predict: false },
    { key: 'call', label: 'Call', hint: 'the procedure and its arguments: LOOKUP a name in a directory’s handle, READ bytes from a file’s handle…' },
    { key: 'reply', label: 'Reply', hint: 'NFS_OK and what came back (a handle, attributes, bytes), or an error (NFSERR_NOENT…)' },
    { key: 'bytes', label: 'Bytes', hint: 'the RPC messages, call and reply (each in a UDP datagram; big ones cut into IP fragments)' },
    { key: 'took', label: 'ms', predict: false },
  ]);
  const nfs: NfsRow[] = [];
  const pending = new Map<string, RpcEvent>();
  const byProc: Record<string, number> = {};
  const callsFrom: Record<DeskId, number> = { sun1: 0, sun2: 0 };
  let nfsBytes = 0;
  for (const d of Object.values(desks))
    offs.push(
      d.sun.rpc.events.on((e) => {
        if (e.prog !== NFS_PROGRAM) return;
        if (e.what === 'send call') pending.set(`${e.xid}`, e);
        if (e.what !== 'receive reply' || !e.reply || !e.call) return;
        const c = pending.get(`${e.xid}`);
        pending.delete(`${e.xid}`);
        const call = describeCall(e.call).replace(/^NFS /, '');
        const reply = describeReply(e.reply, e.call);
        const name = call.split(' ')[0];
        byProc[name] = (byProc[name] ?? 0) + 1;
        callsFrom[d.id]++;
        const bytes = (c?.bytes ?? 0) + e.bytes;
        nfsBytes += bytes;
        const row: NfsRow = { t: e.t, xid: xidText(e.xid), client: d.id, server: laneOf(e.from.addr) ?? ipText(e.from.addr), call, reply, bytes, took: c ? e.t - c.t : 0 };
        nfs.push(row);
        if (nfs.length > 2000) nfs.splice(0, nfs.length - 1500);
        paper.row({ xid: row.xid, client: `${d.id} → ${row.server}`, call, reply, bytes, took: (row.took / 1000).toFixed(1) });
        if (e.call.proc === NFSPROC.READ && d.id === 'sun1') {
          try {
            const r = nfsRes.readres(new XdrReader(e.reply.results));
            if (r.status === 0 && r.data) fileBytes.push(String.fromCharCode(...r.data.slice(0, 512)), 'rx', e.t);
          } catch {
            /* not ours to read */
          }
        }
        changed.emit();
      }),
    );

  // ---- auto-carry: the writer writes, the reader reads ---------------------------------------------------------------------------------
  let auto = false;
  const sendAll = (maxChars?: number) => {
    if (courier.allSent) return;
    auto = true;
    const from = sender();
    const to = recipient();
    const d = deskOf(from);
    const op = d.person?.op ?? new Operator(sim, d.sun, from);
    if (!d.person) d.person = { who: from, op };
    const steps = [];
    if (d.sun.sessionUser !== from) steps.push(...op.logIn(from));
    // the letter: what is still to send, as many characters as asked, the ones a key types
    const text = () => {
      const all = [...remaining()];
      const n = Math.min(all.length, maxChars ?? Infinity);
      return all.slice(0, n).filter((ch) => d.sun.kbd.strokeFor(ch)).join('');
    };
    steps.push(...op.writeLetter(to, text));
    steps.push({
      label: 'done',
      act: () => {
        auto = false;
        changed.emit();
      },
    });
    op.run(steps);
    // the reader keeps their mail tool open; it looks every 30 seconds
    const r = deskOf(to);
    if (r.person && r.sun.sessionUser !== to && !missionMode) r.person.op.run(r.person.op.logIn(to));
    changed.emit();
  };

  const adapter = buildAdapter((o) => sendAll(o?.maxChars));

  // ---- the mission -------------------------------------------------------------------------------------------------------------
  const arrangeMission = () => {
    missionMode = true;
    // you are away from your desk: sun1 stays at its login
    desks.sun1.person!.op.stop();
    desks.sun1.person = null;
    where.you = 'sun2';
    active = 'sun2';
    // your friend, at sun2: logs in, writes you the message, and goes home
    const f = desks.sun2.person!.op;
    const text = () => remaining();
    f.run([
      ...f.writeLetter('you', text),
      { label: 'going home: leaving the window system', act: () => sim.now + ms(800) },
      ...f.leave(),
      {
        label: 'gone home',
        act: () => {
          desks.sun2.person = null;
          changed.emit();
        },
        doing: 'walking',
      },
    ]);
    changed.emit();
  };

  const logIn = (id: DeskId, who: 'you' | 'friend') => {
    const d = desks[id];
    if (!d.person || d.person.who !== who) {
      d.person?.op.stop();
      d.person = { who, op: new Operator(sim, d.sun, who === 'you' ? 'you' : 'your friend') };
    }
    where[who] = id;
    d.person.op.run(d.person.op.logIn(who));
    changed.emit();
  };

  // ---- state ----------------------------------------------------------------------------------------------------------------------
  const stats = (): I5Stats => ({ nfsCalls: nfs.length, nfsBytes, byProc: { ...byProc }, callsFrom: { ...callsFrom }, smtpLetters: carried.size, reads: [...reads] });

  const doingOf = (d: Desk): Doing | 'nobody' => (d.person ? d.person.op.doing : 'nobody');
  const state = (): Record<string, unknown> => {
    const s: Record<string, unknown> = {};
    for (const d of Object.values(desks)) {
      s[`${d.id}`] = `${d.sun.sessionUser ? `${d.sun.sessionUser} in the window system` : d.sun.ws.console.text().includes('login:') ? 'at its login' : 'starting'}; ${d.sun.ws.desk.windows.length} windows`;
      s[`${d.id}: who`] = d.person ? `${d.person.who} (${doingOf(d)})` : 'nobody';
    }
    s['NFS calls'] = nfs.length;
    s['NFS bytes'] = nfsBytes;
    s['letters carried'] = carried.size;
    s['letter on the server'] = [...carried.values()].length > 0;
    s['/etc/hosts lines'] = ETC_HOSTS.split('\n').filter((l) => /^\d/.test(l)).length;
    return s;
  };

  for (const d of Object.values(desks)) offs.push(d.sun.changed.on(() => changed.emit()));

  return {
    lab,
    desks,
    changed,
    get active() {
      return active;
    },
    set active(v: DeskId) {
      active = v;
    },
    setActive(id) {
      active = id;
      changed.emit();
    },
    deskOf,
    nfs,
    sendAll,
    stopAuto() {
      auto = false;
      for (const d of Object.values(desks)) d.person?.op.stop();
      changed.emit();
    },
    get autoRunning() {
      return auto;
    },
    logIn,
    arrangeMission,
    readAt(desk, who) {
      return reads.some((r) => r.desk === desk && r.who === who);
    },
    stats,
    adapter,
    state,
    dispose() {
      for (const off of offs) off();
      for (const h of timers) sim.cancel(h);
      timers.clear();
      for (const d of Object.values(desks)) d.person?.op.stop();
      lab.sun1.dispose();
      lab.sun2.dispose();
      lab.fs.dispose();
      changed.clear();
    },
  };
}

export { USERS };

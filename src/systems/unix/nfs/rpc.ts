/**
 * Sun RPC, version 2 (Sun Microsystems 1984–85; RFC 1057, June 1988,
 * describes the same protocol): a remote procedure call as one UDP datagram
 * and its reply as another, each laid out in XDR (xdr.ts).
 *
 *   CALL   xid · 0 (CALL) · rpcvers 2 · prog · vers · proc · cred · verf · the arguments
 *   REPLY  xid · 1 (REPLY) · 0 MSG_ACCEPTED · verf · accept_stat · the results
 *                         or 1 MSG_DENIED · reject_stat · (the versions it takes, or why the credentials failed)
 *
 * A credential is an "opaque_auth": a flavor and up to 400 bytes of body.
 * AUTH_UNIX's body is the caller's machine and identity: a stamp, the
 * machine's name, the user id, the group id and up to sixteen more groups.
 * The server believes it; that is all the protection NFS had.
 *
 * `RpcHost` is one machine's RPC on its UDP (systems/net/udp.ts): servers
 * by program and version on their ports (and the machine's own port
 * table, which its portmapper answers from), and a client that sends calls
 * and matches replies by xid. The client waits `timeo`; with no reply it
 * doubles the wait and sends the same call again; after `retrans`
 * retransmissions a soft call gives up and a hard one says so and keeps
 * trying (SunOS 3.2 mount(8): "each NFS request made in the kernel waits
 * timeo=n tenths of a second for a response. If no response arrives, the
 * time-out is multiplied by 2 and the request is retransmitted").
 */
import { Emitter } from '../../../core/emitter';
import type { EventHandle, Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';
import { ipText, type IpAddr } from '../../net/tcpip';
import type { Udp, UdpMessage } from '../../net/udp';
import { XdrError, XdrReader, XdrWriter } from './xdr';

export const RPC_VERSION = 2;
export const MSG_CALL = 0;
export const MSG_REPLY = 1;
export const MSG_ACCEPTED = 0;
export const MSG_DENIED = 1;

export const AUTH_NULL = 0;
export const AUTH_UNIX = 1;
export const AUTH_SHORT = 2;

/** accept_stat (RFC 1057 §8). */
export const ACCEPT = { SUCCESS: 0, PROG_UNAVAIL: 1, PROG_MISMATCH: 2, PROC_UNAVAIL: 3, GARBAGE_ARGS: 4 } as const;
export const ACCEPT_NAMES = ['SUCCESS', 'PROG_UNAVAIL', 'PROG_MISMATCH', 'PROC_UNAVAIL', 'GARBAGE_ARGS'];
/** reject_stat and auth_stat. */
export const REJECT = { RPC_MISMATCH: 0, AUTH_ERROR: 1 } as const;
export const AUTH_STAT = { AUTH_BADCRED: 1, AUTH_REJECTEDCRED: 2, AUTH_BADVERF: 3, AUTH_REJECTEDVERF: 4, AUTH_TOOWEAK: 5 } as const;

/** The most a credential's body may hold. */
export const MAX_AUTH_BYTES = 400;

export interface OpaqueAuth {
  flavor: number;
  body: Uint8Array;
}

/** AUTH_UNIX's credential: who is calling, and from which machine. */
export interface AuthUnix {
  /** An arbitrary number the caller's machine makes up (often the time). */
  stamp: number;
  machinename: string;
  uid: number;
  gid: number;
  gids: number[];
}

export const AUTH_NONE: OpaqueAuth = { flavor: AUTH_NULL, body: new Uint8Array(0) };

export function authUnix(a: AuthUnix): OpaqueAuth {
  const w = new XdrWriter().uint(a.stamp).string(a.machinename.slice(0, 255)).uint(a.uid).uint(a.gid).uint(Math.min(16, a.gids.length));
  for (const g of a.gids.slice(0, 16)) w.uint(g);
  return { flavor: AUTH_UNIX, body: w.bytes() };
}

export function readAuthUnix(body: Uint8Array): AuthUnix {
  const r = new XdrReader(body);
  const stamp = r.uint();
  const machinename = r.string(255);
  const uid = r.uint();
  const gid = r.uint();
  const n = Math.min(16, r.uint());
  const gids: number[] = [];
  for (let i = 0; i < n; i++) gids.push(r.uint());
  return { stamp, machinename, uid, gid, gids };
}

export interface RpcCall {
  xid: number;
  prog: number;
  vers: number;
  proc: number;
  cred: OpaqueAuth;
  verf: OpaqueAuth;
  /** The arguments, XDR, as they followed the header. */
  args: Uint8Array;
}

export interface RpcReply {
  xid: number;
  accepted: boolean;
  /** MSG_ACCEPTED: accept_stat; the results follow on SUCCESS. */
  acceptStat: number;
  results: Uint8Array;
  /** PROG_MISMATCH or RPC_MISMATCH: the versions the server takes. */
  low?: number;
  high?: number;
  /** MSG_DENIED: why. */
  rejectStat?: number;
  authStat?: number;
}

function writeAuth(w: XdrWriter, a: OpaqueAuth): void {
  w.uint(a.flavor).opaque(a.body);
}

function readAuth(r: XdrReader): OpaqueAuth {
  return { flavor: r.uint(), body: r.opaque(MAX_AUTH_BYTES) };
}

export function encodeCall(c: RpcCall): Uint8Array {
  const w = new XdrWriter().uint(c.xid).uint(MSG_CALL).uint(RPC_VERSION).uint(c.prog).uint(c.vers).uint(c.proc);
  writeAuth(w, c.cred);
  writeAuth(w, c.verf);
  return w.raw(c.args).bytes();
}

export function encodeReply(r: RpcReply): Uint8Array {
  const w = new XdrWriter().uint(r.xid).uint(MSG_REPLY);
  if (r.accepted) {
    w.uint(MSG_ACCEPTED);
    writeAuth(w, AUTH_NONE);
    w.uint(r.acceptStat);
    if (r.acceptStat === ACCEPT.SUCCESS) w.raw(r.results);
    else if (r.acceptStat === ACCEPT.PROG_MISMATCH) w.uint(r.low ?? 0).uint(r.high ?? 0);
  } else {
    w.uint(MSG_DENIED).uint(r.rejectStat ?? REJECT.AUTH_ERROR);
    if (r.rejectStat === REJECT.RPC_MISMATCH) w.uint(r.low ?? RPC_VERSION).uint(r.high ?? RPC_VERSION);
    else w.uint(r.authStat ?? AUTH_STAT.AUTH_BADCRED);
  }
  return w.bytes();
}

export type RpcMessage = { kind: 'call'; call: RpcCall } | { kind: 'reply'; reply: RpcReply };

/** Read a datagram as an RPC message (throws XdrError on a broken one). */
export function decodeRpc(b: Uint8Array): RpcMessage {
  const r = new XdrReader(b);
  const xid = r.uint();
  const mtype = r.uint();
  if (mtype === MSG_CALL) {
    const rpcvers = r.uint();
    if (rpcvers !== RPC_VERSION) throw new XdrError(`RPC version ${rpcvers}`);
    const prog = r.uint();
    const vers = r.uint();
    const proc = r.uint();
    const cred = readAuth(r);
    const verf = readAuth(r);
    return { kind: 'call', call: { xid, prog, vers, proc, cred, verf, args: r.rest() } };
  }
  if (mtype !== MSG_REPLY) throw new XdrError(`not an RPC message (type ${mtype})`);
  const stat = r.uint();
  if (stat === MSG_ACCEPTED) {
    readAuth(r);
    const acceptStat = r.uint();
    const reply: RpcReply = { xid, accepted: true, acceptStat, results: new Uint8Array(0) };
    if (acceptStat === ACCEPT.SUCCESS) reply.results = r.rest();
    else if (acceptStat === ACCEPT.PROG_MISMATCH) {
      reply.low = r.uint();
      reply.high = r.uint();
    }
    return { kind: 'reply', reply };
  }
  const rejectStat = r.uint();
  const reply: RpcReply = { xid, accepted: false, acceptStat: -1, results: new Uint8Array(0), rejectStat };
  if (rejectStat === REJECT.RPC_MISMATCH) {
    reply.low = r.uint();
    reply.high = r.uint();
  } else reply.authStat = r.uint();
  return { kind: 'reply', reply };
}

// ---- what the lenses say about each program ------------------------------------------------------------------------------------

/** A program's name and procedures, and how to say its arguments and results in a few words. */
export interface RpcProgramInfo {
  prog: number;
  vers: number;
  /** 'NFS', 'MOUNT', 'PMAP' */
  name: string;
  procs: readonly string[];
  args?(proc: number, r: XdrReader): string;
  results?(proc: number, r: XdrReader, args: Uint8Array | null): string;
  /** Results that are an error, for colouring ('NFSERR_NOENT'), or null. */
  failure?(proc: number, r: XdrReader): string | null;
}

export const RPC_PROGRAMS = new Map<number, RpcProgramInfo>();

export function defineRpcProgram(info: RpcProgramInfo): void {
  RPC_PROGRAMS.set(info.prog, info);
}

/** 'NFS LOOKUP', 'MOUNT MNT', 'prog 100099 proc 3'. */
export function procName(prog: number, proc: number): string {
  const p = RPC_PROGRAMS.get(prog);
  return p ? `${p.name} ${p.procs[proc] ?? `proc ${proc}`}` : `prog ${prog} proc ${proc}`;
}

/** A call in a line: 'NFS LOOKUP fh 1.2 "mbox"'. */
export function describeCall(c: Pick<RpcCall, 'prog' | 'proc' | 'args'>): string {
  const p = RPC_PROGRAMS.get(c.prog);
  let more = '';
  try {
    if (p?.args) more = p.args(c.proc, new XdrReader(c.args));
  } catch {
    more = '(garbled)';
  }
  return `${procName(c.prog, c.proc)}${more ? ' ' + more : ''}`;
}

/** A reply in a line, knowing its call: 'NFS_OK fh 1.27 812 bytes'. */
export function describeReply(rep: RpcReply, call: Pick<RpcCall, 'prog' | 'proc' | 'args'> | null): string {
  if (!rep.accepted) return rep.rejectStat === REJECT.RPC_MISMATCH ? 'MSG_DENIED RPC_MISMATCH' : `MSG_DENIED AUTH_ERROR ${rep.authStat}`;
  if (rep.acceptStat !== ACCEPT.SUCCESS) return ACCEPT_NAMES[rep.acceptStat] ?? `accept_stat ${rep.acceptStat}`;
  const p = call ? RPC_PROGRAMS.get(call.prog) : null;
  if (!p?.results || !call) return 'SUCCESS';
  try {
    return p.results(call.proc, new XdrReader(rep.results), call.args);
  } catch {
    return 'SUCCESS (garbled)';
  }
}

/** Whether a reply reports a failure, in a word (for colour), or null. */
export function replyFailure(rep: RpcReply, call: Pick<RpcCall, 'prog' | 'proc'> | null): string | null {
  if (!rep.accepted) return 'MSG_DENIED';
  if (rep.acceptStat !== ACCEPT.SUCCESS) return ACCEPT_NAMES[rep.acceptStat] ?? 'error';
  const p = call ? RPC_PROGRAMS.get(call.prog) : null;
  if (!p?.failure || !call) return null;
  try {
    return p.failure(call.proc, new XdrReader(rep.results));
  } catch {
    return null;
  }
}

// ---- one machine's RPC ------------------------------------------------------------------------------------------------------------

/** A call that came in, for a server to answer. */
export interface RpcRequest {
  call: RpcCall;
  from: { addr: IpAddr; port: number };
  to: { addr: IpAddr; port: number };
  t: Time;
  /** AUTH_UNIX's credential, if that is the flavor. */
  unix: AuthUnix | null;
  /** Send the results (SUCCESS). */
  reply(results: Uint8Array): void;
  /** Answer with an error: PROG_UNAVAIL, PROC_UNAVAIL, GARBAGE_ARGS, or MSG_DENIED for bad credentials. */
  fail(acceptStat: number): void;
  deny(authStat: number): void;
}

export type RpcServerFn = (req: RpcRequest) => void;

/** What happened, for the Wire and Paper lenses: every call and reply sent or received here, and the client's timeouts. */
export interface RpcEvent {
  t: Time;
  /** The machine this happened on. */
  host: string;
  what: 'send call' | 'receive call' | 'send reply' | 'receive reply' | 'retransmit' | 'not responding' | 'give up' | 'no server' | 'garbage';
  xid: number;
  from: { addr: IpAddr; port: number };
  to: { addr: IpAddr; port: number };
  prog: number;
  vers: number;
  proc: number;
  /** The call (on every event of a call this machine knows). */
  call: RpcCall | null;
  reply: RpcReply | null;
  /** Bytes of the RPC message (the UDP data). */
  bytes: number;
  /** Transmissions so far of this call (1 the first). */
  attempt: number;
  /** In a line, for a lens. */
  label: string;
}

export interface RpcCallOptions {
  to: IpAddr;
  port: number;
  prog: number;
  vers: number;
  proc: number;
  args: Uint8Array;
  cred?: OpaqueAuth;
  /** First wait, µs (NFS: timeo=7, 0.7 s). */
  timeo?: Time;
  /** Retransmissions before a soft call gives up or a hard one says it is still trying (NFS: 3). */
  retrans?: number;
  /** Keep trying for ever (a hard mount). */
  hard?: boolean;
  /** The longest the doubling wait grows to, µs (the bench's: 30 s). */
  maxWait?: Time;
}

export type RpcOutcome = { ok: true; reply: RpcReply; t: Time; attempts: number } | { ok: false; why: 'timed out' | 'no route'; t: Time; attempts: number };

interface Pending {
  xid: number;
  o: RpcCallOptions;
  call: RpcCall;
  bytes: Uint8Array;
  attempts: number;
  wait: Time;
  timer: EventHandle | null;
  done: (r: RpcOutcome) => void;
  /** Said "not responding" (a hard call). */
  complained: boolean;
}

/** The machine's port table: what its portmapper answers (prog, vers, protocol 17 UDP) → port. */
export interface PortEntry {
  prog: number;
  vers: number;
  prot: number;
  port: number;
}

const IPPROTO_UDP = 17;

/**
 * One machine's RPC on its UDP: services bound to ports, its port table,
 * and a client sending from one port (the bench's: every call from this
 * machine, the kernel's and the programs', comes from it).
 */
export class RpcHost {
  readonly events = new Emitter<RpcEvent>();
  /** Things to say on the console ("NFS server fs not responding"). */
  readonly console = new Emitter<string>();
  readonly ports: PortEntry[] = [];
  readonly clientPort: number;
  private readonly services = new Map<number, Map<string, RpcServerFn>>();
  private readonly bound = new Map<number, () => void>();
  private readonly pending = new Map<number, Pending>();
  private nextXid: number;
  private readonly sim: Sim;
  /** Calls answered here, so a reply's label can say what it answers. */
  private readonly answering = new Map<string, RpcCall>();

  constructor(
    readonly udp: Udp,
    readonly host: string,
    opts: { clientPort?: number } = {},
  ) {
    this.sim = udp.node.net.sim;
    // a privileged port, below 1024, as the kernel's RPC took (the bench's choice of number)
    this.clientPort = opts.clientPort ?? 1023;
    // the first transaction id from the machine's name and the clock (the library took the time of day)
    this.nextXid = ((((hashName(host) & 0x7fff) << 16) | (Math.floor(this.sim.now / 1000) & 0xffff)) >>> 0) || 1;
    this.listen(this.clientPort);
  }

  private get now(): Time {
    return this.sim.now;
  }

  get addr(): IpAddr {
    return this.udp.node.addresses[0] ?? 0;
  }

  // ---- servers ----------------------------------------------------------------------------------------------------------------
  /** Answer calls to (prog, vers) on `port` (and put it in the port table). Returns a function that stops. */
  serve(prog: number, vers: number, port: number, fn: RpcServerFn): () => void {
    let m = this.services.get(port);
    if (!m) {
      m = new Map();
      this.services.set(port, m);
    }
    m.set(`${prog}/${vers}`, fn);
    this.listen(port);
    this.ports.push({ prog, vers, prot: IPPROTO_UDP, port });
    return () => {
      m!.delete(`${prog}/${vers}`);
      const i = this.ports.findIndex((p) => p.prog === prog && p.vers === vers && p.port === port);
      if (i >= 0) this.ports.splice(i, 1);
    };
  }

  /** The port a program listens on here (the portmapper's GETPORT), or 0. */
  portOf(prog: number, vers: number, prot = IPPROTO_UDP): number {
    return this.ports.find((p) => p.prog === prog && p.vers === vers && p.prot === prot)?.port ?? 0;
  }

  /** A free port for a service (from 1024 up, as the library's bind did). */
  freePort(): number {
    for (let p = 1024; p < 5000; p++) if (!this.bound.has(p)) return p;
    return this.udp.ephemeral();
  }

  private listen(port: number): void {
    if (this.bound.has(port)) return;
    this.bound.set(port, this.udp.bind(port, (m) => this.input(m)));
  }

  private input(m: UdpMessage): void {
    let msg: RpcMessage;
    try {
      msg = decodeRpc(m.data);
    } catch {
      this.note('garbage', 0, m.from, m.to, 0, 0, 0, null, null, m.data.length, 1, 'a datagram that is not RPC');
      return;
    }
    if (msg.kind === 'reply') return this.gotReply(msg.reply, m);
    this.gotCall(msg.call, m);
  }

  private gotCall(c: RpcCall, m: UdpMessage): void {
    this.note('receive call', c.xid, m.from, m.to, c.prog, c.vers, c.proc, c, null, m.data.length, 1);
    const fn = this.services.get(m.to.port)?.get(`${c.prog}/${c.vers}`);
    let answered = false;
    const send = (rep: RpcReply) => {
      if (answered) return;
      answered = true;
      const bytes = encodeReply(rep);
      this.udp.send(m.to.port, m.from.addr, m.from.port, bytes);
      this.note('send reply', c.xid, m.to, m.from, c.prog, c.vers, c.proc, c, rep, bytes.length, 1);
    };
    const req: RpcRequest = {
      call: c,
      from: m.from,
      to: m.to,
      t: this.now,
      unix: null,
      reply: (results) => send({ xid: c.xid, accepted: true, acceptStat: ACCEPT.SUCCESS, results }),
      fail: (acceptStat) => send({ xid: c.xid, accepted: true, acceptStat, results: new Uint8Array(0), low: c.vers, high: c.vers }),
      deny: (authStat) => send({ xid: c.xid, accepted: false, acceptStat: -1, results: new Uint8Array(0), rejectStat: REJECT.AUTH_ERROR, authStat }),
    };
    if (c.cred.flavor === AUTH_UNIX) {
      try {
        req.unix = readAuthUnix(c.cred.body);
      } catch {
        req.deny(AUTH_STAT.AUTH_BADCRED);
        return;
      }
    }
    if (!fn) {
      const any = [...(this.services.get(m.to.port)?.keys() ?? [])].some((k) => k.startsWith(`${c.prog}/`));
      req.fail(any ? ACCEPT.PROG_MISMATCH : ACCEPT.PROG_UNAVAIL);
      return;
    }
    fn(req);
  }

  private gotReply(rep: RpcReply, m: UdpMessage): void {
    const p = this.pending.get(rep.xid);
    if (!p || m.from.addr !== p.o.to) {
      // a reply to a call already answered (a retransmission's second answer): thrown away
      this.note('receive reply', rep.xid, m.from, m.to, p?.call.prog ?? 0, p?.call.vers ?? 0, p?.call.proc ?? 0, p?.call ?? null, rep, m.data.length, p?.attempts ?? 1, 'a reply nobody is waiting for: dropped');
      return;
    }
    this.pending.delete(rep.xid);
    this.sim.cancel(p.timer);
    this.note('receive reply', rep.xid, m.from, m.to, p.call.prog, p.call.vers, p.call.proc, p.call, rep, m.data.length, p.attempts);
    p.done({ ok: true, reply: rep, t: this.now, attempts: p.attempts });
  }

  // ---- the client -------------------------------------------------------------------------------------------------------------
  /** Call a procedure on another machine; `done` with its reply, or with why not. Returns the xid. */
  call(o: RpcCallOptions, done: (r: RpcOutcome) => void): number {
    const xid = this.nextXid;
    this.nextXid = (this.nextXid + 1) >>> 0 || 1;
    const call: RpcCall = { xid, prog: o.prog, vers: o.vers, proc: o.proc, cred: o.cred ?? AUTH_NONE, verf: AUTH_NONE, args: o.args };
    const p: Pending = { xid, o, call, bytes: encodeCall(call), attempts: 0, wait: o.timeo ?? 700_000, timer: null, done, complained: false };
    this.pending.set(xid, p);
    this.transmit(p);
    return xid;
  }

  /** Stop waiting for a call (its process was killed): any reply that comes is thrown away. */
  cancel(xid: number): void {
    const p = this.pending.get(xid);
    if (!p) return;
    this.sim.cancel(p.timer);
    this.pending.delete(xid);
  }

  private transmit(p: Pending): void {
    p.attempts++;
    const ok = this.udp.send(this.clientPort, p.o.to, p.o.port, p.bytes);
    const from = { addr: this.addr, port: this.clientPort };
    const to = { addr: p.o.to, port: p.o.port };
    this.note(p.attempts === 1 ? 'send call' : 'retransmit', p.xid, from, to, p.call.prog, p.call.vers, p.call.proc, p.call, null, p.bytes.length, p.attempts);
    if (!ok) {
      this.pending.delete(p.xid);
      this.note('give up', p.xid, from, to, p.call.prog, p.call.vers, p.call.proc, p.call, null, 0, p.attempts, `no route to ${ipText(p.o.to)}`);
      p.done({ ok: false, why: 'no route', t: this.now, attempts: p.attempts });
      return;
    }
    p.timer = this.sim.after(p.wait, () => this.timedOut(p), `RPC: waiting for the reply to xid ${p.xid.toString(16)}`);
  }

  private timedOut(p: Pending): void {
    p.timer = null;
    if (!this.pending.has(p.xid)) return;
    const retrans = p.o.retrans ?? 3;
    const from = { addr: this.addr, port: this.clientPort };
    const to = { addr: p.o.to, port: p.o.port };
    if (p.attempts > retrans) {
      if (!p.o.hard) {
        this.pending.delete(p.xid);
        this.note('give up', p.xid, from, to, p.call.prog, p.call.vers, p.call.proc, p.call, null, 0, p.attempts, `no reply after ${p.attempts} tries: the call fails`);
        p.done({ ok: false, why: 'timed out', t: this.now, attempts: p.attempts });
        return;
      }
      if (!p.complained) {
        p.complained = true;
        const msg = `${procName(p.call.prog, p.call.proc)}: no reply from ${ipText(p.o.to)} after ${p.attempts} tries; still trying`;
        this.note('not responding', p.xid, from, to, p.call.prog, p.call.vers, p.call.proc, p.call, null, 0, p.attempts, msg);
        this.console.emit(msg);
      }
    }
    p.wait = Math.min(p.o.maxWait ?? 30e6, p.wait * 2);
    this.transmit(p);
  }

  /** Calls waiting for replies. */
  get waiting(): number {
    return this.pending.size;
  }

  private note(what: RpcEvent['what'], xid: number, from: RpcEvent['from'], to: RpcEvent['to'], prog: number, vers: number, proc: number, call: RpcCall | null, reply: RpcReply | null, bytes: number, attempt: number, label?: string): void {
    if (call && what === 'receive call') this.answering.set(`${xid}`, call);
    const c = call ?? this.answering.get(`${xid}`) ?? null;
    if (what === 'send reply') this.answering.delete(`${xid}`);
    let text = label;
    if (text === undefined) {
      if (reply) text = `${procName(prog, proc)} ⇠ ${describeReply(reply, c)}`;
      else if (c) text = describeCall(c);
      else text = procName(prog, proc);
    }
    this.events.emit({ t: this.now, host: this.host, what, xid, from, to, prog, vers, proc, call: c, reply, bytes, attempt, label: text });
  }

  dispose(): void {
    for (const p of this.pending.values()) this.sim.cancel(p.timer);
    this.pending.clear();
    for (const off of this.bound.values()) off();
    this.bound.clear();
    this.events.clear();
    this.console.clear();
  }
}

function hashName(s: string): number {
  let h = 0x2a3b;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

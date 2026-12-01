/**
 * NFS, headless: XDR and RPC byte for byte, then a server and a workstation
 * on one Ethernet: the server's daemons, mount -a at boot (portmapper,
 * mountd, the kernel's mount), and files read, written, made and removed
 * on the workstation landing on the server's disk, every step an RPC call
 * and reply over UDP.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { ms, sec } from '../../../core/time';
import { ETHERNET_1980, Network } from '../../net';
import { IpNode } from '../../net/tcpip';
import { close, creat, open, readFile, write } from '../libc';
import { BSD42, UnixInet } from '../net';
import type { Exec, Program } from '../program';
import { UnixSystem } from '../system';
import {
  AUTH_UNIX,
  authUnix,
  decodeRpc,
  describeCall,
  encodeCall,
  encodeReply,
  fhText,
  makeFh,
  mountAll,
  nfsArgs,
  nfsMounts,
  nfsPackage,
  NFSPROC,
  NFS_PROGRAM,
  readAuthUnix,
  rpcOf,
  startNfsServer,
  traceRpc,
  XdrReader,
  XdrWriter,
  type RpcEvent,
} from './index';
import { WireRecorder } from '../../../core/wire';

describe('XDR and RPC, byte for byte', () => {
  it('pads to four bytes, big-endian', () => {
    const b = new XdrWriter().uint(0x01020304).string('mbox').opaque(new Uint8Array([9, 8, 7])).bool(true).bytes();
    expect(Array.from(b)).toEqual([1, 2, 3, 4, 0, 0, 0, 4, 109, 98, 111, 120, 0, 0, 0, 3, 9, 8, 7, 0, 0, 0, 0, 1]);
    const r = new XdrReader(b);
    expect(r.uint()).toBe(0x01020304);
    expect(r.string()).toBe('mbox');
    expect(Array.from(r.opaque())).toEqual([9, 8, 7]);
    expect(r.bool()).toBe(true);
  });

  it('a CALL header: xid, 0, rpcvers 2, prog, vers, proc, AUTH_UNIX, AUTH_NULL, then the arguments', () => {
    const cred = authUnix({ stamp: 0x20, machinename: 'sun1', uid: 101, gid: 10, gids: [10] });
    const args = nfsArgs.dirop(makeFh(1, 2, 0), 'mbox');
    const b = encodeCall({ xid: 0x2a, prog: NFS_PROGRAM, vers: 2, proc: NFSPROC.LOOKUP, cred, verf: { flavor: 0, body: new Uint8Array(0) }, args });
    const r = new XdrReader(b);
    expect([r.uint(), r.uint(), r.uint(), r.uint(), r.uint(), r.uint()]).toEqual([0x2a, 0, 2, 100003, 2, 4]);
    expect(r.uint()).toBe(AUTH_UNIX);
    const body = r.opaque();
    expect(readAuthUnix(body)).toEqual({ stamp: 0x20, machinename: 'sun1', uid: 101, gid: 10, gids: [10] });
    const m = decodeRpc(b);
    expect(m.kind).toBe('call');
    if (m.kind === 'call') expect(describeCall(m.call)).toBe('NFS LOOKUP fh 1.2 "mbox"');
    // 4 × 6 header words, the credential (8 + 20 + 16 of body), the null verifier (8), the arguments (32 + 8)
    expect(b.length).toBe(24 + 8 + body.length + 8 + 32 + 8);
  });

  it('a REPLY: xid, 1, MSG_ACCEPTED, a null verifier, SUCCESS, the results', () => {
    const b = encodeReply({ xid: 7, accepted: true, acceptStat: 0, results: new XdrWriter().uint(0).bytes() });
    expect(Array.from(b)).toEqual([0, 0, 0, 7, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

function lab() {
  const sim = new Sim({ seed: 4 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 10;
  const net = new Network(sim);
  const cable = net.segment(ETHERNET_1980, { lengthM: 60 });
  const hosts = '192.0.2.10 fs\n192.0.2.21 sun1\n';
  const users = [{ name: 'you', uid: 101, gid: 10, home: '/home/you', files: { notes: 'Lunch Thursday.\n' } }];
  const machine = (name: string, addr: string, at: number, o: { server: boolean }) => {
    const unix = new UnixSystem(sim, { hostname: name, edition: BSD42, users, lines: 1 });
    const node = new IpNode(net, name, name);
    node.addEthernet(cable.attach(node, at, { mac: `08-00-20-00-00-${at.toString(16).padStart(2, '0')}` }), { addr });
    const inet = new UnixInet(unix, { node, hosts });
    unix.install(nfsPackage(o.server ? { server: true, exports: '/home\n/usr/spool/mail\n' } : { fstab: 'fs:/home /home nfs rw,hard 0 0\nfs:/usr/spool/mail /usr/spool/mail nfs rw,hard 0 0\n' }));
    return { unix, node, inet };
  };
  const fs = machine('fs', '192.0.2.10', 5, { server: true });
  const ws = machine('sun1', '192.0.2.21', 40, { server: false });
  // the workstation's own /home/you (made by its passwd setup) is hidden by the mount
  ws.unix.fs.writeFile('/home/you/LOCAL', 'only on the workstation\n');
  startNfsServer(fs.unix);
  const mounter = mountAll(ws.unix);
  return { sim, net, fs, ws, mounter };
}

/** Run a little program on a machine as a user; its result when it has finished. */
function run<T>(m: { unix: UnixSystem; sim?: Sim }, sim: Sim, uid: number, body: () => Generator<unknown, T, unknown>): T {
  let out: { v: T } | null = null;
  const name = `t${Math.floor(sim.now)}`;
  m.unix.kernel.defineProgram({
    name,
    text: 100,
    main: function* (_x: Exec): Program {
      out = { v: (yield* body() as unknown as Generator<never, T, unknown>) as T };
      return 0;
    } as (x: Exec) => Program,
  });
  m.unix.install({ programs: [], placements: [{ path: `/tmp/${name}`, program: name }] });
  m.unix.kernel.spawn(`/tmp/${name}`, [name], { uid, gid: uid ? 10 : 0 });
  sim.runUntilTrue(() => out !== null, { within: sec(30) });
  if (!out) throw new Error('the program never finished');
  return (out as { v: T }).v;
}

describe('NFS between a server and a workstation', () => {
  it('mount -a at boot: the portmapper, mountd, then the kernel has both mounts', () => {
    const { sim, ws, fs, mounter } = lab();
    const seen: string[] = [];
    rpcOf(ws.unix).rpc.events.on((e) => e.what === 'send call' && seen.push(e.label));
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    expect(nfsMounts(ws.unix).map((m) => `${m.id} on ${m.on}`)).toEqual(['fs:/home on /home', 'fs:/usr/spool/mail on /usr/spool/mail']);
    expect(seen.some((s) => s.startsWith('PMAP GETPORT mountd v1 udp'))).toBe(true);
    expect(seen.some((s) => s.startsWith('MOUNT MNT "/home"'))).toBe(true);
    expect(ws.unix.fs.readFile('/etc/mtab')).toContain('fs:/home /home nfs');
    expect(fs.unix.fs.readFile('/etc/rmtab')).toContain('sun1:/home');
  });

  it('a file on the server opens on the workstation: LOOKUP, then READ, in UDP datagrams', () => {
    const { sim, ws, fs, mounter } = lab();
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    const events: RpcEvent[] = [];
    rpcOf(ws.unix).rpc.events.on((e) => events.push(e));
    const got = run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/notes');
    });
    expect(got).toBe('Lunch Thursday.\n');
    const calls = events.filter((e) => e.what === 'send call').map((e) => e.label);
    expect(calls.some((l) => /^NFS LOOKUP fh 1\.\d+ "you"$/.test(l))).toBe(true);
    expect(calls.some((l) => /^NFS LOOKUP fh 1\.\d+ "notes"$/.test(l))).toBe(true);
    expect(calls.some((l) => /^NFS READ fh 1\.\d+ at 0, 8192 bytes$/.test(l))).toBe(true);
    const replies = events.filter((e) => e.what === 'receive reply').map((e) => e.label);
    expect(replies.some((l) => l === 'NFS READ ⇠ NFS_OK 16 bytes')).toBe(true);
    // the workstation's own file under the mount point is hidden
    const local = run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/LOCAL');
    });
    expect(local).toBe(-2);
    // the server served it from its disk, as you (uid 101)
    const srv = rpcOf(fs.unix).server!;
    expect(srv.served.some((s) => s.proc === 'READ' && s.who === '101@sun1')).toBe(true);
  });

  it('written on the workstation, the data is on the server’s disk; a new file is owned by its maker', () => {
    const { sim, ws, fs, mounter } = lab();
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    const r = run(ws, sim, 101, function* () {
      const fd = yield* creat('/home/you/letter', 0o644);
      if (fd < 0) return fd;
      const n = yield* write(fd, 'Dear friend,\nSee you Thursday.\n');
      yield* close(fd);
      return n;
    });
    expect(r).toBe(31);
    const ip = fs.unix.fs.find('/home/you/letter')!;
    expect(ip.data).toBe('Dear friend,\nSee you Thursday.\n');
    expect(ip.uid).toBe(101);
    // read back through the cache, then after the server changes it behind the client's back
    fs.unix.fs.writeFile('/home/you/letter', 'Changed on the server.\n', { uid: 101 });
    sim.runFor(sec(4)); // past the 3 s attribute cache
    const back = run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/letter');
    });
    expect(back).toBe('Changed on the server.\n');
  });

  it('the super-user on the workstation is nobody on the server (uid 0 → −2)', () => {
    const { sim, ws, fs, mounter } = lab();
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    fs.unix.fs.writeFile('/home/you/private', 'mine\n', { uid: 101, mode: 0o600 });
    const asRoot = run(ws, sim, 0, function* () {
      return yield* open('/home/you/private', 0);
    });
    // the kernel on the workstation lets root open anything; the server refuses nobody
    const read = run(ws, sim, 0, function* () {
      return yield* readFile('/home/you/private');
    });
    expect(typeof asRoot === 'number' && asRoot >= 0 ? read : read).toBe(-13);
    const asYou = run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/private');
    });
    expect(asYou).toBe('mine\n');
  });

  it('an 8 KB read crosses the Ethernet as six IP fragments, put back together at the workstation', () => {
    const { sim, ws, fs, mounter } = lab();
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    const big = 'x'.repeat(8000) + '\n';
    fs.unix.fs.writeFile('/home/you/big', big, { uid: 101 });
    let frags = 0;
    let whole = 0;
    ws.node.events.on((e) => {
      if (e.what === 'reassemble') whole++;
    });
    fs.node.events.on((e) => {
      if (e.what === 'fragment') frags += Number(/cut into (\d+)/.exec(e.note ?? '')?.[1] ?? 0);
    });
    const got = run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/big');
    });
    expect(got).toBe(big);
    expect(frags).toBe(6);
    expect(whole).toBe(1);
  });

  it('the Wire lens: each call and reply an arrow between the two machines, decoded', () => {
    const { sim, ws, fs, mounter } = lab();
    const wire = new WireRecorder(sim);
    const seq = wire.sequence({ id: 'nfs', label: 'NFS', lanes: ['sun1', 'fs'] });
    traceRpc([rpcOf(ws.unix).rpc, rpcOf(fs.unix).rpc], seq, { lane: (a) => (a === ws.node.addresses[0] ? 'sun1' : a === fs.node.addresses[0] ? 'fs' : null) });
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    run(ws, sim, 101, function* () {
      return yield* readFile('/home/you/notes');
    });
    const labels = seq.msgs.map((m) => `${m.from}→${m.to} ${m.label}`);
    expect(labels.some((l) => /^sun1→fs CALL [0-9a-f]{8} NFS READ fh 1\.\d+ at 0, 8192 bytes$/.test(l))).toBe(true);
    expect(labels.some((l) => /^fs→sun1 REPLY [0-9a-f]{8} READ ⇠ NFS_OK 16 bytes$/.test(l))).toBe(true);
    expect(labels.some((l) => /MOUNT MNT "\/home"/.test(l))).toBe(true);
    for (const m of seq.msgs) expect(m.t1).toBeGreaterThan(m.t0);
    // a small datagram crosses 60 m of 10 Mbit/s Ethernet in well under a millisecond
    const call = seq.msgs.find((m) => m.label.includes('NFS READ'))!;
    expect(call.t1 - call.t0).toBeLessThan(ms(2));
    expect(fhText(makeFh(1, 27, 0))).toBe('fh 1.27');
  });

  it('a hard mount keeps trying while the server is down, and goes on when it is back', () => {
    const { sim, ws, fs, mounter } = lab();
    sim.runUntilTrue(() => !mounter.alive, { within: sec(10) });
    const said: string[] = [];
    rpcOf(ws.unix).rpc.console.on((s) => said.push(s));
    // the server's cable unplugged: its port stops hearing anything
    const srv = rpcOf(fs.unix).server!;
    const queue = srv.queue;
    const realPush = queue.push.bind(queue);
    let down = true;
    queue.push = (...items) => (down ? queue.length : realPush(...items));
    let out: string | number | null = null;
    ws.unix.kernel.defineProgram({ name: 'slow', text: 100, main: function* (): Program {
      out = yield* readFile('/home/you/notes');
      return 0;
    } });
    ws.unix.install({ programs: [], placements: [{ path: '/tmp/slow', program: 'slow' }] });
    ws.unix.kernel.spawn('/tmp/slow', ['slow'], { uid: 101, gid: 10 });
    // timeo=7: waits of 0.7, 1.4, 2.8 and 5.6 s; the third retransmission goes unanswered at 10.5 s
    sim.runFor(sec(10));
    expect(said).toEqual([]);
    sim.runFor(sec(1));
    expect(out).toBe(null);
    expect(said.some((s) => s.includes('still trying'))).toBe(true);
    down = false;
    sim.runUntilTrue(() => out !== null, { within: sec(60) });
    expect(out).toBe('Lunch Thursday.\n');
  });
});

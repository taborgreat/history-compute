/**
 * NFS's programs, as a Unix package (SunOS 3.2's paths):
 *
 *   /etc/portmap           the portmapper: which port each RPC program is on (UDP 111)
 *   /usr/etc/rpc.mountd    answers MOUNT requests: reads /etc/exports, checks the
 *                          asking machine by its name in /etc/hosts, hands back the
 *                          directory's file handle, and keeps /etc/rmtab
 *   /etc/nfsd [n]          starts n server daemons (four by default), each one a
 *                          process that calls nfssvc() and never comes back
 *   /etc/mount             mount host:/path dir, or mount -a for every nfs line of
 *                          /etc/fstab: looks the host up in /etc/hosts, asks its
 *                          portmapper for mountd's port, asks mountd for the
 *                          handle, and gives it to the kernel (nfsmount)
 *   /bin/df                every file system and its free blocks (STATFS for the remote ones)
 *
 * mount's and mountd's messages are the bench's own words.
 */
import { compute, eprint, print, readFile, writeFile } from '../libc';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../program';
import type { UnixPackage, UnixSystem } from '../system';
import { gethostbyname, gethostbyaddr } from '../net/libnet';
import { ipText, type IpAddr } from '../../net/tcpip';
import { EBUSY, EINVAL, ENOTDIR, EPERM } from '../errno';
import { kcpu } from '../program';
import { isDir } from '../stat';
import { NfsFs, nfsOptions } from './client';
import {
  IPPROTO_UDP,
  MOUNT_PROGRAM,
  MOUNT_VERSION,
  MOUNTPROC,
  mountRes,
  mountWrite,
  PMAP_PORT,
  PMAP_PROGRAM,
  PMAP_VERSION,
  PMAPPROC,
  pmapMapping,
  type ExportEntry,
  type MountEntry,
} from './proto';
import { ACCEPT } from './rpc';
import { installNfsServer, parseExports, rpcOf } from './server';
import { XdrReader, XdrWriter } from './xdr';

const STARTUP = 400;

interface SvcReq {
  xid: number;
  proc: number;
  args: Uint8Array;
  cred: { uid: number; gid: number; machinename: string } | null;
  from: { addr: IpAddr; port: number };
}

function* reply(h: number, xid: number, results: Uint8Array | null, stat?: number): Gen<void> {
  yield { sys: 'svc_reply', h, xid, results, stat };
}

// ---- the portmapper -------------------------------------------------------------------------------------------------------------
export function* portmap(): Program {
  const h = (yield { sys: 'svc_register', prog: PMAP_PROGRAM, vers: PMAP_VERSION, port: PMAP_PORT }) as number;
  if (h < 0) {
    yield* eprint('portmap: cannot register\n');
    return 1;
  }
  for (;;) {
    const req = (yield { sys: 'svc_getreq', h }) as SvcReq | number;
    if (typeof req === 'number') return 1;
    yield* compute(500);
    const r = new XdrReader(req.args);
    switch (req.proc) {
      case PMAPPROC.NULL:
        yield* reply(h, req.xid, new Uint8Array(0));
        break;
      case PMAPPROC.GETPORT: {
        const prog = r.uint();
        const vers = r.uint();
        const prot = r.uint();
        const port = (yield { sys: 'pmap_lookup', prog, vers, prot }) as number;
        yield* reply(h, req.xid, new XdrWriter().uint(Math.max(0, port)).bytes());
        break;
      }
      case PMAPPROC.SET:
      case PMAPPROC.UNSET:
        // programs on this machine are entered in its table when they start (here, not by a call to the portmapper)
        yield* reply(h, req.xid, new XdrWriter().bool(false).bytes());
        break;
      case PMAPPROC.DUMP: {
        const table = (yield { sys: 'pmap_table' }) as { prog: number; vers: number; prot: number; port: number }[];
        const w = new XdrWriter();
        for (const e of table) w.bool(true).uint(e.prog).uint(e.vers).uint(e.prot).uint(e.port);
        yield* reply(h, req.xid, w.bool(false).bytes());
        break;
      }
      default:
        yield* reply(h, req.xid, null, ACCEPT.PROC_UNAVAIL);
    }
  }
}

// ---- mountd ------------------------------------------------------------------------------------------------------------------------

/** Which line of /etc/exports covers a path (a directory inside an exported one may be mounted too). */
export function exportFor(lines: { path: string; hosts: string[] }[], path: string): { path: string; hosts: string[] } | null {
  let best: { path: string; hosts: string[] } | null = null;
  for (const e of lines) {
    const inside = path === e.path || (e.path === '/' ? path.startsWith('/') : path.startsWith(e.path + '/'));
    if (inside && (!best || e.path.length > best.path.length)) best = e;
  }
  return best;
}

export function* mountd(): Program {
  const h = (yield { sys: 'svc_register', prog: MOUNT_PROGRAM, vers: MOUNT_VERSION, port: 0 }) as number;
  if (h < 0) {
    yield* eprint('mountd: cannot register\n');
    return 1;
  }
  const rmtab = (yield* readFile('/etc/rmtab')) as string | number;
  const mounts: MountEntry[] = typeof rmtab === 'string' ? rmtab.split('\n').filter(Boolean).map((l) => ({ hostname: l.split(':')[0], directory: l.slice(l.indexOf(':') + 1) })) : [];
  const saveRmtab = function* (): Gen<void> {
    yield* writeFile('/etc/rmtab', mounts.map((m) => `${m.hostname}:${m.directory}\n`).join(''));
  };
  for (;;) {
    const req = (yield { sys: 'svc_getreq', h }) as SvcReq | number;
    if (typeof req === 'number') return 1;
    yield* compute(800);
    const r = new XdrReader(req.args);
    const client = yield* gethostbyaddr(req.from.addr);
    const clientName = client?.name ?? ipText(req.from.addr);
    switch (req.proc) {
      case MOUNTPROC.NULL:
        yield* reply(h, req.xid, new Uint8Array(0));
        break;
      case MOUNTPROC.MNT: {
        const path = r.string(1024);
        const ex = yield* readFile('/etc/exports');
        const line = exportFor(parseExports(typeof ex === 'string' ? ex : ''), path);
        if (!line || (line.hosts.length && (!client || !line.hosts.some((n) => n === client.name || client.aliases.includes(n))))) {
          yield* reply(h, req.xid, mountWrite.fhstatus(13, null)); // EACCES: not exported to this machine
          break;
        }
        const fh = (yield { sys: 'getfh', path }) as Uint8Array | number;
        if (typeof fh === 'number') {
          yield* reply(h, req.xid, mountWrite.fhstatus(-fh, null));
          break;
        }
        if (!mounts.some((m) => m.hostname === clientName && m.directory === path)) {
          mounts.push({ hostname: clientName, directory: path });
          yield* saveRmtab();
        }
        yield* reply(h, req.xid, mountWrite.fhstatus(0, fh));
        break;
      }
      case MOUNTPROC.DUMP:
        yield* reply(h, req.xid, mountWrite.mountlist(mounts));
        break;
      case MOUNTPROC.UMNT: {
        const path = r.string(1024);
        const i = mounts.findIndex((m) => m.hostname === clientName && m.directory === path);
        if (i >= 0) {
          mounts.splice(i, 1);
          yield* saveRmtab();
        }
        yield* reply(h, req.xid, new Uint8Array(0));
        break;
      }
      case MOUNTPROC.UMNTALL: {
        for (let i = mounts.length - 1; i >= 0; i--) if (mounts[i].hostname === clientName) mounts.splice(i, 1);
        yield* saveRmtab();
        yield* reply(h, req.xid, new Uint8Array(0));
        break;
      }
      case MOUNTPROC.EXPORT: {
        const ex = yield* readFile('/etc/exports');
        const list: ExportEntry[] = parseExports(typeof ex === 'string' ? ex : '').map((e) => ({ filesys: e.path, groups: e.hosts }));
        yield* reply(h, req.xid, mountWrite.exportlist(list));
        break;
      }
      default:
        yield* reply(h, req.xid, null, ACCEPT.PROC_UNAVAIL);
    }
  }
}

// ---- nfsd ---------------------------------------------------------------------------------------------------------------------------
export function* nfsd(x: Exec): Program {
  const n = Math.max(1, Math.min(16, Number(x.argv[1]) || 4));
  for (let i = 0; i < n; i++) {
    yield sys.fork(function* (): Program {
      const r = (yield { sys: 'nfssvc' }) as number;
      yield* eprint(`nfsd: ${r === -EPERM ? 'must be the super-user' : 'nfssvc failed'}\n`);
      return 1;
    });
  }
  return 0;
}

// ---- mount ----------------------------------------------------------------------------------------------------------------------------

/** A line of /etc/fstab: "fs:/home /home nfs rw,hard 0 0". */
export interface FstabLine {
  fsname: string;
  dir: string;
  type: string;
  opts: string;
}

export function parseFstab(text: string): FstabLine[] {
  const out: FstabLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [fsname, dir, type, opts] = line.split(/\s+/);
    if (fsname && dir) out.push({ fsname, dir, type: type ?? (fsname.includes(':') ? 'nfs' : '4.2'), opts: opts ?? 'rw' });
  }
  return out;
}

interface RpcCallResult {
  accepted: boolean;
  stat: number;
  results: Uint8Array;
}

function* rpccall(to: IpAddr, port: number, prog: number, vers: number, proc: number, args: Uint8Array, auth: 'none' | 'unix' = 'unix'): Gen<RpcCallResult | number> {
  return (yield { sys: 'rpccall', to, port, prog, vers, proc, args, auth, timeo: 1_000_000, retrans: 3 }) as RpcCallResult | number;
}

/** Mount one remote directory: the steps mount(8) took. 0, or 1 with a message printed. */
export function* mountNfs(spec: string, dir: string, opts: string, verbose: boolean): Gen<number> {
  const colon = spec.indexOf(':');
  if (colon <= 0) {
    yield* eprint(`mount: ${spec}: not host:path\n`);
    return 1;
  }
  const host = spec.slice(0, colon);
  const path = spec.slice(colon + 1) || '/';
  // the server's address, from /etc/hosts
  const h = yield* gethostbyname(host);
  if (typeof h === 'string') {
    yield* eprint(`mount: ${host}: unknown host (not in /etc/hosts)\n`);
    return 1;
  }
  // which port its mountd is on: ask its portmapper (UDP 111)
  const pm = yield* rpccall(h.addr, PMAP_PORT, PMAP_PROGRAM, PMAP_VERSION, PMAPPROC.GETPORT, pmapMapping(MOUNT_PROGRAM, MOUNT_VERSION, IPPROTO_UDP, 0), 'none');
  if (typeof pm === 'number' || pm.stat !== ACCEPT.SUCCESS) {
    yield* eprint(`mount: ${host}: the portmapper does not answer\n`);
    return 1;
  }
  const port = new XdrReader(pm.results).uint();
  if (!port) {
    yield* eprint(`mount: ${host}: no mountd there\n`);
    return 1;
  }
  // the directory's handle, from mountd
  const mr = yield* rpccall(h.addr, port, MOUNT_PROGRAM, MOUNT_VERSION, MOUNTPROC.MNT, new XdrWriter().string(path).bytes());
  if (typeof mr === 'number' || mr.stat !== ACCEPT.SUCCESS) {
    yield* eprint(`mount: ${host}: mountd does not answer\n`);
    return 1;
  }
  const fs = mountRes.fhstatus(new XdrReader(mr.results));
  if (fs.status !== 0 || !fs.fh) {
    yield* eprint(`mount: ${spec}: ${fs.status === 13 ? 'not exported to this machine' : fs.status === 2 ? 'no such directory' : `error ${fs.status}`}\n`);
    return 1;
  }
  // the kernel takes the handle and makes the mount
  const e = (yield { sys: 'nfsmount', addr: h.addr, host, path, fh: fs.fh, on: dir, opts }) as number;
  if (e < 0) {
    yield* eprint(`mount: ${dir}: ${e === -EBUSY ? 'already mounted' : e === -ENOTDIR ? 'not a directory' : `error ${-e}`}\n`);
    return 1;
  }
  const mtab = yield* readFile('/etc/mtab');
  yield* writeFile('/etc/mtab', (typeof mtab === 'string' ? mtab : '') + `${spec} ${dir} nfs ${opts || 'rw,hard'} 0 0\n`);
  if (verbose) yield* print(`${spec} mounted on ${dir}\n`);
  return 0;
}

export function* mount(x: Exec): Program {
  yield* compute(STARTUP);
  const argv = x.argv.slice(1);
  let all = false;
  let verbose = false;
  let type = '';
  let opts = '';
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-t') type = argv[++i] ?? '';
    else if (a === '-o') opts = argv[++i] ?? '';
    else if (/^-[avt]+$/.test(a)) {
      if (a.includes('a')) all = true;
      if (a.includes('v')) verbose = true;
      if (a.includes('t')) type = argv[++i] ?? '';
    } else rest.push(a);
  }
  if (!all && !rest.length) {
    const mtab = yield* readFile('/etc/mtab');
    yield* print(typeof mtab === 'string' ? mtab.split('\n').filter(Boolean).map((l) => {
      const [fs, dir, , o] = l.split(/\s+/);
      return `${fs} on ${dir} type nfs (${o})\n`;
    }).join('') : '');
    return 0;
  }
  if ((yield sys.getuid()) !== 0) {
    yield* eprint('mount: must be the super-user\n');
    return 1;
  }
  if (all) {
    const tab = yield* readFile('/etc/fstab');
    let bad = 0;
    for (const l of parseFstab(typeof tab === 'string' ? tab : '')) {
      if (l.type !== 'nfs' || (type && type !== l.type) || l.opts.split(',').includes('noauto')) continue;
      bad += yield* mountNfs(l.fsname, l.dir, l.opts, verbose);
    }
    return bad ? 1 : 0;
  }
  if (rest.length === 1) {
    // mount dir or mount fsname: the rest from /etc/fstab
    const tab = yield* readFile('/etc/fstab');
    const l = parseFstab(typeof tab === 'string' ? tab : '').find((f) => f.dir === rest[0] || f.fsname === rest[0]);
    if (!l) {
      yield* eprint(`mount: ${rest[0]}: not in /etc/fstab\n`);
      return 1;
    }
    return yield* mountNfs(l.fsname, l.dir, opts || l.opts, verbose);
  }
  return yield* mountNfs(rest[0], rest[1], opts, verbose);
}

// ---- df --------------------------------------------------------------------------------------------------------------------------
export function* df(): Program {
  yield* compute(STARTUP);
  const rows = (yield { sys: 'nfs_statfs' }) as { fs: string; on: string; kbytes: number; used: number; avail: number }[] | number;
  if (typeof rows === 'number') return 1;
  let out = 'Filesystem            kbytes    used   avail capacity  Mounted on\n';
  for (const r of rows) {
    const cap = r.kbytes ? Math.round((r.used / r.kbytes) * 100) : 0;
    out += `${r.fs.padEnd(20)}${String(r.kbytes).padStart(8)}${String(r.used).padStart(8)}${String(r.avail).padStart(8)}${String(cap).padStart(7)}%  ${r.on}\n`;
  }
  yield* print(out);
  return 0;
}

// ---- the kernel's side of mounting ----------------------------------------------------------------------------------------------

/** The nfsmount and nfs_statfs calls (the kernel's side of mount and df). */
export function installNfsClient(unix: UnixSystem): void {
  const m = rpcOf(unix);
  const k = unix.kernel;
  if (k.syscalls.has('nfsmount')) return;
  k.defineSyscall('nfsmount', function* (k, p, c) {
    if (p.uid !== 0) return -EPERM;
    const fh = c.fh as Uint8Array | undefined;
    if (!fh || fh.length !== 32) return -EINVAL;
    const r = yield* k.namei(p, String(c.on ?? ''));
    if (typeof r === 'number') return r;
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    if (!isDir(st.mode)) return -ENOTDIR;
    if (k.mounts.has(r.vnode)) return -EBUSY;
    yield kcpu(3000);
    const fs = new NfsFs(k, m.rpc, Number(c.addr) >>> 0, String(c.host), String(c.path), fh, nfsOptions(String(c.opts ?? '')));
    fs.on = String(c.on);
    k.mounts.set(r.vnode, fs);
    k.mountedOn.set(fs, r.vnode);
    k.changed.emit();
    return 0;
  });
  k.defineSyscall('nfs_statfs', function* (k) {
    const rows: { fs: string; on: string; kbytes: number; used: number; avail: number }[] = [];
    const kb = (blocks: number, bsize: number) => Math.round((blocks * bsize) / 1024);
    const root = k.root as { id: string; usage?: { used: number; free: number } };
    if (root.usage) rows.push({ fs: `/dev/${root.id}`, on: '/', kbytes: kb(root.usage.used + root.usage.free, 512), used: kb(root.usage.used, 512), avail: kb(root.usage.free, 512) });
    for (const fs of k.mounts.values()) {
      if (!(fs instanceof NfsFs)) continue;
      const r = yield* fs.statfs();
      if (typeof r === 'number') continue;
      rows.push({ fs: fs.id, on: fs.on, kbytes: kb(r.blocks, r.bsize), used: kb(r.blocks - r.bfree, r.bsize), avail: kb(r.bavail, r.bsize) });
    }
    return rows;
  });
}

// ---- the package ----------------------------------------------------------------------------------------------------------------------

export const NFS_PROGRAMS: NativeProgram[] = [
  { name: 'portmap', main: portmap, text: 9000, data: 1500 },
  { name: 'rpc.mountd', main: mountd, text: 14000, data: 2000 },
  { name: 'nfsd', main: nfsd, text: 1200 },
  { name: 'mount', main: mount, text: 18000, data: 2500 },
  { name: 'df', main: df, text: 6000 },
];

/**
 * NFS for a Unix machine on the network (its UnixInet made first): the
 * client's calls and programs; with `server`, the server's calls, the
 * daemons, /etc/exports and /etc/rmtab.
 */
export function nfsPackage(o: { server?: boolean; exports?: string; fstab?: string } = {}): UnixPackage {
  return {
    programs: NFS_PROGRAMS,
    placements: [
      { path: '/etc/portmap', program: 'portmap', mode: 0o755 },
      { path: '/usr/etc/rpc.mountd', program: 'rpc.mountd', mode: 0o755 },
      { path: '/etc/nfsd', program: 'nfsd', mode: 0o755 },
      { path: '/etc/mount', program: 'mount', mode: 0o755 },
      { path: '/bin/df', program: 'df', mode: 0o755 },
    ],
    install(s: UnixSystem) {
      installNfsClient(s);
      if (o.server) {
        installNfsServer(s);
        s.fs.writeFile('/etc/exports', o.exports ?? '', { mode: 0o644 });
        s.fs.writeFile('/etc/rmtab', '', { mode: 0o644 });
      }
      if (o.fstab !== undefined) s.fs.writeFile('/etc/fstab', o.fstab, { mode: 0o644 });
      if (!s.fs.exists('/etc/mtab')) s.fs.writeFile('/etc/mtab', '', { mode: 0o644 });
    },
  };
}

/** For a lens: the mount's server and path ('fs:/home on /home'). */
export function describeMount(fs: NfsFs, on: string): string {
  return `${fs.id} on ${on}`;
}


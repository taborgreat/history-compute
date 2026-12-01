/**
 * Starting NFS as a machine's /etc/rc.local did (SunOS 3.2): on a server,
 * the portmapper, rpc.mountd and four nfsd; on every machine, the
 * portmapper and `mount -vat nfs` for the remote file systems in
 * /etc/fstab. Call these after the machine has booted and joined the
 * network (its UnixInet).
 *
 *   unix.install(nfsPackage({ server: true, exports: '/home\n/usr/spool/mail\n' }));
 *   startNfsServer(unix);                       // portmap, rpc.mountd, nfsd 4
 *
 *   ws.install(nfsPackage({ fstab: 'fs:/home /home nfs rw,hard 0 0\n' }));
 *   const m = mountAll(ws);                     // a process: watch m.alive, or nfsMounts(ws)
 */
import type { Proc } from '../proc';
import type { UnixSystem } from '../system';
import { NfsFs } from './client';

/** The server's daemons: /etc/portmap, /usr/etc/rpc.mountd, /etc/nfsd 4 (each run as the super-user, children of init). */
export function startNfsServer(unix: UnixSystem, o: { nfsd?: number } = {}): Proc[] {
  const k = unix.kernel;
  return [
    k.spawn('/etc/portmap', ['/etc/portmap'], { uid: 0, ppid: 1 }),
    k.spawn('/usr/etc/rpc.mountd', ['/usr/etc/rpc.mountd'], { uid: 0, ppid: 1 }),
    k.spawn('/etc/nfsd', ['/etc/nfsd', String(o.nfsd ?? 4)], { uid: 0, ppid: 1 }),
  ];
}

/** The client's portmapper (every Sun ran one) and `mount -vat nfs`: the process doing the mounting. */
export function mountAll(unix: UnixSystem, o: { portmap?: boolean } = {}): Proc {
  const k = unix.kernel;
  if (o.portmap !== false) k.spawn('/etc/portmap', ['/etc/portmap'], { uid: 0, ppid: 1 });
  return k.spawn('/etc/mount', ['/etc/mount', '-vat', 'nfs'], { uid: 0, ppid: 1 });
}

/** The NFS file systems mounted on a machine now, with where. */
export function nfsMounts(unix: UnixSystem): NfsFs[] {
  return [...unix.kernel.mounts.values()].filter((f): f is NfsFs => f instanceof NfsFs);
}

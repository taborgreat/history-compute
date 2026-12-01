/**
 * The lab's file server: a Sun-3/160S with an Eagle disk, running SunOS
 * with NFS. It exports its home directories and its mail spool to the
 * workstations, runs the portmapper, rpc.mountd and four nfsd, and is the
 * lab's mail host (it takes letters by SMTP and keeps every mailbox).
 *
 *   const fs = new SunFileServer(sim, { hostname: 'fs', net, segment, tapAt: 5, addr: '192.0.2.10',
 *     hosts: LAB_HOSTS, users, exports: '/home\n/usr/spool/mail\n' });
 *   fs.unix.fs.writeFile('/home/you/notes', '…', { uid: 101 });
 *   fs.nfs.served          // every request served: who asked, what, the answer
 */
import type { Sim } from '../../core/sim';
import type { EthernetSegment, Network } from '../net';
import { IpNode } from '../net/tcpip';
import type { Edition } from '../unix/editions';
import { UnixInet } from '../unix/net/inet';
import { nfsPackage, rpcOf, startNfsServer, type NfsServer } from '../unix/nfs';
import { UnixSystem, type UnixUser } from '../unix/system';
import { acceptMail, type MailHost } from './mailhost';
import { SUNOS_3_2_SERVER } from './machines';

export interface SunFileServerOptions {
  hostname: string;
  net: Network;
  segment: EthernetSegment;
  tapAt: number;
  addr: string;
  mac?: string;
  hosts: string;
  users: UnixUser[];
  /** /etc/exports (SunOS 3.x: a directory, then the machines that may mount it). */
  exports: string;
  edition?: Edition;
  /** nfsd processes (four). */
  nfsd?: number;
  /** Be the mail host (default true). */
  mailhost?: boolean;
}

export class SunFileServer {
  readonly unix: UnixSystem;
  readonly node: IpNode;
  readonly inet: UnixInet;
  readonly nfs: NfsServer;
  readonly mail: MailHost | null;

  constructor(
    readonly sim: Sim,
    readonly o: SunFileServerOptions,
  ) {
    this.unix = new UnixSystem(sim, { hostname: o.hostname, edition: o.edition ?? SUNOS_3_2_SERVER, users: o.users, lines: 0, consoleLogin: false });
    this.node = new IpNode(o.net, o.hostname, o.hostname);
    const last = Number(o.addr.split('.').pop()) & 0xff;
    this.node.addEthernet(o.segment.attach(this.node, o.tapAt, { mac: o.mac ?? `08-00-20-00-00-${last.toString(16).padStart(2, '0')}` }), { addr: o.addr, name: 'ie0' });
    this.inet = new UnixInet(this.unix, { node: this.node, hosts: o.hosts });
    this.unix.install(nfsPackage({ server: true, exports: o.exports }));
    // the spool: anyone may make a file there (mailboxes are their owners')
    this.unix.fs.mkdir('/usr/spool/mail', { mode: 0o777 });
    startNfsServer(this.unix, { nfsd: o.nfsd ?? 4 });
    this.nfs = rpcOf(this.unix).server!;
    this.mail = o.mailhost === false ? null : acceptMail(this.unix, this.inet);
  }

  get hostname(): string {
    return this.o.hostname;
  }

  get rpc() {
    return rpcOf(this.unix).rpc;
  }

  dispose(): void {
    this.mail?.dispose();
    this.nfs.dispose();
    this.inet.dispose();
    this.unix.dispose();
  }
}

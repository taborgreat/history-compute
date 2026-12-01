# `systems/unix/nfs`: NFS, Sun RPC and XDR

Built at I5 (Sun workstations, 1986), for Z. A server's directories mounted into
a workstation's tree: every lookup, read and write is a Sun RPC call in a UDP
datagram to port 2049, answered by an `nfsd` process on the server's Unix.
Headless, deterministic, on the sim clock. It sits on `systems/unix` (the
kernel's `FileSystem` mounts, processes, system calls) and `systems/unix/net`
(`UnixInet`: UDP sockets, `/etc/hosts`). Import from `systems/unix/nfs`; it is
not in `systems/unix`'s barrel.

The bytes are the real ones: XDR per RFC 1014, RPC version 2 per RFC 1057
(AUTH_UNIX credentials, the portmapper), NFS version 2 and MOUNT version 1 per
RFC 1094 and Sun's 1986 *Networking on the Sun Workstation*.

| File | What |
| --- | --- |
| `xdr.ts` | `XdrWriter`, `XdrReader` (uint, int, bool, enum, fixed and variable opaque, string; four-byte padding), `bytesOf`, `textOf`, `hexOf` |
| `rpc.ts` | Messages (`encodeCall`, `encodeReply`, `decodeRpc`, `authUnix`, `readAuthUnix`); a registry of programs for the lenses' words (`defineRpcProgram`, `procName`, `describeCall`, `describeReply`); `RpcHost`, a machine's RPC on its UDP: servers by program and port, and a client that retransmits |
| `proto.ts` | NFS v2, MOUNT v1 and the portmapper: program numbers, procedures, errors, `Fattr`/`Sattr`, file handles (`makeFh`, `parseFh`, `fhText`), each procedure's argument and result layout (`nfsArgs`, `nfsRes`, `nfsWrite`, `mountWrite`, `mountRes`) |
| `client.ts` | `NfsFs`: the client `FileSystem` (attribute cache 3 s for files and 30 s for directories, 8 KB blocks, hard mounts that wait and say so); `nfsOptions`, `NFS_DEFAULTS` |
| `server.ts` | `NfsServer` (requests queued for `nfssvc`, done against the server's own file system as the asker, root mapped to −2); `rpcOf(unix)`, the RPC system calls; `parseExports`; `installNfsServer` |
| `programs.ts` | `/etc/portmap`, `/usr/etc/rpc.mountd`, `/etc/nfsd`, `/etc/mount`, `/bin/df`; `nfsPackage()`, `parseFstab` |
| `setup.ts` | `startNfsServer(unix)`, `mountAll(unix)`, `nfsMounts(unix)`: what `/etc/rc.local` did |
| `wire.ts` | `traceRpc`: each call and reply as an arrow on a Wire-lens sequence track, decoded; `describeRpcDatagram` for an Ethernet's frame labels |

## A server and a client

```ts
import { UnixSystem } from '../unix';
import { UnixInet } from '../unix/net';
import { nfsPackage, startNfsServer, mountAll, nfsMounts, rpcOf } from '../unix/nfs';

// the server: its own UnixInet first (NFS is UDP on it)
const fsInet = new UnixInet(fsUnix, { node: fsNode, hosts: ETC_HOSTS });
fsUnix.install(nfsPackage({ server: true, exports: '/home\tsun1 sun2\n/usr/spool/mail\tsun1 sun2\n' }));
startNfsServer(fsUnix, { nfsd: 4 });                 // portmap, rpc.mountd, nfsd 4
rpcOf(fsUnix).server!.served;                        // every request done: who, what, the answer, how long

// a client
ws.install(nfsPackage({ fstab: 'fs:/home\t/home\tnfs\trw,hard\t0 0\n' }));
const mounter = mountAll(ws);                        // portmap and `mount -vat nfs`, as processes
sim.runUntilTrue(() => !mounter.alive, { within: sec(30) });
nfsMounts(ws)[0].on;                                 // '/home'
```

Users must have the same numbers on both machines (NFS goes by uid and gid in
the AUTH_UNIX credential). After the mount, `/home/you/notes` on the client
is a file on the server: `open`, `read`, `write`, `stat`, `ls`, `ed` all work
through `NfsFs`, each step an RPC.

## What a call does, and its time

- The client's process sends the call from the kernel (about 1,300
  instructions, and 900 for the reply: estimates), then sleeps at PRIBIO
  until the reply or the timeout. `timeo=7` (0.7 s), doubled each try up to 30
  s; after `retrans=3` a hard mount prints `NFS server fs not responding still
  trying` on the console and keeps trying; `intr` lets a signal break it.
- A datagram bigger than the Ethernet's 1500 bytes is cut into IP fragments
  (an 8 KB READ reply is 6), and all of them must arrive.
- On the server a request waits in a queue until one of the `nfsd` processes
  takes it (`nfssvc`), then is done as the asking user (root is −2, `nobody`)
  against the server's disk file system, with the disk's real time; a WRITE
  waits for its disk write before replying (the protocol's rule). The server
  keeps no state about clients: a file handle names the file system, the
  i-number and its generation.
- The client caches attributes (3 s, directories 30 s), file data until the
  file's modify time or size changes, and the names found in a directory
  until the directory changes. A second `cat notes` makes no READ while the
  file is unchanged (within 3 s, not even a GETATTR).

## For the lenses

```ts
const seq = wire.sequence({ id: 'rpc', label: 'NFS: Sun RPC calls and replies on UDP', lanes: ['sun1', 'fs', 'sun2'] });
traceRpc([sun1Rpc, fsRpc, sun2Rpc], seq, { lane: (addr) => laneByAddr.get(addr) ?? null, onArrow: (a) => … });
//   CALL 43be0013 NFS READ fh 1.103 at 0, 8192 bytes
//   REPLY 43be0013 READ ⇠ NFS_OK 51 bytes
rpcOf(unix).rpc.events.on((e: RpcEvent) => …)   // 'send call' | 'receive call' | 'send reply' | 'receive reply' | 'retransmit' | 'not responding' …
nfsFs.recent / nfsFs.counts / nfsFs.saved      // the client's calls, and the calls its caches saved
```

An `RpcEvent` carries the decoded `call` and `reply`, the byte count and the
attempt number; `describeCall` and `describeReply` turn them into a line.
Other RPC programs can register their names with `defineRpcProgram` and use
`RpcHost.serve` and `RpcHost.call` directly.

## Not built

biod (read-ahead and write-behind), the server's duplicate-request cache,
the lock manager, Yellow Pages, NFS over TCP, versions after 2, and diskless
booting (Sun's ND). The stations that use this name their own simplifications
in their Then panels (I5's lists these).

Tests: `nfs.test.ts` (XDR and RPC bytes against the RFCs' layouts, mounting at
boot, reads and writes over the Ethernet, root squashed, a READ in 6
fragments, the Wire arrows, a hard mount's retries when the server is gone).

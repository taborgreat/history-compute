# The Unix system

Born at **G5** (Unix, Bell Labs 1969–79); used by **G6** (SCCS), **H7**
(sockets), **H9** (the Web), **I5** (Sun, NFS) and **Z** (the 1986 lab). A
small Unix on the sim clock: a kernel with its process table, `fork`/`exec`/
`wait`/`exit`, file descriptors, pipes, a tree file system with devices as
files, terminal drivers, a scheduler and a swapper; the Thompson shell
(V1–V6) and the Bourne shell (V7); the commands; a C subset with `cc`. Many
machines can share one sim (no singletons). Headless: no three.js here.

Status: settled. The tests are the worked examples: `unix.test.ts` (logins,
who, ps, pipes in each edition's notation, mail, write, cc, ed, cron, the
scheduler sharing the processor, V1's swapping, a VT100) and `sccs.test.ts`
(the s-file byte for byte, rebuilding, the lock, help, branches).

```
src/systems/unix/
  system.ts     UnixSystem: a whole machine (disks, file tree, users, terminals, programs), booted
  kernel.ts     Kernel: process table, processor, clock, sleep/wakeup, signals, swapper, namei, extension points
  syscalls.ts   the standard system calls and devices (installSyscalls, installDevices)
  program.ts    Program / Sys (what programs yield), KGen / KWait (what kernel code yields)
  proc.ts       Proc (a process: also timeshare's Image and Queued)
  file.ts       FileOps, OpenFile, Pipe, inodeOps, nullOps: the open-file layer
  fs.ts         FileSystem / Vnode (the interface), DiskFs (the local file system)
  tty.ts        Tty: a terminal line's driver on any TerminalPort
  sched.ts      UnixScheduler (V6, V7, 4.3BSD) and UnixCore (whole-process swapping)
  disk.ts       Disk, BufferCache, the drives (RF11, RK03, RK05, RP03, RP06)
  machines.ts   PDP11_20, PDP11_45, PDP11_45_1975, PDP11_70, VAX_11_780
  editions.ts   v1 v3 v4 v6 v7 pwb 4.3bsd: what each printed, kept where, and ran
  libc.ts       helpers for programs (read, print, LineReader, passwd, crypt, dateLine…)
  clock.ts      Unix time from the sim calendar, ctime, US daylight time of the day, SCCS dates
  aout.ts       the a.out format exec reads
  bin/          init getty login cron, sh (Thompson, Bourne), ls cat echo wc date cp mv rm ln
                mkdir rmdir chmod pwd tty kill sleep who ps mail write mesg su ed test if goto exit
  c/            the C subset: parse, gen (listing and assembler), vm (the C machine), lib, cc
  sccs/         SCCS: the s-file and its weave (sfile.ts), admin get delta prt prs help (cmds.ts),
                PWB's help files (help.ts)
  inspect.ts    a picture of the kernel for an Inside board: processes, descriptors, pipes
  desk.ts       MessageDesk: the shared message typed on a Model 33 into a Unix machine
  view.ts       the 3D machine: cabinet, front panel, drives (three.js; not in index.ts)
```

Packages other stations built on this system live beside it, each with its
own header: `bsd/` (4.3BSD's ps and uptime), `lpr/` (the line printer and
its spooler), `mail/` (Berkeley Mail, sendmail, UUCP), `make/`, and `net/`
(sockets, pseudo-terminals, rlogin, the Web: import from `unix/net`).

## A small example

```ts
import { Sim } from '../../core/sim';
import { Model33, Typist } from '../terminal';
import { UnixSystem } from '../unix';

const sim = new Sim();
sim.calendar = { year: 1979, month: 1, day: 16 };       // the machine's clock follows the sim's calendar
sim.clockStart = 10;                                     // and time of day (Bell Labs' local time)
const unix = new UnixSystem(sim, {
  hostname: 'research',
  edition: 'v7',                                          // PDP-11/70, Bourne shell, /usr/spool/mail…
  users: [{ name: 'ken', uid: 6, password: 'bt' }, { name: 'dmr', uid: 7 }],
  lines: 2,                                               // /dev/tty00, /dev/tty01 (V7 names), a getty on each
});
const tty = new Model33(sim, { set: 'KSR', duplex: 'full' });
unix.attach(0, tty.port, { upperOnly: true });           // a Model 33 has capitals only: upper-case mode
const typist = new Typist(sim, tty);
typist.type('dmr\rwho\r');                               // RETURN alone: the driver sends the line feed
sim.runFor(60e6);
tty.paperText();   // 'LOGIN: DMR\n$ WHO\nDMR      TTY00   JAN 16 10:00\n$'
```

A person who waits for the prompt is timeshare's `Operator` with the Unix tty
as its target (a `LineDemand`):
`new Operator(sim, tty, typist, unix.tty(0), { newline: '\r' }).run([line('dmr'), line('who')])`.
Your own keyboard: `bindTerminalKeys(stage, sim, target, { extra: { '|': '\\!', Enter: '\r' } })`
(timeshare/keys.ts; Ctrl+D types end of file).

## Programs and system calls

A program is a generator that yields system calls and gets their results
(`program.ts`). Computing is `sys.compute(instructions)` (PDP-11-sized
instructions; the machine's speed turns them into time, and the scheduler
shares the processor). A failed call returns minus an error number
(`errno.ts`).

```ts
import { sys, type Exec, type Program } from '../unix';
import { compute, open, print, read, close } from '../unix';   // libc.ts helpers: yield* them

export function* hello({ argv }: Exec): Program {
  yield* compute(400);                                   // starting up
  const fd = yield* open('/etc/motd');                   // a descriptor, or -ENOENT…
  for (let s = yield* read(fd, 512); typeof s === 'string' && s; s = yield* read(fd, 512)) yield* print(s);
  yield* close(fd);
  return 0;                                               // the exit status
}
unix.kernel.defineProgram({ name: 'hello', main: hello, text: 1200 });   // text/data/bss: its a.out's sizes
unix.install({ programs: [], placements: [{ path: '/usr/bin/hello', program: 'hello' }] });
```

The calls (`sys.*`): `read write open creat close pipe dup dup2 fork exec wait
exit chdir stat fstat unlink link mkdir rmdir chmod chown seek getpid getppid
getuid getgid setuid setgid time sleep kill signal nice gtty stty ttyname
access umask sync kmem`. `fork(child)` takes the child's code as a function
(a generator can't be copied); the C machine's fork copies itself for real.
`exec` runs an a.out from the file system (`aout.ts`); a file that isn't one
runs as a shell command file.

A **package** brings programs and puts them in the tree (cc is one; Z's make
and lpr, H7's servers would be others):

```ts
const pkg: UnixPackage = {
  programs: [{ name: 'lpr', main: lpr, text: 3000 }],
  placements: [{ path: '/usr/bin/lpr', program: 'lpr' }],
  install(s) { s.fs.mkdir('/usr/spool/lpd', { mode: 0o777 }); },
};
new UnixSystem(sim, { …, packages: [pkg] });   // or unix.install(pkg)
```

## The API

```ts
new UnixSystem(sim, {
  hostname, edition: 'v1'|'v3'|'v4'|'v6'|'v7'|'pwb'|'4.3bsd' | Edition, machine?,
  users?: { name, uid, gid?, password?, home?, shell?, files? }[],   // root, daemon, bin are always there
  lines?: 4, disabled?: number[], consoleLogin?, motd?, crontab?, files?: { path: data }, packages?, boot?: true,
})
unix.attach(line | 'console', port, { upperOnly? }) → Tty     unix.tty(i)   unix.lineName(i)   unix.boot()
unix.kernel  unix.fs (DiskFs)  unix.rootDisk  unix.swapDisk  unix.cache  unix.edition  unix.machine  unix.install(pkg)

kernel.procs (Proc[], zombies too)  kernel.live  kernel.running  kernel.swappingIn  kernel.proc(pid)
kernel.spawn(path, argv, { uid, tty })        start a process (init does the rest at boot)
kernel.timeline (Segment<Proc>[]: run/swap/idle)  openSegment()  utilization()  busyTime
kernel.swaps  kernel.openPipes  kernel.psTable(asker)  kernel.unixTime()  kernel.hostname
kernel.policy (SchedulingPolicy<Proc>)  kernel.unix (UnixScheduler | null)  kernel.core (CoreModel)
kernel.schedName  kernel.schedParams     the scheduler's name and figures, for a board or a Code lens
kernel.changed / syscalled / forked / execed / exited / piped / ticked / swapped   (Emitters)
kernel.recordCalls = false     stop the Paper-lens records (speed)
```

Editions: `v1` (PDP-11/20, 1971), `v3` (1973, pipes as `who >wc>`), `v4`
(1973, `|`, or `^` on a Model 33), `v6` (PDP-11/45, 1975), `v7` (PDP-11/70,
1979, the Bourne shell), `pwb` (PWB/UNIX 1.0, 1977: the Sixth Edition's
programs with SCCS, mail in `$HOME/.mail`), `'4.3bsd'` (VAX-11/780, see
below).

`Proc`: `pid ppid uid ruid gid stat ('SSLEEP' 'SWAIT' 'SRUN' 'SIDL' 'SZOMB')
name args tty fds cwd pri cpu nice time wchan what bytes words low loaded
utime stime started ended color call computeMode`.

`Tty`: `name port modes { echo lcase crmod raw xtabs erase kill } line canq
outq readers wantsLine produced sentTotal typed wrote changed`; `attach(port)`,
`detach()`, `flushInput()`, `flushOutput()`.

`SyscallRecord` (kernel.syscalled, for a Paper lens): `{ t, pid, name, call,
args, result, fds }` for fork, exec, wait, pipe, open, creat, close, dup,
dup2, chdir, kill, exit.

## Extension points

**A system call** (H7: socket, bind, listen, accept, connect). Kernel code is
a `KGen`: it may compute (`{ k: 'cpu', instr }`), sleep until a wakeup
(`ksleep(chan, pri, what)`, then loop and check again), or start an operation
and wait for its end (`kio(start, pri, what)`: `start(done)` is called, the
process sleeps until `done(value)`). Priorities are the edition's
(`k.pri.PZERO`, `PRIBIO`, `PPIPE`, `TTIPRI`…): above PZERO a signal breaks the sleep.

```ts
k.defineSyscall('accept', function* (k, p, c) {
  const s = socketOf(p, Number(c.fd));
  while (!s.pending.length) yield ksleep(s, k.pri.PZERO + 1, 'accept');   // the network side calls k.wakeup(s)
  return k.installFile(p, new OpenFile(socketOps(s.pending.shift()!), { read: true, write: true }));
});
```

**A kind of open file** (`file.ts`): `FileOps { kind, target, read(k,p,f,n),
write(k,p,f,data), close?, seekable?, tty?, describe(f) }`; install it with
`k.installFile(p, new OpenFile(ops, { read, write }))`. Kinds now: `file`,
`tty`, `pipe`, `null`; a socket is one more. `read` returns a string ('' at
the end) or -errno; `write` the count. `target` is what the Inside board draws
a descriptor's wire to.

**A file system** (I5's NFS): implement `FileSystem` (`fs.ts`): `id, root,
vnode(ino), getattr, setattr, lookup, create, link, unlink, readdir, read,
write, truncate`, each a `KGen` that can `yield kio(…)` while a request crosses
the network. Keep one `Vnode` object per file (the kernel compares them).
Mount it on an existing directory: `unix.fs.mkdir('/n/server'); unix.kernel.mount('/n/server', nfs)`.
`DiskFs` is the local one; its synchronous `mkdir writeFile readFile find
list exists mknod linkSync remove` take no time (for setting up and looking in).

**A device**: `k.defineDevice(major, (k, minor, p) => FileOps | -errno)` and a
special file `unix.fs.mknod('/dev/lp', IFCHR | 0o666, { major, minor })`.
Majors in use: 0 console, 1 terminal lines, 2 /dev/tty, 8 memory (minor 2 is
/dev/null).

**A terminal**: any `TerminalPort` (src/systems/terminal: the Model 33, the
glass VT05/VT52/VT100) plugs into a line: `unix.attach(i, port, { upperOnly })`.
A remote login (H7's rlogin) can make a `TerminalPort` of its own whose
`received` and `send` are a TCP connection, and attach it to a spare line.

**A kind of a.out**: `k.defineLoader('kind', (k, body, exec, p) => Program)`
runs a file whose a.out payload is `kind:body\0` (`aout.ts`); C uses `cvm`.

**C library functions** (H7's sockets for C programs): each kernel has its
own library (`c/lib.ts`).

```ts
defineCFunction(unix.kernel, 'connect', function* (m, [fd, addr, port]) {
  return (yield { sys: 'connect', fd, host: m.str(addr), port }) as number;   // m.str/load/store/putBytes/bytes
});
```

cc's passes ask the kernel for the library's names, so `cc` accepts the new
function on that machine only.

**Scheduling and core** use timeshare's interfaces: the First Edition runs
timeshare's own `ExperimentalRoundRobin` (a 30-tick quantum) and
`SingleImageCore` (one program in core, swapped whole on every switch);
memory-managed machines run `UnixScheduler` ('v6' | 'v7' | 'bsd') and
`UnixCore` (whole processes swapped by the swapper's V6 rules). An edition's
`sched` picks them.

**Editions and machines**: `EDITIONS[id]` holds each edition's words, paths,
formats, scheduler and priorities; a station can spread one and change a
field. `'4.3bsd'` is a starting point for Z (the V7 programs' words on a
VAX-11/780 with 4.3BSD's scheduler and a 100 Hz clock): its own messages
were not checked.

## C

The subset (`c/parse.ts`): int and char, pointers, one-dimensional arrays,
strings, globals and locals with initializers, K&R or prototype-style
functions, if/while/do/for/switch, break/continue/return, every operator
but casts and the comma, `#define NAME value`. Not: struct, typedef, float,
goto. Ints are the machine's word (16 bits on the PDP-11). `cc file.c` runs
`/lib/c0` (parse, check: errors as `3: x undefined`), `/lib/c1` (code, an
assembly listing: `cc -S`), `/bin/as`, `/bin/ld` (with the library) as
processes; `a.out` runs on the C machine (`c/vm.ts`), a stack machine with
64K bytes of memory. `compileC(src, word, known)` compiles in one go (the Code
lens), `cMachinesOf(kernel).get(pid)?.line` is the line a running program is on.
The library: printf putchar puts getchar read write open creat close unlink
exit fork wait execl execv pipe dup sleep getpid getuid kill time strlen
strcpy strcmp atoi.

## SCCS

`sccs/` (G6; Z runs it on 4.3BSD): machines whose edition has SCCS (`pwb`,
`'4.3bsd'`) get `admin get delta prt prs help` in /usr/bin and PWB's help
files in /usr/lib/help; any other can `unix.install(sccsPackage())`. The
commands print what PWB/UNIX 1.0's printed (get.c, delta.c, admin.c of
release 4), errors as `ERROR [s.note]: being edited: \`1.2 1.3 ann …' (ge17)`.

```ts
import { bodyOwners, newSFile, parseSFile, rebuild, rebuildTrace, serialOf, weave, writeSFile } from '../unix';
const s = parseSFile(unix.fs.readFile('/usr/proj/s.note')!);   // checks the checksum (co6)
s.deltas                       // newest first: { type, sid, date, user, serial, pred, stats, mrs, comments }
s.body                         // { ctl: 'I'|'D'|'E', serial } | { text }: every version woven together
rebuild(s, serialOf(s, '1.2')!.serial).lines   // any version, in one pass
rebuildTrace(s, serial)        // the same pass step by step (for a Paper lens)
weave(s, base, serial, lines)  // add a delta (a longest-common-subsequence diff); newSFile(lines, user, date)
bodyOwners(s)                  // each body line's delta (for colouring)
writeSFile(s)                  // the text, checksum and all
```

## For a station's lenses

- `inspect(kernel, { names: uidNames(unix), keep, system })` → `KernelView`:
  `procs` (`BoardProc`: pid, name, user, state such as 'asleep: reading tty0',
  pri, cpu, time, fds with what each points at), `pipes` (`BoardPipe`: bytes
  in it, who writes and reads), `running`, `ttys`. G5's Inside board draws it.
- `kernel.syscalled` (when `recordCalls`): each fork, exec, wait, pipe, open,
  creat, close, dup, chdir, kill, exit with its result and the descriptors
  after it: G5's Paper lens.
- `kernel.timeline` / `openSegment()` / `utilization()`: the processor's run,
  swap and idle stretches; `kernel.swaps` the swaps.
- `new MessageDesk(courier, model33)`: keeps the shared message in step as it
  is typed on a Model 33 into the machine (`typed(code)`, `remainingText()`);
  `lineBytes(text, escapes)` is how many bytes it becomes on the line.
- `buildUnixMachineView({ stage, audio }, { kernel, disks, name })` (from
  `unix/view`): the cabinet with its front panel (the processor's lights) and
  the drives whose arms follow the disk heads; `spots` for camera views.

## Figures

| | |
| --- | --- |
| PDP-11/20 | 3.529 µs an average instruction (Snow and Siewiorek, in Bell, Mudge and McNamara, *Computer Engineering*, 1978, p. 346); 24K bytes of core, 16K the system's and 8K one user program's (Ritchie, "The Evolution of the Unix Time-sharing System") |
| PDP-11/45 | 1.8 µs (estimate: no average was found for core memory; the 11/40 with core is 2.087 µs, the 11/45 with bipolar 0.863 µs); 144K bytes, UNIX 42K (Ritchie and Thompson, CACM 1974); 112K, UNIX 53K in 1975 (the V6 paper) |
| PDP-11/70 | 1.2 µs (estimate from its 0.41 µs effective cycle, 11/70 Handbook 1977); 768K bytes, kernel 90K (BSTJ 1978) |
| VAX-11/780 | 10.6 cycles of 200 ns per VAX instruction (Emer and Clark 1984); run here at the 11/70's 1.2 µs per PDP-11-sized instruction (estimate) |
| RF11/RS11 | 1,024 blocks a platter, 1800 rpm, 16 µs a word (PDP-11 Peripherals Handbook 1973) |
| RK05 | 4,872 blocks, 1500 rpm, 11.1 µs a word, seek 10 / 50 / 85 ms (Handbook 1973) |
| RP03, RP06 | 7.5 µs a word, seek 7.5 / 29 / 55 ms; RP06 806,000 bytes/s, 28.5 ms average access (Handbook 1973; VAX-11/780 Hardware User's Guide 1979) |
| Clock | 60 Hz (KW11-L); 100 Hz on 4.3BSD |
| V6 scheduler | p_cpu +1 a tick, −10 a second; p_pri = p_cpu/16 + 100 + nice; a switch forced every 4 s (V6 ken/clock.c, slp.c; Lions §§11–14) |
| V7 scheduler | p_cpu × 8/10 + nice − 20 a second; p_pri = p_cpu/16 + 50 + nice − 20; a switch forced every second (V7 sys/clock.c, slp.c) |
| Swapper | brings in the ready process out longest; writes out an SWAIT or stopped one first, else the oldest in core ≥ 2 s if the newcomer has been out ≥ 3 s (V6 sched()) |
| V1 | one user program in core; 30-tick quantum; swapped whole to the fixed-head disk on every switch (V1 u3.s; Toomey 2009) |
| Pipes | 4,096 bytes (V4–V7 pipe.c); 504 in V3 (pipe(II), 1973) |
| tty | erase `#`, kill `@`, interrupt DEL, quit ALT MODE (to V4) or FS, end of file EOT; output queue 50/30 (TTHIWAT, TTLOWAT; V6 tty.h) |
| Buffers | 15 in V6, 29 in V7 (NBUF) |

The words each edition printed (login, who, ps, mail, write, date, ed, the
prompts) are in `editions.ts` and the programs, with their sources: the
Research-Vn trees of the unix-history-repo (TUHS), the First Edition manual
(1971), and the V3/V4/V6/V7 manuals.

## Simplifications to name in a Then panel

- Programs are TypeScript standing in for the real binaries; instruction
  counts per command are estimates; a.out sizes are estimates of the V6
  binaries (V1's taken as half).
- `fork` in a TypeScript program runs the child's code from the fork (the
  copy's size and descriptors are copied); the C machine copies itself.
- One file system on one drive (V1's /usr on a second drive, V6's root on the
  fixed-head disk with users on RK05s, are not separated); inodes are kept in
  core; writes go to the disk behind the process's back.
- The swap area is one place on the swap drive; shared text segments are not
  modelled (each process is swapped whole).
- Upper-case mode folds output to capitals in every edition on a Model 33
  (V1–V3 sent small letters: their own terminals by 1972 were Model 37s).
- getty reads the login name with the driver's echo, not in raw mode.
- Signals: only ignore or the default action (no handlers); no core files.
- SCCS: delta finds the change with a longest-common-subsequence diff (the
  real one ran bdiff, which ran diff); MRs, the flags, the list of users
  allowed, -i and -x lists, cutoff dates, removed deltas, rmdel and comb and
  the z-file lock are not modelled; only the help entries for the messages
  these commands give are on the machine.

## 4.3BSD, and the packages Z added (the 1986 lab)

The `'4.3bsd'` edition was checked against 4.3BSD's sources (TUHS) for what
Z's users see: its terminal characters are 4.3BSD's (sys/h/ttychars.h:
DELETE erases, ^U kills, ^C interrupts, ^\ quits, ^D ends a file), and its
SCCS speaks System III's words (`sccs: 'sysv'`: get -e also prints "new
delta 1.3"). getty expands `%h` (the host) and `%t` (the line) in a login
prompt, so an edition may greet as gettytab's im did: Z's lab uses
`'\n\n4.3 BSD UNIX (%h) (%t)\n\n\rlogin: '` (H7 and H9 build their 4.2BSD
and 1991 machines on this edition, so the greeting is Z's, not the
edition's). Not checked or not built: the C shell (everyone has sh), vi,
"Last login", 4.3BSD's write banner (the Seventh Edition's is used).

Packages (each a `UnixPackage`, opt-in: `packages: [...]` or `unix.install(pkg)`):

| Package | Programs | Notes |
| --- | --- | --- |
| `make/` `makePackage()` | /bin/make | Feldman's make with 4.3BSD's words ("*** Exit 1", "Stop.", "Make:  Don't know how to make x.  Stop.", "`x' is up to date."); macros, $@ $? $*, -f -n -s -i -k -t; no suffix rules; commands without shell metacharacters are exec'd directly |
| `lpr/` `lprPackage(printer, { spl })` | /usr/ucb/lpr, lpq, lprm, /usr/lib/lpd, /dev/lp (major 15) | 4.3BSD's spooler words; lpr starts lpd (4.1BSD's way, a lock file). `/dev/lp` is an LP11 on the line-printer part; its driver (`LpDriver`) keeps a ring and a count, and with `spl: false` has the lab's race (an interrupt between lpwrite's read and write of `lp_count`); `driver.trace` reports every step for a Paper lens; `lpSource(spl)` is its C |
| `bsd/` `bsdPackage()` | /bin/ps (4.3BSD's, `ps aux` by %CPU), /bin/ls (columns, -l), /usr/ucb/uptime, /usr/bin/touch, /usr/ucb/sccs (Allman's front end: edit, delget, deledit, create, info, unedit, clean; `-d`, `$PROJECTDIR`) | `bsdStatsOf(kernel)`: p_pctcpu and avenrun from the clock ticks (system calls `bsdproc`, `bsdload`) |
| `mail/` `mailPackage({ hooks, aliases, hosts, lsys, sockets })` | /usr/lib/sendmail, /usr/ucb/Mail and mail (sending, and Berkeley Mail's reading: headers, &, mbox), /bin/rmail, /usr/bin/uux, /usr/lib/uucp/uucico | sendmail expands /usr/lib/aliases and routes: local mailboxes, `host!rest` by uux, `user@host` (from /etc/hosts) by SMTP. `hooks` join it to the bench's network: `uux(from, address, letter)`, `work(system)`, `call(system, done)`, `smtp(addr, host, from, to, data, done)` (system calls `uux`, `uuwork`, `uucall`, `smtp`; Z gives systems/net's UucpSystem and UucpCall). With `sockets: true` sendmail speaks SMTP itself instead of through the `smtp` hook, as 4.3BSD's IPC mailer did: gethostbyname, getservbyname("smtp"), socket, connect, then HELO, `MAIL From:<…>`, `RCPT To:<…>`, DATA, QUIT as reads and writes of its own process (the machine needs `net/`'s UnixInet; Z uses it; tests in `mail-ipc.test.ts`) |

# The time-sharing system

Born at **G3** (CTSS, MIT 1961–65); reused by **G4** (Multics), **G5** (Unix) and
**Z** (the 1986 lab). Many users at many terminals share one processor and one
core memory, on the sim clock. Headless: no three.js (except `keys.ts`, for views).

```
src/systems/timeshare/
  supervisor.ts  Supervisor: consoles, the clock interrupt, dispatching, swapping, accounting
  job.ts         programs as generators: compute(), print(), read(), pause(), exit()
  policy.ts      schedulers: CtssMultiLevel (CTSS 1A3, 1965), ExperimentalRoundRobin (1961)
  core.ts        core models: SingleImageCore (one program in core, 1961), OnionSkinCore (CTSS), ResidentCore (no swapping)
  devices.ts     swap devices with real timing: TAPE_729_II, DRUM_7320A, DISK_1301
  machines.ts    IBM_709, IBM_7094, ctssSupervisorOptions(1961 | 1965)
  load.ts        LoadUsers: users elsewhere on campus, after Scherr's 1965 measurements
  operator.ts    Operator: a person at a Model 33 who types each line when the system wants one
  keys.ts        bindTerminalKeys(): your keyboard on the active terminal (view-side)
```

## What it does

- **Consoles.** Attach any terminal's `TerminalPort` (from `src/systems/terminal`).
  Characters arrive on the line; at each **clock interrupt** (CTSS: every 200 ms)
  the supervisor takes them, builds lines (with the console's `canonical`
  editing), and on a RETURN either starts a **command** (the user was at command
  level) or gives the line to the program **waiting** for it. Output goes out
  through the line's buffer at the terminal's speed; a program that fills the
  buffer waits (output wait) and is not scheduled until it drains. A program
  waiting for a line (input wait) is not scheduled until one is typed.
- **Scheduling.** A `SchedulingPolicy` picks who runs and for how long. CTSS's
  multi-level queue: a command enters at a level set by its size, may run
  2^level quanta, drops a level if it doesn't finish, rises one after 60 s
  without running, and is preempted at a clock interrupt by a newcomer of
  higher priority once it has run longer than the newcomer may.
- **Core and swapping.** The program that runs must be in core. A `CoreModel`
  says what must be dumped and loaded (CTSS's onion skin dumps only as much of
  the others as the next program needs); the `SwapDevice`s say how long it
  takes. The processor waits through every swap, as CTSS's did.
- **Accounting.** Every user's processor and swap time since the last ready
  message (CTSS's `R ttt.ttt+sss.sss`), per command (`JobRecord`: accepted,
  ended, cpu, swap), and the processor's timeline (`Segment`s: run, swap, idle)
  for drawing time slices and computing load.
- **Load.** `LoadUsers` logs in people elsewhere who think, type a command,
  wait, and think again, so everyone slows down as users are added.

## A small example

```ts
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { Model33, Typist } from '../terminal';
import { compute, ctssSupervisorOptions, exit, print, Supervisor, type Program } from '../timeshare';

const sim = new Sim();
const sup = new Supervisor(sim, {
  ...ctssSupervisorOptions(1965),               // the 7094: onion skin, drum and disk, CTSS's queues
  messages: { accepted: () => 'W\n', ready: (s) => `R ${(s.cpu / 1e6).toFixed(3)}\n` },
  command(s, line) {                             // the command level: a line typed there
    if (line.trim() !== 'HELLO') return null;
    const program = (function* (): Program {
      yield compute(sec(1));                     // one second of the 7094
      yield print('HELLO, WORLD\n');
      yield exit();
    })();
    return { name: 'HELLO', words: 2000, program };
  },
});
const tty = new Model33(sim, { set: 'KSR', duplex: 'full' });
const s = sup.attach(tty.port, { echo: true, render: (t) => t.toUpperCase() });
sup.login(s, 'T0204 2962');
new Typist(sim, tty).type('HELLO\n');
sim.runFor(sec(30));
tty.paperText();   // 'HELLO\nW\nHELLO, WORLD\nR 1.0…'
```

A program is a generator of operations:

| Operation | |
| --- | --- |
| `compute(cpu)` | run for `cpu` µs of the machine's own time, in as many bursts as the scheduler gives |
| `print(text)` | type on the user's terminal (`\n` is a new line); waits while the buffer is full |
| `read({ echo })` | wait for a line (returns it); `echo: false` while a password is typed |
| `pause(time)` | stand idle (a user with no terminal thinking) |
| `exit({ dormant })` | finish: dead (image scrapped) or dormant (kept, START/RESUME can go on) |

## The API

```ts
new Supervisor(sim, {
  core, policy,                      // a CoreModel and a SchedulingPolicy<Session>
  clockPeriod?, overhead?,           // 200 ms; the supervisor's share { base, perUser }
  background?,                       // { label, words }: a batch job that runs when nobody is ready
  outputBuffer?,                     // { chars, resume }: each console's buffer
  messages?: { accepted?, ready? },  // what the supervisor types when a command starts and ends
  command?(session, line): JobSpec | null,
})
sup.attach(port, { echo?, canonical?, render?, newline?, breaksToQuit?, label?, color? }): Session
sup.addUser(label) / sup.removeUser(s)       // users with no terminal on the bench
sup.login(s, user) / sup.logout(s) / sup.startJob(s, spec) / sup.quit(s) / sup.say(s, text)
sup.sessions, sup.background, sup.running, sup.swapping, sup.swap, sup.loggedIn, sup.readyCount
sup.timeline (Segment[]), sup.openSegment(), sup.records (JobRecord[]), sup.utilization(from?)
sup.ticked, sup.swapped, sup.finished, sup.stateChanged, sup.changed   // Emitters
```

`Session`: `state` (`dead`, `dormant`, `working`, `waiting-command`,
`input-wait`, `output-wait`: CTSS's statuses 0–5), `user`, `job`, `level`,
`words` and `low` (its core image, and the part not in core), `cpu`/`swap`
since the last ready message, `history`, `console`, `data` (the system's own).

Policies: `new CtssMultiLevel(params?)` (defaults `CTSS_1965`: QUANTM 500 ms,
MAXLVL 8, FULLEN 4096, FULLVL 3, EMPLVL 2, QNTWAT 60 s; `levelFor(words)`,
`runTime(level)`), `new ExperimentalRoundRobin({ quantum })`. Write your own
by implementing `SchedulingPolicy` (G5 might add Unix's).

Core: `new OnionSkinCore({ size, swapTo: [DRUM_7320A, DISK_1301], commands: DISK_1301, statusWords: 500 })`,
`new SingleImageCore({ size, swapTo: [TAPE_729_II], commands: TAPE_729_II, overlap: true })`,
`new ResidentCore(words)`. Write your own by implementing `CoreModel` (Unix
swapped whole processes to its disk).

People: `new Operator(sim, tty, typist, session).run([line('LOGIN T0204 ADAMS'), line('ROSE'), think(sec(5)), act(fn), until(pred)])`
types each line only when the system wants one and the terminal has stopped
printing. `model33Strokes(tty, text)` types `< = > ?` too (see below).

## Figures

| | |
| --- | --- |
| Clock interrupt | 200 ms (CTSS Programmer's Guide 1963; Saltzer 1965) |
| CTSS 1A3 scheduler | QUANTM 30/60 s, MAXLVL 8, FULLEN 4096, FULLVL 3, EMPLVL 2, QNTWAT 3600/60 s, PREMPT (Saltzer, MAC-TR-16, 1965, listing pp. 42–49) |
| IBM 7320A drum | rotational delay 0–17.2 ms, 8.4 µs a word (Scherr, MAC-TR-18, 1965) |
| IBM 1301 disk | arm 50/120/180 ms (p .033/.134/.833), rotation 0–34 ms, 66.6 µs a word, 9,320 words a seek (a fifth of loads at 650) (Scherr 1965) |
| IBM 729 II tape | 75 in/s, 556 characters an inch: 144 µs a 36-bit word; 10 ms start (derived) |
| Swap status | about 500 words each way; at most four programs split (Scherr 1965) |
| Overhead | about 5% with 30 users (Scherr 1965): 0.5% + 0.15% per user here |
| Users | think 35.2 s, 0.88 s of processor per interaction, 6,300-word programs, 2.8 interactions per command (Scherr 1965) |

## Notes

- The shared Model 33 keyboard part now types `< = > ?` (SHIFT with `, - . /`,
  fixed in `parts/keyboard/layouts.ts`), so the terminal system's own
  `strokesFor()` and `bindModel33Keys()` handle them too. `model33Strokes()`
  and `bindTerminalKeys()` stay as they are (G3 and G4 use them);
  `bindTerminalKeys()` is still the one to use when several terminals share
  your keyboard (it follows whichever is active, on one input clock).

# systems/cpu: stored-program machines on the sim clock

Born at E1 (the Manchester Baby, EDSAC, the Ferranti Mark 1). F1's 12-bit
minicomputer, G2's PDP-1, J1's 4004, 8008 and 8080, J3's Altair and F4's
System/360 subset are built the same way: put each machine in `machines/` beside
these. Every one of them runs on the one runner, `CpuRunner`.

```
bits.ts       fixed-width words as numbers (≤ 53 bits): mask, signed, bit, field,
              binary least-significant-digit first (as the Manchester people wrote it)
memory.ts     WordMemory: a row of words; every write announced (who, before, after)
types.ts      Machine (with its optional hooks for running ahead), Preview, Executed,
              CycleRecord, NextStep, Phase, RegisterSpec, Decoded
runner.ts     CpuRunner: run / stop / step / breakpoints / one Paper row per cycle (or per
              instruction); for fast machines `ahead`, wait-loop skipping and `lean`
trace.ts      PaperSheets (fresh sheets instead of overflowing), trimTrack/trimWire
devices.ts    TapeInput (the paper-tape reader from src/parts/paper-tape), Printer
switches.ts   SwitchRegister: a row of toggle switches deposited into the store
machines/     toy.ts (the example below), baby.ts + baby-programs.ts,
              edsac.ts + edsac-code.ts + edsac-tapes.ts, ferranti.ts,
              i4004.ts, i8008.ts, i8080.ts (Intel's chips) with intel-asm.ts (Intel-style
              two-pass assembler: labels, EQU, ORG, DB, DW, DS, 0FFH/377Q/1010B) and
              i4004-asm.ts, i8008-asm.ts, i8080-asm.ts
```

## The idea

A machine is a plain object with its registers and its store. It answers two
questions:

- `preview()`: what is the next instruction, what are its phases (fetch,
  decode, execute, or the machine's own: the Baby's beats S1 A1 S2 A2) and how
  long does it really take? No side effects. Return `null` while halted. If it
  needs a device that is not ready (a tape row not under the pins yet), say
  `blocked: { reason, wake }` and the runner waits for `wake`.
- `execute()`: do it now, and say what changed (`regs`, `writes`, `halt`).

`CpuRunner` puts one sim event per instruction at the END of its real time and
calls `execute()` there, so the state changes atomically at real times. While
an instruction is under way, `runner.current` holds its preview and start time,
and `runner.phaseAt(t)` says which phase it is in: the Inside lens animates
from that. Slow motion is the time bar's speed; the runner always uses the
machine's real instruction times, so the Paper and Wire times are real. A
machine doing hundreds of thousands of instructions a second can also run
ahead of the clock between events (see "Fast machines" below).

## A tiny machine (machines/toy.ts)

```ts
export class Toy implements Machine {
  readonly name = 'TOY';
  readonly memory = new WordMemory('memory', 32, 8);       // 32 words of 8 bits
  readonly memories = [this.memory];
  readonly registers = [{ id: 'A', label: 'Accumulator', bits: 8 }, { id: 'PC', label: 'Program counter', bits: 5 }];
  readonly changed = new Emitter<void>();
  A = 0; PC = 0; halted = false;

  preview(): Preview | null {
    if (this.halted) return null;
    const word = this.memory.read(this.PC);
    const decoded = decodeToy(word);                         // { op: 'ADD', text: 'ADD 21', addr: 21 }
    return { pc: this.PC, word, decoded, duration: 10, phases: [
      { name: 'fetch', kind: 'fetch', at: 0, dur: 4, addr: this.PC },
      { name: 'decode', kind: 'decode', at: 4, dur: 2 },
      { name: 'execute', kind: 'execute', at: 6, dur: 4, addr: decoded.addr },
    ] };
  }

  execute(): Executed {
    const pc = this.PC; const word = this.memory.read(pc); const decoded = decodeToy(word);
    this.PC = (pc + 1) & 31;
    switch (decoded.op) { case 'LOAD': this.A = this.memory.read(decoded.addr!); break; /* … */ }
    return { pc, word, decoded, regs: [], writes: [] };
  }

  paperColumns() { return [{ key: 'pc', label: 'PC' }, { key: 'order', label: 'instruction' }, { key: 'a', label: 'A' }, { key: 'mem', label: 'memory changed' }]; }
  paperRow(rec: CycleRecord) { return { pc: rec.pc, order: rec.decoded.text, a: this.A, mem: rec.writes[0] ? `${rec.writes[0].addr} ← ${rec.writes[0].after}` : '' }; }
  // reg(), resume(), haltReason …
}
```

Run it on the clock, with the desk-check sheet:

```ts
const toy = new Toy();
toy.memory.load([toyWord('LOAD', 20), toyWord('ADD', 21), toyWord('JNEG', 4), toyWord('JUMP', 1), toyWord('STORE', 22), toyWord('HALT')]);
const runner = new CpuRunner(ctx.sim, toy, { paper: ctx.paper });
runner.run();                      // or runner.step(); runner.breakpoints.add(4); runner.stop();
runner.cycle.on((rec) => ctx.wire.track(...).mark(rec.t0, rec.t1, rec.decoded.text, 1));
toy.memory.changed.on((c) => …);   // { addr, before, after, by: 'STORE 22' | 'switches' | 'tape' }
```

`cpu.test.ts` runs exactly this.

## Rules of thumb

- **Real times.** Durations come from the real machine (the Baby: 4 beats of
  36 digit periods; EDSAC: 1½ ms an order, 4 ms a multiplication; the
  Ferranti Mark 1: beats of 240 µs, 4, 5 or 9 of them). Name every
  approximation in your station's `then.simplifications`.
- **Fast runs.** The Baby's first program is 2.1 million instructions; one sim
  event each runs it in a few seconds headless. The Paper recorder and Wire tracks
  keep capped histories and trim one item per push when full, which is slow at
  these rates: `PaperSheets` starts a fresh sheet before the cap, `trimWire`
  drops old samples in blocks. Turn `runner.trace` off (and record less on the
  Wire) when the clock runs faster than anyone could read; E1's views do this
  from the measured speed (`detailFor` in `src/stations/e1/common.ts`).
  `runner.rowLimit = { rows: 300, windowUs }` keeps at most so many rows in each
  window of the machine's time (the rest are counted, like rows with `trace`
  off); `runner.sheets` is the sheet itself, for rows of your own (a console key).
- **Input and output wait.** An I/O instruction whose device is not ready
  returns `blocked` from `preview()`; the time spent waiting belongs to that
  instruction (its `t0` is when it began waiting, and its record's `waitUs`
  says how long it waited, so its own time began at `t0 + waitUs`).
  `devices.ts` wraps the paper-tape reader (`TapeInput`) and a printer (`Printer`).
- **Cycle-level machines.** When one runner step is a memory cycle rather than
  an instruction (the PDP-8), say so: `Executed.endsInstruction` (false on a
  FETCH or DEFER that more cycles follow) makes the runner write one Paper row
  per instruction, at the cycle that ends it, and count "instructions" in its
  too-fast notes; `Preview.continues` (true on DEFER and EXECUTE) keeps a
  breakpoint from stopping in the middle of an instruction. The runner hands
  the preview it scheduled back to `execute(preview)`, so a plan made in
  `preview()` (the PDP-8's run of wait loops) travels in the preview instead
  of being cached on the machine.
- **Microcoded machines.** `Executed.steps` is how many steps the instruction
  took inside the machine (the System/360 Model 30's ROS cycles, the Model 75's
  machine cycles); it reaches the Paper row and the views on the record.
- **Loading.** Switches: `SwitchRegister.deposit(store, addr)` (front panels),
  or the machine's own panel (the Baby's typewriter in `BabyPanel`). Tape: a
  loader program running on the machine (EDSAC's Initial Orders read their
  tape through `TapeInput` with I orders). `WordMemory.load` is for tests and
  for "load at once" shortcuts, named as such.
- **Wide registers.** Numbers are exact to 53 bits; use BigInt for wider ones
  (EDSAC's 71-digit accumulator, the Ferranti Mark 1's 80-digit one).

## The machines here

| Machine | File | Store | Notes |
| --- | --- | --- | --- |
| Manchester Baby (1948) | `machines/baby.ts` | 32 × 32 bits | 7 instructions, CI incremented before fetch, the test flip-flop, the whole panel (`BabyPanel`); Kilburn's programs in `baby-programs.ts` |
| EDSAC (1949) | `machines/edsac.ts` | 512 × 17 bits (+ sandwich digits) | 18 orders, 71-bit accumulator, Initial Orders 1, tape reader and teleprinter (one character behind); 1949 tapes in `edsac-tapes.ts` |
| Ferranti Mark 1 (1951) | `machines/ferranti.ts` | 8 tubes × 64 lines × 20 bits; a drum of pages | Turing's base 32, B-lines, 80-bit accumulator, the hooter, drum page transfers |
| IBM 704 (1954) | `machines/ibm704.ts` | 8192 × 36 bits, sign and magnitude | Type A and B orders with real octal codes and cycle counts (12 µs a cycle; shift and FAD/FSB extra cycles), floating point by the manual's step lists, three index registers that subtract, `Native704` library routines at fixed addresses; a FORTRAN (1957) subset compiler `ibm704-fortran.ts`; BCD from `src/codes/ibm-bcd.ts` (the one table the 704 and G3's 7094 share; `ibm704-bcd.ts` keeps its names) (F3) |
| IBM System/360 Models 30 and 75 (1964–65) | `machines/s360.ts` | bytes (`WordMemory(…, 8)`) | an instruction subset with real opcodes and RR/RX/RS/SI/SS formats, the PSW, program and I/O interruptions, the channel (CAW, CCWs, CSW); Model 30 timed in 0.75 µs ROS cycles, Model 75 in 195 ns cycles; two-pass assembler with an Assembler F listing `s360-asm.ts`; 2540 reader and 1403 printer `s360-devices.ts` (F4) |
| DEC PDP-8 (1965) | `machines/pdp8.ts` | 4096 × 12 bits | cycle-level (each runner step one 1.5 µs memory cycle: FETCH, DEFER, EXECUTE, so the MA/MB/state lamps are exact); all eight instructions, both operate groups, auto-index, the interrupt, the Teletype (devices 03/04 on the shared Model 33), the console (CONT goes on after a runner breakpoint), DEC's RIM loader word for word; wait loops (KSF/TSF + JMP .-1) batched to the next event as one step with one Paper row (its own plan in the preview, not the runner's wait-loop skipping: see below); each instruction's row has every word its cycles wrote (a DEFER's auto-index, an EXECUTE's DCA, ISZ, JMS) and their notes; the Teletype's reader under program control (KCC and KRB let it feed each row); PAL III-style assembler `pal.ts`; a person at the console `pdp8-operator.ts`; machine + console + Model 33 + Paper/Wire `pdp8-rig.ts` (F1, F2) |
| DEC PDP-1 (1959) | `machines/pdp1.ts` | 4096 × 18 bits | the full instruction set with the Handbook's timings, the multiply-divide option, Type 30 display, typewriter (FIO-DEC), tape reader, control boxes (iot 11); runs ahead of the clock (`execTime` for its in-out timing; dpy and tyo `touchesOutside`; `peekNext`, `lean`): G2 at a fast clock; assembler in MACRO's notation `pdp1-asm.ts` (G2) |
| Intel 4004 (1971) | `machines/i4004.ts` | 4096 × 8 ROM (4001s), bank 0's four 4002s (256 × 4-bit characters + status), the ports | all 46 instructions, 740 kHz: 10.8 µs a cycle (A1–A3 M1 M2 X1–X3), 21.6 µs for two-word ones and FIN; the 3-level stack, 16 index registers, KBP, DAA; `board` hooks for the ROM and RAM ports (`board.outside`: a port that reaches the world, written at its exact time); runs ahead of the clock (`execTime`, `touchesOutside`, `peekNext`); assembler `i4004-asm.ts` (J1) |
| Intel 8008 (1972) | `machines/i8008.ts` | 16K × 8 | the 1972 mnemonics and register codes, 4 µs states (500 kHz, two clock periods), the 7-level stack, INP 0–7 / OUT 8–31 (`io.outside`: an OUT that reaches the world); runs ahead of the clock (`execTime`, `touchesOutside`, `peekNext`); assembler `i8008-asm.ts` (J1, J2) |
| Intel 8080 (1974) | `machines/i8080.ts` | 64K × 8 (`installed` sets what is fitted; reads above float to FFH) | every opcode with the 1975 manual's states and machine cycles, the status word per cycle (`busHook`: an Altair's lights), the flags S Z AC P CY and DAA, 256 ports (`io`, `io.outside`); runs ahead of the clock with every hook: `execTime`, `touchesOutside`, `peekNext`, `lean`, and `stateInto`/`repeated` for skipping wait loops (their bus cycles replayed on `busHook`); assembler `i8080-asm.ts` (J1, J2, J3) |
| TOY | `machines/toy.ts` | 32 × 8 bits | the example |

## Fast machines: running ahead, wait loops, lean records

The microprocessors and the PDP-1 do hundreds of thousands of instructions a
second: one sim event each is too many for a browser at real speed and above.
The same `CpuRunner` has three options for them, all off by default (so every
other machine runs exactly as described above):

```ts
const runner = new CpuRunner(sim, cpu, { paper, stepName: 'instruction', lean: true, ahead: ms(2) });
runner.ahead = clockIsSlow ? 0 : ms(2);       // a view or the model sets it from the clock's speed
if (slowedDown && runner.time > sim.now) sim.runUntil(runner.time);   // the clock catches up with the machine
```

- **`ahead`** (µs, the option or the field): between events the machine runs
  ahead of the clock, instruction by instruction at their own times, as long as
  each one ends within `ahead` of now and strictly before the next event anything
  else has scheduled (a character arriving, a key, a person), so nothing in the
  world can see it early, and does not act on the world outside the machine.
  Every event still finds the machine exactly where one event per instruction
  would. `runner.time` is the machine's own time (up to `ahead` past `sim.now`).
  The cost: an input changed between events, not as an event (a view's key or
  switch), reaches the machine up to `ahead` late; inputs scheduled on the clock
  (a test's, an auto-operator's) are exact.
- **Wait-loop skipping**, while running ahead, for a machine with `stateInto` and
  `repeated`: a backward jump that brings the machine to the same place with the
  same state, nothing written or sent out in between, is a loop that can only go
  round until an event changes something; its whole rounds up to the next event
  are skipped, and counted (`repeated`, `runner.skipped`, `runner.count`) as if
  each had run.
- **`lean`**: an instruction's record is built only when a Paper row (`trace`) or
  a `cycle` listener wants it (`runner.last` is then the last one built), and the
  machine is told (`Machine.lean`) so it may leave `regs` empty. Attach `cycle`
  listeners only while you need them (the Wire's instruction track at a slow clock).
- **`stepName: 'instruction'`** names the sheet ("one row per instruction") and the
  note for rows not written ("… 1,234 instructions ran too fast to write down");
  the default is 'cycle'.

The machine's hooks for it (all optional, on `Machine` in `types.ts`):

| Hook | What it is |
| --- | --- |
| `execTime` | The machine's own time, kept by the runner: before `preview()`/`peekNext()` when the instruction would begin, before `execute()` when it ends. Declare it (`execTime: Time = 0`) and time everything the instruction does by it (a port written, a device busy until), never by `sim.now`. |
| `touchesOutside(preview)` | True for an instruction that acts outside the machine (an OUT to a line, a point on a display, a character typed out): it is run as an event at its exact time, never ahead. A machine that runs ahead must say; without it nothing does. |
| `peekNext()` | `{ pc, duration, outside }` without decoding or phases, for running ahead cheaply; without it the runner calls `preview()`. |
| `lean` | Set by the runner before `execute()`: nothing will read this record. |
| `stateInto(into)`, `repeated(k, n, us)` | For wait-loop skipping: every register and flag into a `Float64Array(16)`; count `k` more rounds of the last `n` instructions, `us` µs each (and replay what they put on a bus). |

When to use them: a machine doing tens of thousands of instructions a second or
more (the 4004 and up, the PDP-1) at any clock where nobody follows single
instructions; set `ahead` to 0 when the clock is slow enough to watch the Inside
view or read every Paper row (J1, J2, J3 and G2 do this from the clock's speed), and
keep it 0 in a test that changes inputs between `runFor` calls rather than on the
clock. The 1940s–60s machines (the Baby, EDSAC, the 704, the 360s) run at a few
thousand instructions a second or are watched instruction by instruction: they
use none of this. The PDP-8 batches its own wait loops in `preview()` (one step,
one Paper row "KSF · JMP 7757 ×1,234", its lamps animated through the run), which
the runner's skipping cannot reproduce: the runner's skipped rounds leave no
record and need `ahead`, and the PDP-8's Teletype flags, console keys and lamps
work on the clock's time.

# The terminal system

Born at **A7** (the Teletype Model 33, 1963). The Model 33 is a carried part
(spec 1.3, registry id `teletype-33`): the same object at **G3** (CTSS), **G5**
(Unix), and wherever a terminal meets a computer (H2, F1, Z). Glass terminals
(I1: VT05, VT52, VT100, in `glass/`) plug in behind the same `TerminalPort`:
a host built for a Model 33 takes a VT100 unchanged, only the line's speed
differs. Their API is in the header of `glass/index.ts`; they are exported from
here too (`GlassTerminal`, `GlassTypist`, `termCaps`, `traceGlass`, `glassFormat`),
and their 3D view is `glass/view` (`buildGlassTerminalView`, `bindGlassKeys`).

Keys typed with Ctrl reach only stage key handlers registered with `ctrl: true`,
so a terminal can take ^D, ^C, ^U and ^S from the computer keyboard; the 3D CTRL
key always works. `bindModel33Keys`, `bindGlassKeys` and the time-sharing
`bindTerminalKeys` do it (pass `ctrl: false` to leave Ctrl to the browser):
Ctrl with a letter is the terminal's CTRL and that key, the letter's code & 0x1f
(and Ctrl with [ \ ] gives ESC, FS, GS), through the keyboard part's
`bindCtrlKeys(stage, (code, e) => …)`, which registers those keys only. Their
keystrokes keep the order they were typed in (the keyboard part's `InputClock`).

```
src/systems/terminal/
  line.ts        TerminalLine and TerminalPort: the two current loops and the host's end of them
  model33.ts     Model33: the headless machine (keyboard, distributor, selector, typewheel, punch, reader)
  typewheel.ts   the typewheel chart and what the typing unit does with each code
  sio88.ts       Sio88: MITS's 88-SIO serial board between an 8080's IN/OUT and a TerminalPort (J1, J3)
  typist.ts      Typist: a person at the keys (auto-carry, Learn demos, the bench's own keyboard)
  hosts.ts       EchoHost: the smallest host (A7's far end, and the example below)
  tapes.ts       tapeRack: tapes carried between Benches; asciiTape(); tapeFromRows()
  wire.ts        traceModel33(): both loops and the selector on the Wire lens
  view.ts        buildModel33View(), bindModel33Keys(): the 3D machine and your keyboard on it
  view-paper.ts  the paper roll growing upward (a stage.surface canvas)
```

Headless code imports `../../systems/terminal`; views import `../../systems/terminal/view`.

## How a host attaches

Every host gets the same thing: a `TerminalPort`, the far end of the terminal's
cable. It hears each character when its stop unit has been sampled, and sends
bytes that go out one at a time at the line's speed, on the sim clock. Nothing
else: the host never touches the terminal.

```ts
interface TerminalPort {
  name: string; format: SerialFormat; charUs: Time;        // 100 ms a character at 110 baud
  received: Emitter<PortChar>;     // { byte, code (7-bit), evenParity, framingError, t }
  send(data: number | string | Iterable<number>): void;    // queued; 11 units each
  idle: boolean; queued: number; flush(): void;
  sentByte: Emitter<{ byte, t }>; drained: Emitter<{ t }>;
  terminalOnLine: boolean;         // the Model 33's switch is at LINE
  readerAdvance?(): void;          // let the reader send its next row (a reader under program control)
}
```

`byte` is the eight intelligence units as received; bit 7 is the Model 33
keyboard's even-parity bit (or whatever the tape's eighth channel held). Strip
it (`code`) as the hosts of the day did. A BREAK (the line held open) arrives
as a NUL with `framingError: true`.

### A tiny echo host

```ts
import { Model33, type TerminalPort } from '../../systems/terminal';

const tty = new Model33(sim, { set: 'KSR' });          // full duplex: prints only what comes back
const port: TerminalPort = tty.port;
port.received.on(({ code }) => port.send(code));       // the whole host: read a character, send it back

tty.keyboard.press('H', true);                          // a key: 'H' goes out (100 ms), comes back (100 ms), prints
sim.runFor(sec(1));
tty.printedChars();                                     // 'H'
```

`EchoHost` (hosts.ts) is the same thing with a switch (`echo`), an optional
CR→CR LF, the program's few microseconds, and `text`/`chars` of what it read.
A CTSS or Unix host does exactly this per line, buffering a line and running a
command on RETURN; it echoes as it reads (full duplex), so what the user sees
on the roll is what the system sent back.

## The Model 33

```ts
const tty = new Model33(sim, {
  set: 'ASR',            // 'KSR' keyboard and printer; 'ASR' adds the eight-hole punch and reader
  ascii: 1963,           // the 1963 typewheel (↑ ←) and ALT MODE at 7/13; 1967: ^ _ and ESC
  duplex: 'full',        // 'half': what you type prints as it goes (and twice with an echoing host)
  parity: 'even',        // or 'mark' (the eighth unit always marking)
  columns: 72,           // the right margin; letters past it pile up in the last column until CR
  answerBack: '',        // the drum (19 characters); uncoded it sends 19 blanks (leader)
  readerControl: 'manual', // 'auto': the START·AUTO·STOP·FREE reader that X-ON/X-OFF start and stop;
                           // 'host': under program control (the PDP-8's): see "A reader the host drives"
  punchControl: 'manual',  // 'auto': TAPE / TAPE OFF (DC2/DC4) turn the punch on and off
  line: myLine,          // optional: a TerminalLine you made (G3: one per user)
  name: 'tty1',
});
```

| | |
|---|---|
| `tty.port` | the host's end of the line |
| `tty.keyboard` | the carried keyboard part (`model33Layout(ascii)`: 1963 legends ALT MODE, ↑ and ←, or 1967's ESC, ^ and _), REPT and BREAK included: `press(id, down)`, `tap`, `held()`; keys lock while a character goes out (not SHIFT, CTRL, REPT or BREAK) |
| `tty.carriage` | the carriage part with `moving: 'head'`: `column`, `line`, `strikes` (every character where it struck) |
| `tty.setMode('line' \| 'off' \| 'local')` | the LINE · OFF · LOCAL switch; LOCAL prints (and punches) what you type, off the line |
| `tty.setDuplex`, `setParity`, `setAnswerBack` | the wiring and options |
| `tty.breakKey(down)`, `repeatKey(down)`, `hereIs()` | BREAK, REPT (they press the keyboard's `break` and `rept` keys), HERE IS |
| `tty.setPunch(on)`, `punchBackspace()`, `tearOffTape()` | the punch's ON / OFF, B.SP., REL.; `tty.tape` is the tape in the punch, `tty.tapes` those torn off |
| `tty.loadReader(tape)`, `setReaderLever('start' \| 'auto' \| 'stop' \| 'free')` | the reader; it sends at the line's full speed, ten rows a second; `readerRunning`, and `readerHolding` (a row held for the host) |
| `tty.paperText()`, `printedChars()` | the roll as text; every character struck |
| `tty.sent` | each character the distributor sends: `{ byte, code, from: 'keyboard' \| 'repeat' \| 'reader' \| 'answer-back', label, t, toLine }` |
| `tty.received`, `tty.acted` | each character through the typing unit (`TypingCycle`: its timing, typewheel slot, action, column) |
| `tty.bell`, `tty.changed` | the bell; anything changed |
| `tty.canType`, `tty.sending`, `tty.motorOn` | for operators and HUDs |
| `tty.codeFor(key, shifts)` | the code a key sends (SHIFT inverts bit 5; CTRL clears bit 7 and blocks the digit row) |

What prints is decided by the typing unit, as on the machine: columns 2–5
print (64 characters); SPACE spaces; CR and LF are two motions; BELL rings;
WRU trips the answer-back; every other code with bits 6 and 7 alike (other
controls, the 1967 lower case, RUB OUT) does nothing. The ASR's punch takes
whatever passes through the typing unit: on LOCAL what you type, on LINE what
comes back.

### A person at the keys

```ts
const op = new Typist(sim, tty, { cps: 3.3 });   // about 40 words a minute
op.type('LOGIN\n', () => …);                       // capitals; \n is RETURN then LINE FEED; waits while the keys are locked
```

A system that feeds the line itself after RETURN takes a new line as RETURN
alone: `new Typist(sim, tty, { newline: 'cr' })`, `strokesFor(tty, ch, { newline: 'cr' })`,
and `bindModel33Keys(stage, sim, tty, typist, { newline: 'cr' })` for the Enter key
(default `'crlf'`: RETURN then LINE FEED).

### A reader the host drives

DEC's Teletype on the PDP-8 had its reader "operated under program control"
(PDP-8 Users Handbook F-85, Table 4): with the lever at START it sends a row
only when the computer lets it, and holds the next row under the pins until
then. `readerControl: 'host'` makes the Model 33's reader do that: the host
calls `port.readerAdvance?.()` (the PDP-8 does it on KCC and KRB), and the leave
lasts until the next character starts on the line. A host that lets the next
row go as each character arrives reads ten rows a second, as the free reader
does; a slow one holds the tape back instead of losing characters. Other
readers ignore it.

```ts
const tty = new Model33(sim, { set: 'ASR', readerControl: 'host' });
tty.port.received.on(() => tty.port.readerAdvance?.()); // read a row, let the next one come
tty.port.readerAdvance?.();                              // and the first
tty.loadReader(tape); tty.setReaderLever('start');
```

### Tapes between Benches

A tape torn off at A7 is a standard eight-hole ASCII tape (the shared
`PaperTape(8)`: channels 1–7 the code, 8 the parity bit). Keep it on the rack
and take it down elsewhere:

```ts
import { tapeRack, asciiTape } from '../../systems/terminal';
tapeRack.put(tty.tearOffTape()!, 'a7');            // A7
const t = tapeRack.take(tapeRack.list()[0].id)!;    // F1 or G5: a fresh copy
tty.loadReader(t); tty.setReaderLever('start');     // the host's port receives every row, 100 ms apart
```

The rack lives in localStorage (in memory in tests). `asciiTape(text)` makes
the tape an ASR would punch for a text.

## The 3D machine

```ts
import { buildModel33View, bindModel33Keys } from '../../systems/terminal/view';
const v = buildModel33View({ stage, audio }, tty, { name: 'tty1', volume: 0.5, interactive: true });
stage.root.add(v.object);                  // origin: the middle of its foot, facing +z; about 0.6 × 0.5 m (ASR)
const keys = bindModel33Keys(stage, sim, tty, typist);   // one terminal at a time takes your keyboard
// every frame: keys.frame(); v.update(dt);   on mode change: v.setInside(on)
```

It draws the base and cover (casings), the keyboard part with REPT and BREAK,
the moving print head (typewheel, hammer, ribbon), the platen and the paper
growing upward, the paper roll, the LINE · OFF · LOCAL knob, and on an ASR the
tape unit (punch with ON, OFF, REL., B.SP.; reader with its lever). Inside: the
selector magnet, cam sleeve and blocking levers, the codebars, the distributor
and the keyboard contacts. `v.spots` gives positions for camera views. Sounds
(typebar, carriage, bell, punch, keys) follow `volume`.

`traceModel33(ctx.wire, tty, { prefix: 'tty1: ', host: 'CTSS' })` puts both
loops, the selector and a byte log on the Wire lens.

## Timing (assumed where Bulletin 310B gives only the order of events)

110 baud, 11 units, 100 ms a character. A received character's codebar cycle
starts when its stop unit is sampled (9.5 units in); the function clutch trips
9 ms later; the typewheel is positioned in 36 ms, the hammer strikes 45 ms
into the function cycle; so a character prints about 140 ms after its start
unit began, and an echoed key about a quarter of a second after it was struck.
A carriage return takes 30 ms + 2.2 ms a column (up to two character times).

## An 8080 on a line: the 88-SIO (sio88.ts)

```ts
import { Sio88 } from '../../systems/terminal/sio88';
const sio = new Sio88(sim, tty.port);            // status port 0, data port 1 (MITS's default)
cpu.io = { in: (p) => sio.in(p) ?? 0xff, out: (p, v) => void sio.out(p, v), outside: (p) => p === sio.dataPort };
```

The status bits are active low, as on the 88-SIO: bit 0 is 0 when a character has come
in (reading port 1 takes it), bit 7 is 0 when the UART can take one to send (it holds one
waiting behind the one going out). A character arriving before the last was read
replaces it (`overruns`). `sent`, `read`, `arrived` report each byte.

# Building a Bench

How to build one station of **The Bench** so it plugs into the shared harness.
Read this whole page before writing code. The spec is `history-of-computing-sim.md`
(your station's section in Part 3, plus Parts 1–2). The Reading is
`history-of-computing.md`.

**The one rule behind all the others:** the harness already has the clock, the
message, the circuits, the serial line, the lenses, the stage, the people and the
parts. Use them. If something you need is missing, ask the lead (put it in your
report) instead of building a second one.

---

## 1. Commands

```
npm run dev                         # http://localhost:5173  → #/bench/a2
node scripts/typecheck.mjs src/stations/a2 src/parts/relay   # type errors in YOUR paths only
npx tsc --noEmit -p .               # typecheck everything (other agents' half-done files included)
node scripts/status.mjs --built     # every built station: conformance and Done-when tests
node scripts/carried.mjs            # every carried part (spec 1.3) tagged where it is born and shows up again
node scripts/smoke.mjs [ids]        # every Reading link opened in a browser: no errors, six lenses, five things
npm test -- src/stations/a2         # your tests (always via npm test: see scripts/test.mjs)
node scripts/shot.mjs bench/a2      # screenshot → shots/bench_a2.png, plus console errors
node scripts/shot.mjs bench/a2@v3 --keys " " --hold 300 --wait 2500
node scripts/shot.mjs bench/a2 --eval "document.querySelector('.lens-modes .seg:nth-child(2)').click()"
node scripts/shot.mjs bench/b2 --drag 300,400,520,380   # drag with the mouse (repeatable)
node scripts/shot.mjs bench/g3 --keys "LISTF\n" --after 4000   # type (\n is Enter), then wait for the answer
node scripts/shot.mjs bench/i6 --press ArrowDown,Enter  # named keys, in order
```

After `--eval`, a dropdown or button it changed is unfocused so `--keys` reach the stage
(a text box it focused keeps the focus, so you can type into it).

Look at your screenshots (open the PNG). A Bench is not done until you have seen it,
in Use and in Inside, with **zero console errors**.

Run tests through `npm test -- <paths>`, never a bare `npx vitest run`: on Windows
under Git Bash (`/c/Users/...`) Node starts with a lowercase drive letter and a bare
Vitest loads twice ("Cannot read properties of undefined (reading 'config')").
`scripts/test.mjs` starts it the right way from any shell.

Reference stations to copy: **A2** (`src/stations/a2/`: the full pattern, from parts
to lenses to missions), `_test` (the minimal shape) and `_people` (people and journeys).

## 2. Where things live (and who owns them)

| Folder | What | Owner |
| --- | --- | --- |
| `src/contracts/` | The shared interfaces: thread, station, mission, part, view | **lead only** |
| `src/core/` | sim clock, time units, signals, motion, circuit solver, serial framing, wire & paper recorders, carry times | lead |
| `src/thread/` | the one message store and its UI | lead |
| `src/bench/` | the Bench shell, stage, HUD, lenses, time bar, audio | lead |
| `src/codes/` | Morse, Baudot, ITA2, ASCII, card code, EBCDIC, UTF-8 | lead (agents may **add** files) |
| `src/parts/` | the parts library; `registry.ts` lists every part; `materials.ts` | lead (agents **add** parts born at their stations) |
| `src/systems/` | big shared subsystems born at one station and reused (the Model 33 terminal, the Unix kernel, the TCP/IP stack, an 8080 CPU) | the station package that births it |
| `src/stations/<id>/` | one folder per station | the agent building it |
| `src/reading/`, `src/map/`, `src/learn/`, `src/app/` | the Reading, the Map, Learn mode, the app shell | lead |

Stay inside your folders. Never edit another station's folder. Never change a
contract. Several agents work at once, so shared files are add-only **by
construction** — you add things in your own files, never in the shared ones:

- **A new part:** `src/parts/<id>/spec.ts` exporting `spec: PartSpec` (the registry
  collects it). Carried parts already listed in `parts/registry.ts` keep that entry.
- **A new material:** `defineMaterial('pascaline-brass', { color, metalness, roughness })`
  from `src/parts/materials.ts`, called in your own module; then `mat('pascaline-brass')`.
- **A new code table:** a new file `src/codes/<name>.ts`, imported directly
  (don't edit `codes/index.ts`; the lead adds re-exports).
- **A new big subsystem:** `src/systems/<name>/` (see `src/systems/README.md`).

## 3. Anatomy of a station

```
src/stations/a2/
  index.ts      export default defineStation({...})   ← found automatically, no registry to edit
  model.ts      the headless machine: no DOM, no three.js
  view.ts       the 3D bench and HUD
  code.ts       the Code lens (program, or how it is configured)
  missions.ts   its mission(s)
  a2.test.ts    the Done-when list as tests, headless
```

```ts
// index.ts
import { defineStation } from '../../contracts/station';
export default defineStation<TelegraphModel>({
  id: 'a2',
  model: (ctx) => createTelegraph(ctx),          // headless; rebuilt on every version switch and reset
  view: (ctx, model) => buildTelegraphView(ctx, model),
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, model) },
  missions: [telegramMission],
  versions: { v2: { glow: ['sounder'] }, v3: { glow: ['quadruplex'] } },   // stage object names that glow on switching
  tour: [{ target: 'key', text: 'The key: press it to close the circuit.' }],
  speeds: { presets: [0.01, 0.1, 1, 10], initial: 1 },
  then: { simplifications: ['…'], sources: ['…'] },
});
```

Everything else on the Bench comes from the spec automatically: the title, the
years, the five-things strip, the version list and their descriptions, the Then
text, the mission brief and wall text, leads-to. Don't repeat them in code.

### 3.1 The model (headless)

`model(ctx)` gets a `ModelContext`: `{ sim, version, courier, wire, paper, params }`.
It returns an object with `adapter` and `state()`, plus whatever methods the view
and tests need (`press(down)`, `dial(digit)`, …).

- **Time.** Everything happens as events on `ctx.sim` (`sim.at`, `sim.after`,
  `sim.every`). Times are **microseconds**: use `ms(5)`, `sec(2)`, `minutes(3)`,
  `hours(1)`, `days(2)` from `src/core/time.ts`. Never use `setTimeout`, `Date.now`,
  or `requestAnimationFrame` in a model.
- **Randomness.** Only `sim.rng` (seeded). Same inputs → same run.
- **Time of day and the date.** For missions with clocks ("before the 5:00 train"),
  set `ctx.sim.clockStart = 16.5` (hours). For the date, set
  `ctx.sim.calendar = { year: 1844, month: 5, day: 24 }`: the time bar then shows the
  date moving on as days pass, in the Julian calendar before 1582 and the Gregorian
  after (`src/core/calendar.ts` has `addDays`, `weekday`, `formatDate`).
  `sim.dateStart` is a fixed label for when no real date applies.
- **Things that move** (an armature, a wiper, a carriage): use `Motion` from
  `src/core/motion.ts`. The model calls `motion.go(target, duration)`; the view reads
  `motion.at()` every frame. Slow motion and pause then just work.
- **Signals.** `boolSignal(sim, name)` / `numSignal(sim, name)` from `src/core/signal.ts`.
- **Electricity.** Build real circuits with `Circuit` (`src/core/circuit.ts`):
  `battery`, `resistor`, `coil`, `lamp`, `switch`, earth as `c.gnd`. Currents are
  solved, not drawn. Relays and sounders are parts built on it.
- **Serial lines.** Start-stop framing is `src/core/serial.ts` (`serialLink`,
  `SerialTx`, `SerialRx`, `FORMATS.model33`…). Don't write another.
- **Codes.** `src/codes/` (Morse, ITA2, ASCII, …). Don't write another table.
- **Carrying by hand.** `travelTime(km, 'foot')` from `src/core/carry.ts` for how long
  a messenger takes; schedule the arrival with `sim.after`.
- **Wire lens.** Declare tracks and write to them as things happen:
  ```ts
  ctx.wire.span = sec(6);                       // how much time the lens shows across
  const line = ctx.wire.track({ id: 'line', label: 'Line current', kind: 'digital', high: 'mark', low: 'space' });
  line.bind(lineSignal);                         // follows the signal
  line.mark(t0, t1, '·', 0);                     // a dot under the trace (layer 0)
  line.mark(t0, t1, 'W', 1);                     // the decoded letter (layer 1)
  const tcp = ctx.wire.sequence({ id: 'tcp', label: 'TCP', lanes: ['Client', 'Router', 'Server'] });
  tcp.send({ t0, t1, from: 'Client', to: 'Server', label: 'SYN seq=0' });
  const http = ctx.wire.bytes({ id: 'http', label: 'HTTP' });  http.push('GET / HTTP/1.0\r\n', 'tx');
  ```
- **Paper lens.** One row per step, every part's state in a column:
  ```ts
  ctx.paper.define('Key events', [{ key: 'key', label: 'Key' }, { key: 'i', label: 'Line mA' }, …]);
  ctx.paper.row({ key: 'down', i: 23.4, relay: 'closed', sounder: 'click' });
  ```
  Rows are what the desk-check mode asks people to predict, so make the columns the
  real state an engineer would track. Use `predict: false` for columns like notes.

### 3.2 The message (spec 1.5, 2.2b) — every station carries it

There is ONE message, outside every station, in `ctx.courier`. Never keep your own
copy of the text. As your machine works, move it forward:

```ts
const ch = courier.peek();                 // next character still to send (null when all sent)
courier.advance();                         // that character has gone out from here
courier.receive('W');                      // the far end decoded a 'W' (may differ from what was sent!)
courier.record('encode', 'person', 'the operator', '.-- .... .- -');   // repeated calls update one entry
courier.record('deliver', 'person', 'a messenger boy', 'telegram form');
courier.reply('Received. Coming Tuesday.');  // the reply becomes the current message
```

- `adapter.does` says, for each of the ten steps, whether the **machine** does it, a
  **person** does it, or it doesn't happen here (**none**). Be honest: on the
  telegraph a person encodes and decodes; the wire carries.
- Every step done by a person is **shown as a person doing it**, timed realistically
  (`ctx.people` in the view; times in the model).
- `adapter.encode/decode` use the real code; lossy where the real code was (Morse
  has no lowercase: the far end receives capitals).
- `adapter.carry({ maxChars })` is **auto-carry**: an auto-operator works your
  machine as it really works (real speeds) to move the message forward. Learn demos
  and the end-to-end test use it. It must go through your real model (press the
  real key, step the real selector), never shortcut to the answer.
- **Switching keeps the place.** If someone sent half on another machine,
  `courier.peek()` gives you the next character. Pick up from there.
- Side stations (`sideStation: true`) show the message but don't carry it.
- **Replies.** The reply is a new message from the recipient back to the writer.
  Write it only once the whole message has arrived and been understood:
  `courier.reply(text)`; it becomes the current message, to be carried back on any
  machine. Auto-carry does not reply on its own unless a mission needs it (the
  person can reply from the Message panel once the message reaches `understand`).
  A station that starts a fresh message of its own (an answer sent by letter, a
  notice set in type) uses `courier.write(text, { from, to, who })`.

### 3.3 The view

`view(ctx, model)` gets the model context plus `stage`, `audio`, `people`, `hud`.
It builds 3D into `stage.root` and returns `{ frame(dt), dispose() }`.

- **Units are metres.** The table top is y = 0, x to the right, z toward you.
  Real sizes: a telegraph key is about 0.15 m long. A huge machine (ENIAC) is a
  scale model on the table, and the Then panel says so.
- **Look:** low-poly, clean, made from three.js primitives; use the shared
  materials (`mat('brass')`, `mat('walnut')`, `mat('enamel-black')`, `mat('paper')`…
  in `src/parts/materials.ts`). Add a material there if you need a new one.
- **Pose from the model every frame** in `frame()`: read `motion.at()`, signal
  values, part state. Never animate with your own timers; the clock is the sim's.
- **Use it:** `stage.interact(obj, { onDown, onUp, onClick, onDrag, onHover })` for
  pointer; `stage.keys.on(' ', { down, up })` for keyboard. Every control a person
  used should be operable on the 3D model itself, with a keyboard shortcut where it
  helps (space for a telegraph key).
- **Inside:** set `obj.userData.casing = true` on covers and cases (they turn
  see-through in the Inside lens); call `stage.tagPart(obj, 'relay', () => state)` on
  every library part so clicking it in Inside shows its rule card and live state.
  For a thing only your Bench has (M4's water clock), pass its own card:
  `stage.tagPart(obj, 'water-clock', stateFn, { name: 'Water clock', rule: '…' })`.
  Use `stage.onMode(m => …)` to show flows only in Inside (current as moving dots,
  fields, bits). Colours for flows: `FLOW.current`, `FLOW.signal`, `FLOW.mark`… in
  `materials.ts`.
- **Labels:** `stage.label(obj, 'Relay', { inside: true })` (inside-only labels are
  hidden in Use).
- **Camera:** `stage.addView('The relay', { position, target })` for the parts worth
  a close look; `stage.setView(name, false)` for the starting view; `stage.frame(obj)`
  computes a view that fits an object.
- **Surfaces:** `stage.surface({ width, height })` gives a canvas on a plane, for
  paper tape, a printed page, a CRT, a chalkboard; draw on `ctx` then `update()`.
- **HUD:** `hud.panel({ title, corner })`, `hud.readout(panel, label)`, `hud.button`,
  `hud.toast`. Keep it small; settings belong in the Code lens.
- **Sound:** `audio.play('click')`, `audio.tone(hz, s)`, `audio.startTone(hz)`. For your
  own Web Audio nodes (a voice, modem tones), use `audio.context()` and connect to
  `audio.output()`, never to the destination, so the shared mute and limiter apply.
  `ctx.clock.running` and `ctx.clock.speed` tell a view the time controls' state
  (play live sound only at speed 1).
- **People:** `people.figure({ name: 'the clerk', role: 'clerk', position })` then
  `fig.do('write')`, `fig.walkTo(x, z, duration)`, `fig.face(yaw)`, `fig.setSeated(true)`,
  `fig.do('key', { drive: () => model.keyDown ? 1 : 0 })` (the hand follows the
  machine), `fig.reach(() => handleWorldPos, 'right')` (a hand ON a control, by arm
  IK); `people.journey({ from, to, km, by, departsAt, arrivesAt })` shows a carry over
  distance. Scale: at scale 1 a figure is a 0.30 m figurine (shoulders about 0.17 m
  when seated, arm about 0.12 m), beside full-size machines, so its hand can only
  reach controls within that range; use `scale` (5.7 = a real person) when a person
  must really work a full-size control, or show them beside it as a figurine and say so.
- **User input on the sim clock:** a view may schedule what the person did onto the
  sim at the instant it happened (`sim.at(t, () => model.press(...))`), so fast typing
  between frames keeps its real spacing; the model still does all the work. The
  keyboard part's `InputClock` (`src/parts/keyboard/`) does this for key events.
- **Versions** glow: name the objects a version changes (`obj.name = 'sounder'`) and
  list them in `versions: { v2: { glow: ['sounder'] } }`.
- **three.js gotchas:** an `InstancedMesh` whose instances move must set
  `frustumCulled = false` or it vanishes when its first bounds leave the view;
  never share a material you mutate per object (use `mat()` for shared looks and
  your own material when you change its colour or emissive).
- **Cleanup:** on every version switch and reset the shell rebuilds the model and
  view, and the stage itself removes everything under `stage.root` and every
  `interact`, `keys.on`, `onFrame` and `onMode` registration. Your `dispose()` only
  needs to stop what the stage doesn't know about (a running `startTone`, a DOM
  listener you added to `window`).

### 3.4 The Code lens

Programmable machines show the program (cards, plugboard, switches, assembly) and
the machine stepping through it. Machines that aren't programmable show **how
they're configured** (`kind: 'configuration'`): this is where settings live
(line length, words per minute, Morse variant).

Use the shared controls in `src/ui/controls.ts`; don't build your own:
`section`, `field`, `slider`, `select`, `toggle`, `segmented`, `numberInput` for
settings; `codeEditor` (line numbers, `highlight(line)` for the line the machine is
on, `mark(line, msg)` for errors) for assembly, FORTRAN, C, HTML, PostScript,
Lovelace's table; `bitGrid` (looks: `hole`, `lamp`, `bit`; `highlightRow`) for
punched cards, loom cards, tape, memory words, EPROM bits, core planes. The dev
bench `#/bench/_test` shows them all in its Code lens. For anything else, build
from `h()` in `src/ui/dom.ts` and the shared classes (`btn`, `seg-group`/`seg`,
`label`, `mono`).

### 3.5 Missions (spec 2.6, `src/contracts/mission.ts`)

```ts
export const telegramMission: MissionDef<TelegraphModel> = {
  id: 'telegram',
  version: 'v2',
  setup: (thread) => { thread.setPlaces({ you: 'Washington', friend: 'Baltimore' }); thread.write('…30 words…'); },
  start: ({ sim }) => { sim.clockStart = 16.25; },
  goals: [
    { text: 'Key the whole telegram', done: (c) => c.courier.allSent },
    { text: 'It reaches Baltimore before the 5:00 train', done: (c) => … },
  ],
  wall: { text: (c) => `You keyed 30 words in ${…} minutes. One wire, one operator at each end…` },
  next: 'a3',
};
```

Goals are checked from state only (message, sim, `model.state()`). The wall shows
numbers from the run. Every mission must be finishable with the machine as it was.

### 3.6 Tests: the Done-when list

Every box in your station's **Done when** list becomes a test where it can be
checked headless:

```ts
import { mountHeadless } from '../../testing/harness';
import station from './index';
const b = mountHeadless(station, { version: 'v2', message: 'WHAT HATH GOD WROUGHT' });
b.model.adapter.carry!();
b.sim.runToIdle();            // or b.sim.runFor(sec(30))
expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
```

Also test: the adapter round-trips text through the real code; auto-carry picks up
mid-message (`mountHeadless(station, { thread })` sharing a thread); the mission
completes (`b.mission('telegram')`, `run.check()`). To run a mission's setup before
the model is built, as the shell does, pass `mountHeadless(station, { mission: 'telegram' })`.
Don't spread the result (`{ ...b }` freezes its `message` getter); read `b.message`.

Small view helpers worth knowing: `stage.label(...)` returns `{ el, object, set, setVisible, dispose }`;
a station's own card wins over the library's text: `stage.tagPart(obj, 'gear', state, { name, rule })`;
`code.kind` may be a function of the version (`(v) => v === 'v3' ? 'program' : 'configuration'`);
`code.mount` may return `{ update, dispose }` and `update()` runs every frame while the Code tab is open;
`speeds.versions` gives a version its own presets and starting speed (`{ v4: { presets: [1e-6, 1e-5, 1e-3], initial: 1e-5 } }`).
Machines that write a Paper row or Wire sample every cycle are fine: the recorders trim in batches.

## 4. Accuracy (rule 2.5.1)

Real mechanisms, real timings, real codes, real word sizes, real speeds. Where you
simplify, say exactly what and why in `then.simplifications`. List your sources in
`then.sources` (books, papers, museum pages). Nothing invented to fill a gap: if you
can't find it, say so in your report.

## 5. Parts: born at one Bench, the same object everywhere (spec 1.3, 2.3)

A part lives in `src/parts/<id>/`: `model.ts` (its rule, headless, on the core),
`view.ts` (its look and its Inside view), `index.ts`, and `spec.ts` with its
`PartSpec` (unless `src/parts/registry.ts` already lists it). `bornAt` is where the
part was born in history (spec 1.3), even if your package builds it earlier: the
dial is born at B3 though A5's Telex uses it first. If your station is where a carried part is born (relay at
A2, paper tape at A5, the keyboard at A3b, the Model 33 at A7…), build it there and
make it reusable: options for size and variants, no station-specific logic inside.
Later stations import it. Never copy a part into a station folder.

## 6. Done means

- `src/stations/conformance.test.ts` passes for your station. It runs automatically
  over every built station: id matches folder, every version mounts headless, the
  adapter's `does` covers all ten steps, encode/decode is stable, auto-carry moves
  the message and leaves a trail entry, missions point at real stations and
  versions, and `then.sources` isn't empty.
- Every Done-when box in the spec for your station is true (tested where possible).
- All six lenses mean something: Use and Inside on the stage, Wire, Code (program
  or configuration), Paper, Then (with simplifications and sources).
- The adapter carries the message for real, with `does` honest, and auto-carry works
  from mid-message.
- Every version listed in the spec works, and glows what it changed.
- The mission can be finished, and its wall shows numbers from the run.
- `npx tsc --noEmit -p .` is clean, your tests pass, and your screenshots show the
  machine clearly with no console errors.

## 7. Rules (spec 7.5)

- Stay inside your package's folders. Contracts change only through the lead.
- Every carried part is the one object from the parts library, never a local copy.
- No new npm dependencies without asking the lead.
- Don't commit or push. No author lines in anything.
- Report once, when your whole package is done: what you built, each Done-when box
  and whether it passes, every simplification, and anything you needed from the
  harness that wasn't there.

## 8. Time controls from a view

`ctx.clock.running` and `ctx.clock.speed` read the time bar; `ctx.clock.setSpeed(1e-6)`
and `ctx.clock.setRunning(false)` change it for the person (a "watch it slowly" button).
Below 1/100× the time bar shows microseconds, and slow speeds read as "1 µs/s", "10 ms/s".

## 9. Small APIs added along the way

- `stage.interact(obj, { onMove(e) })`: every pointer move over the object while not pressed
  (which hub of a plugboard is under the pointer).
- `courier.place(personId?)`: where a person is on the thread (the recipient by default), so a
  model can address the message to the friend's city, street or host without a mission passing it in.
- `circuit.addComponent(c)`: add your own `Component` subclass (a nonlinear device stamps a linear
  stand-in fitted to the last solved voltages and re-solves until it settles; see `src/parts/tube/`).
- `stage.interact(obj, { card: false, onClick })`: a click there is the machine's own (aiming a light
  gun at the scope, pressing a key) and doesn't also open the part card in Inside.
- `figure.attach(obj, 'right-hand')`: a hand holds one thing. While your object there is visible, the
  figure's own pen, blade or letter stays hidden, so the person can hold the station's real tool.
- Model 33 keyboard: SHIFT with `, - . /` types `< = > ?` (the bit-paired rule), so `strokesFor()`
  and `bindModel33Keys()` type every printing ASCII character the Model 33 has.
- `stage.keys.on('*', { down, ctrl: true })`: also get keys typed with Ctrl held (`e.ctrlKey`), for a
  terminal's ^D, ^C, ^U, ^S. Handlers without `ctrl: true` never see a Ctrl key; Ctrl+R and Ctrl+Shift
  keys always stay the browser's.
- Glass terminals (VT05, VT52, VT100) are exported from `src/systems/terminal` beside the Model 33 and
  take the same `TerminalPort`; see the header of `src/systems/terminal/glass/index.ts`.
- `sim.runUntilTrue(pred, { maxTime })`: `maxTime` is an **absolute** sim time. To bound it from now,
  pass `{ within: sec(30) }`.
- TCP/IP (H4) and UUCP (H6) are exported from `src/systems/net` too (also `systems/net/tcpip`):
  `IpNode`, `IpGateway`, `Tcp`, `Udp`, `UucpSystem`, `UucpCall`; see `src/systems/net/README.md`.
- The time bar reads speeds below 1 µs/s as ns/s ("10 ns/s").
- Punched cards: `hollerithFormat({ rows, cols, lengthMm, widthMm, pitchMm, marginMm: { left, top }, holeMm, name })`
  (defaults: Hollerith's own 1890 card, 6⅝ × 3¼ in, 12 × 24 quarter-inch places); card faces print text with
  `FaceOptions.text` (IBM cards: one character over each column, as a printing keypunch did; others: ink);
  `CardReader.remaining` (cards of the run not yet read) and `read()` moves the card itself (`spec.travelUs`).
- A five-unit teleprinter line (ITA2 or US TTY start-stop on `core/serial`, a typist's pace, printing at the far
  end, Wire tracks): `new TeleprinterLine(sim, courier, opts)` from `src/parts/office`. Don't write another.
- Relays: the `'telephone'` style is the Bell System flat (E/R) relay; its sourced times and windings are in
  `TELEPHONE_RELAY.source` (`src/parts/relay`).
- CRT part: `face.plotted.on(p => …)` for every spot; `face.forEachGlowing(fn)`; phosphor presets `'P1' | 'P4' |
  'P7' | 'P14' | 'P31'` (flash and afterglow colours, JEDEC persistence; `src/parts/crt/phosphor.ts`); view options
  `phosphor`, `spotSize` (face units), `glowSize`, `flashUs`; helpers `uvToFace`, `faceToCanvas`, `faceToWorld`,
  `worldToFace`, `faceNormal`. The painter handles thousands of spots a frame: don't paint a face yourself.
- Keyboard part: open registries `defineLayout(id, make)`, `layoutIds()`, `defineKeyboardLook(style, look)`; a key two
  rows high (`KeyDef.h`); `layout('vt100' | 'vt52' | 'vt05' | 'alto' | 'star' | 'model-33' | …)`; `InputClock` keeps
  typing order (`gap` option); `bindCtrlKeys(stage, fn)` for Ctrl+letter. `bindModel33Keys`, `bindGlassKeys` and
  `bindTerminalKeys` all type Ctrl keys (^D, ^C, ^U, ^S/^Q) unless `ctrl: false`.
- Glyphs part: `BENCH_ROM` has the VT100's full special-graphics set and £; `VT52_ROM`; `rasterRomScreen` draws bold,
  underline, blink, reverse and a cursor.
- CPU runner (optional, for cycle-level and microcoded machines): `Executed.endsInstruction` (false: more cycles
  follow; one Paper row per instruction), `Preview.continues` (no breakpoint stop mid-instruction),
  `Machine.execute(preview?)`, `Executed.steps` (ROS or machine cycles, onto the `CycleRecord`),
  `CycleRecord.waitUs` (a blocked instruction's wait; its own time starts at `t0 + waitUs`), `runner.rowLimit`,
  `runner.sheets`.
- Model 33: `readerControl: 'host'` holds each tape row until the host calls `port.readerAdvance?.()` (the PDP-8's
  KRB); `newline: 'cr' | 'crlf'` on `bindModel33Keys`, `Typist` and `strokesFor`.
- `src/codes` also has IBM's six-bit BCD (`IBM_BCD`, `ibmBcdCodec`), the UNIVAC tape code (`univacCodec`) and the
  305 RAMAC code (`ramacCodec`), all in `CODECS`.
- `stage.addView(name, { position, target, minDistance: 0.03 })`: how close the camera may come in that view (default
  0.15 m), for a close-up of a 3 cm chip.
- The byte (carried part, F4 → J1, H4): `src/parts/byte` — `bytesAt`, `wordAt(mem, at, { size, endian })`,
  `buildByteStripView(stage, { source, count, … })` tagged 'byte'. Show memory as bytes with it, not your own strip.
- Intel chips (J1–J3): `I4004`, `I8008`, `I8080` and `assembleIntel` in `src/systems/cpu/machines/`; the Altair's
  88-SIO serial board on a Model 33: `Sio88` in `src/systems/terminal/sio88.ts`.
- One CPU runner for every machine (`CpuRunner`). For fast machines (hundreds of thousands of instructions a second):
  `{ ahead: ms(2), lean: true, stepName: 'instruction' }` runs the machine ahead of the clock between events (output that
  touches the outside still happens at its exact time) and builds records only when a Paper row or `cycle` listener wants
  them; wait loops are skipped while running ahead. The machine's optional hooks: `execTime` (its own time),
  `touchesOutside(preview)`, `peekNext()`, `lean`, `stateInto`/`repeated` (wait loops). See `src/systems/cpu/README.md`.
- Flip-flops: `createFlipFlop(sim, { solve: false })` works by rule with the same interface and timings (thousands of
  them, as ENIAC's rings); `createFlipFlop(sim, { face: 'transistor' })` is the transistor pair; all share `FlipFlopBit`.
  A register of them: `new FlipFlopRegister(…)` (`clear`, `setDigits`, `load`, `value`; digits listed as `opened` are
  real triodes) and `buildRegisterView(stage, reg, { open })`. A core stack can read through one: `CoreStack.buffer`.
- `TeleprinterLine` options for a station's own trail words: `carrier`, `encoded(form)`, `decoded(text)`.
- Keypunches: `layout('ibm-026' | 'ibm-026-fortran' | 'ibm-029')` with their looks (IBM's key numbers, NUM/ALPH shift,
  program-unit keys, `PROGRAM_CARD_CODES`, `IBM_026_SPEEDS`); a key's own colour: `KeyDef.colors`.
- Plugboards: `new PanelLayout(name, groups, { canConnect: (a, b) => true | false | 'why' })` refuses cables a real
  machine couldn't take (the editors say why); `buildPlugboardView(…, { upright: true })` stands the board up.
- Telephones: the Western Electric 500 desk set (1949) and its one-piece handset: `buildDeskSetView(stage, set, { dial })`
  and `buildHandsetView()` from `src/parts/telephone` (the candlestick set is still `buildTelephoneView`).
- Ethernet broadcasts: `net.broadcastHeard` (one hop record per station that heard it) and
  `traceHops(…, { broadcasts: true })`.
- `stage.label(obj, text, { occlude: true })`: the label hides while its anchor is behind something solid.
- Unix (`src/systems/unix`, README there): `new UnixSystem(sim, { hostname, edition, users, lines, packages })`,
  `unix.attach(line, port)`, packages, `defineSyscall`, `defineCFunction`, `FileOps` kinds, `FileSystem` mounts; SCCS
  (`sccsPackage`). Networking for it is `src/systems/unix/net` (header of its `index.ts`): `new UnixInet(unix, { node,
  hosts?, resolvConf? })` joins a machine to an `IpNode` with sockets, ptys, `/etc/hosts`; `inet.start(['rlogind',
  'httpd -v 1.0'])`; C functions `socket bind listen accept connect …`; `fetchUrl`, `parseHtml` for the Web.
- Screenshots: in headless Chrome the first `--drag` may dolly the camera; take drag coordinates from a shot that
  already had one drag.

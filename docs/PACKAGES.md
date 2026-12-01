# Work packages

The lead's plan for splitting the build across agents (spec Part 4 and 7.2).
At Tabor's request the phases run as a rolling pipeline rather than stopping at
each gate: a package starts as soon as the parts it needs exist, and each one
is reviewed by the lead when it reports.

## Pipeline status

**All 66 stations are built.** Final checks (lead), all passing: `npx tsc --noEmit -p .` clean; `npm test`
176 files, 2,312 tests; `node scripts/status.mjs` 66 of 66 with conformance and Done-when tests, and the
end-to-end message across every station; `node scripts/carried.mjs` every carried part tagged where spec 1.3
says; `node scripts/gate1.mjs`; `node scripts/smoke.mjs` all 137 Reading links (every station and version)
open in a browser with no errors, six lenses and the five things; `npm run build` a 6.2 MB static site that
runs from a sub-path.

| Package | Stations | State |
| --- | --- | --- |
| Harness | core, thread, shell, lenses, Reading, Map, Learn, codes, audio, people | done (Gate 1 passes) |
| A2 | the telegraph, + battery, key, line, relay, sounder, register | **done**, reviewed: the reference station |
| M-a | M1, M2, M3 (+ parts/writing, codes/cuneiform) | **done**, reviewed |
| M-b | M4, M5, M6 (+ parts/abacus, parts/press) | **done**, reviewed |
| M-c | M7, M8 (+ parts/gear, parts/slide-rule) | **done**, reviewed |
| A-a | A1, A3 (+ parts/semaphore, typewheel, ratchet) | **done**, reviewed (agent stalled after finishing) |
| A-b | A3b, A5 (+ parts/keyboard, carriage, paper-tape, dial) | **done**, reviewed |
| A-c | A4, A6 (+ parts/distributor) | **done**, reviewed (agent stalled after finishing) |
| A-d | A7 Model 33 (+ systems/terminal) | **done**, reviewed: Branch A complete |
| B-a | B1, B2 (+ parts/telephone, switchboard) | **done**, reviewed |
| B-b | B3, B4 (+ parts/selector, crossbar) | **done**, reviewed: Branch B complete |
| D-a | D1, D1b, D2, D3 (+ parts/logic, breadboard) | **done**, reviewed (the relay reused as one object) |
| D-b | D4, D5 (+ parts/tube, flip-flop; relay view upgrade: contact sets, telephone style, slow release) | **done**, reviewed |
| P-1 | people polish: write with drive, kneel, cut, phone, ground seats, headset, attach | **done**, reviewed |
| C-a | C1, C2 (+ parts/punched-card) | **done**, reviewed (Note G exactly as printed; a gear-part bug found and fixed) |
| E-a | E1, E2 (+ systems/cpu, parts/crt, parts/memory) | **done**, reviewed (an exact Baby: Kilburn's program in 2,097,157 instructions) |
| H-a | H1, H2, H3 (+ systems/net) | **done**, reviewed (Ethernet's load curve matches Shoch and Hupp 1980) |
| I-x | I3, I6 (+ parts/mouse, parts/glyphs, systems/postscript) | **done**, reviewed |
| C-b | C3, C4 (+ parts/plugboard, born at C3 v3: the 1906 wiring panel) | **done**, reviewed: Branch C complete |
| D-c | D6 Colossus, D7 ENIAC | **done**, reviewed: Branch D complete (found a flip-flop bug: `initial: 1` came up 0; fixed by the lead, the conducting tube now goes in first) |
| E-b | E3, E4 (+ parts/transistor, transistor face in parts/logic, parts/tape-drive and parts/disk-drive) | **done**, reviewed: Branch E complete (time bar now reads ns/s) |
| F-a | F1, F2 (+ parts/front-panel; the PDP-8 in systems/cpu) | **done**, reviewed (front panel ready for the Altair: `style: 'altair'`, two-way keys, LED lamps; PDP-8 cycle-level, PAL III) |
| F-b | F3, F4 (+ IBM 704 and S/360 machines, parts/line-printer) | **done**, reviewed (a real 1957 FORTRAN subset compiler on the 704; the byte part's folder to be lifted from F4 by J-a) |
| G-a | G1, G2 (G2: an original orbit demo, not a Spacewar! recreation) | **done**, reviewed (+ parts/light-pen, PDP-1 and its assembler in systems/cpu; `interact({ card: false })` added after its report) |
| G-b | G3, G4 (+ systems/timeshare) | **done**, reviewed (Model 33 `< = > ?` fixed in the keyboard part after its report; shot.mjs `--after`, `\n` in `--keys`) |
| G-c | G5, G6 (+ systems/unix: kernel, fds, pipes, tree FS, ttys, shells, commands, a C subset and cc; README first, for H7/H9/I5/Z) | **done**, reviewed: Branch G complete (five editions with their own words and schedulers; SCCS byte for byte as the 1977 manual, PWB 1.0's messages; the 4.3bsd edition left for Z to check) |
| H-b | H4, H5, H6 (+ TCP/IP and UUCP in systems/net, parts/modem) | **done**, reviewed (TCP/IP and UUCP now exported from systems/net; `runUntilTrue({ within })` added) |
| I-a | I1 VT100, I2 Sketchpad (+ glass terminals in systems/terminal; light pen from G-a) | **done**, reviewed (glass terminals exported from systems/terminal and in its README; stage keys `ctrl: true` added after its report) |
| K-5 Machines | systems/cpu runner for cycle-level machines (`Executed.endsInstruction`, `Preview.continues`, `execute(preview)`), then the PDP-8 drops its cached wait-loop plan and the runner writes its Paper rows; the Model 33 reader under program control (`readerControl: 'host'`, `port.readerAdvance()`) for the PDP-8 (the handbook's START position); a Model 33 RETURN-only newline option (half-duplex CTSS); `CycleRecord.waitUs` (a blocked instruction's wait no longer charged to the next one's t0) and a per-instruction step count in `Executed`/`CycleRecord` (F4's Model 30 keeps `lastSteps` itself); one IBM 6-bit BCD table in `src/codes` (G3's `bcd.ts` and `machines/ibm704-bcd.ts` are two copies); the UNIVAC tape code and the 305 RAMAC code re-exported from `src/codes` and in `CODECS` | **done**, reviewed (PDP-8 rows and timings bit-identical; KRB advances the reader as F-85 says; one BCD table checked against the CTSS guide) |
| K-6 Parts | flip-flop: a rule mode with the same interface (`solve: false`, for Colossus's millions of counts) and a `face: 'transistor'` option (one flip-flop object across technologies, E3); plugboard: `canConnect(a, b)` and a vertical panel with its own drag plane (D7's ENIAC panels); telephone: a 500-type desk set and one-piece handset view (H5 drew its own); net: hop records for broadcast frames (H4 draws ARP from `burstEnded`); stage labels: optional occlusion (`label(…, { occlude: true })`) so labels behind machines hide | **done**, reviewed (D7 about 20× faster with rule rings, the opened decade still real triodes; D6 keeps its per-pass counting; ETHERNET_1973 raised to a full Pup from the sources; the plugboard hover tag fixed by the lead) |
| J-a | J1, J2, J3 (+ 4004, 8008, 8080 and an 8080 assembler in systems/cpu; the Altair layout on parts/front-panel; the 88-SIO to systems/terminal) | **done**, reviewed: Branch J complete (+ parts/byte lifted from F4; an Intel assembler; the 88-SIO; its fast runner since merged into CpuRunner by K-8; views may set `minDistance` for close-ups) |
| K-8 One CPU runner | fold ChipRunner's run-ahead, wait-loop skipping and lean records into CpuRunner as options (defaults unchanged), move J1–J3 onto it, prove every trace identical (K-5's capture harness); G2's PDP-1 faster than 1× if run-ahead allows; F1's Paper "core changed" fix | **done**, reviewed (28 of 29 captured scenarios bit-identical, the 29th exposing a ChipRunner counting bug; G2 now runs at 10×; CONT after a breakpoint; the lead added the sim's no-listener fast path and fixed J3's headless tracing) |
| I-b | I4 Alto and Star (on parts/glyphs' Bitmap and bitblt, parts/mouse, systems/net Ethernet), N (the stack today) | **done**, reviewed (+ the Alto's BITBLT in parts/glyphs, now exported; Alto and Star mice and keyboards; Learn says "nothing to finish" on side stations with no mission) |
| H-c1 | H8 DNS (+ DNS messages, name servers, an iterative resolver with a cache, HOSTS.TXT in systems/net) | **done**, reviewed (the real 1987 roots; a 4.3BSD stub resolver and a recursive named; DNS exported from systems/net; its SMTP in h8/mail.ts to be lifted if Z needs mail over TCP) |
| K-7 Final polish | carried parts the check (`node scripts/carried.mjs`) finds untagged: the flip-flop at E2 (a memory buffer register of flip-flops on the core version, as Whirlwind had), anything left after K-3–K-6; E3's `TelegramLine` and D7's `TeletypeLine` onto `parts/office`'s `TeleprinterLine` (timings pinned first, as K-3 did); IBM 026/029 keypunch layouts in the keyboard registry and F3's keypunch onto them; E3's Then: the winding is "400 Ω, a Bell System value, on the bench's own 24 V"; CONT after a runner breakpoint; then the whole-thing checks of spec Part 6 | **done**, reviewed (E2's core reads through Whirlwind's 16-digit flip-flop buffer register, per Papian 1953; E3 and D7 onto the shared teleprinter line, traces pinned; the IBM 026/029 keyboards from IBM's manuals, F3 on the 026 with its manual's timings; `carried.mjs` passes) |
| H-c2 | H7 sockets (4.2BSD sockets and rlogin on systems/unix over H4's TCP), H9 Web (HTTP/0.9 in v1, HTTP/1.0 and images in v2; DNS through H8) | **done**, reviewed: Branch H complete (systems/unix/net; the 2048-byte socket buffers checked against 4.2BSD's tcp_usrreq.c; the Reading's 1991 request corrected to `GET /page`) |
| Z-a1 | I5 Sun (+ systems/windows: a window system on parts/glyphs' Bitmap; NFS v2 over Sun RPC/UDP in systems/unix/nfs) | **done**, reviewed: Branch I complete (+ systems/sun, the optical mouse; the Reading's Sun dates corrected; the Wire lens's labels kept apart, by the lead) |
| Z-a2 | Z the 1986 lab (VAX-11/780 on 4.3BSD, five VT100s, make and lpr packages, the race bug in the Paper lens, UUCP at night; SCCS from G6 and the Sun from Z-a1 connected last) | **done**, reviewed, except the Sun (a stand-in until Z-a1 finishes; 4.3BSD's words checked against TUHS; SMTP lifted to systems/net; the VAX one speed, 1.0 µs, set by the lead) |
| Z-b | connect I5's Sun to the lab (swap Z's stand-in for `SunWorkstation` and its view; the Sun's own mouse); the lab's sendmail over `systems/unix/net` sockets instead of its own calls | **done**, reviewed: all 66 stations complete (the VAX speaks SMTP to the Sun over a 4.3BSD socket; Sun speeds set against the VAX's 1 µs by the lead) |
| K-3 Part fixes | punched-card: HOLLERITH_1890 to Hollerith's own 3¼ × 6⅝ in (1894), hollerithFormat pitch and margins, CardView face text, CardReader cards-remaining; CardReader.read() advances `travel` (F3 drops its hand-advance); IBM 026/029 keypunch layouts once K-4 opens the layout registry; D2 and D3 onto the relay's contactSets and telephone style; one shared teleprinter line for D4 and D5 (and any copy in A4, A5, G1); M1 one flint (the person holds the station's real blade: the people part's new "a hand holds one thing" rule) | **done**, reviewed (found and fixed: census-card holes never showed, cut with a 6%-alpha fill; relay times and windings now sourced; D4/D5 timings pinned identical; the keypunch layouts left for K-7) |
| K-4 Screens and keys | crt part: spot size in face units, phosphor presets (P1, P4, P7, P14: flash and afterglow colours), a `plotted` emitter on `CrtFace`, `uvToFace`/`faceToCanvas`; then G1 and G2 drop their repaint workaround, the light pen listens to `plotted` instead of wrapping `plot`; keyboard part: open layout ids and looks (G2's PDP-1 typewriter cast as `'pdp1-soroban'`); interact `card: false` where a station's click is the machine's own (G1 aiming) | **done**, reviewed (G1 kept on P14, its 1958 IBM manual's phosphor; G2 now P7 yellow-green and seated at the typewriter; painter 17–70× faster) |
| K-2 Adopt shared features | M1 cut with the flint; M2 v3 and M3 write with drive and down (M2 scribe on the ground); B2 operator on the telephone-operator role (drop fitHeadset); B1–B3 callers phone; B1 and B2 onto the shared sound throttle; the office sender's Morse word gap fixed to 7 units | **done**, reviewed (B3 also onto the throttle; callers beside a desk set keep `listen`) |
| K-1 Consolidation | shared office sending position (copied in D1–D3), A2's Layer and Sounds helpers into the bench, B2 onto the telephone-operator role; keyboard layout('model-33') corrections from A7 (REPT and BREAK keys, ALT MODE legend, grey keytops, 1963 ↑ and ← on N and O, control legends) then drop A7's extra caps; paper tape TapeReader.stopAfterCurrent(); telephone hook flash (hook.press) and a shared ringing-machine source (copied in B3 and B4); dial pull(d, { catchPlate }) ; gear give/restore, column layout and rule text; office sending position shared (D1–D3); A2 Layer and sound throttle into the bench | **done**, reviewed (behaviour-preserving: screenshots pixel-identical) |

The key decision in every phase is **who builds each shared part or system**, so
that nothing is built twice. A part is built by the package where it is *born*
(spec 1.3), as a reusable library part, and later packages import it.

## Phase 0 — the harness (lead) ✔ done

Core, message thread, parts basics, Bench shell and six lenses, version switcher,
mission engine, Reading, Map, Learn UI, codes, audio, people. Plus **A2** as the
reference station (it births the relay, battery, key, line, sounder, register).
Gate 1: an empty Bench opens from a Reading link; a test message moves through all
ten steps with a dummy adapter; a dummy mission completes (`src/stations/_test`).

## Phase 1a — Branch M (marks by hand)

| Package | Stations | Births (shared) |
| --- | --- | --- |
| M-a | M1 tally, M2 clay & cuneiform, M3 ink & the copied book | `parts/writing/` (stylus, reed, quill, ink pot, surfaces: bone, clay tablet, envelope, papyrus, parchment), cuneiform sign set in `codes/cuneiform.ts` |
| M-b | M4 computus & water clock, M5 abacus & written arithmetic, M6 the press | `parts/abacus/` (counting board, beads), `parts/press/` (type, composing stick) |
| M-c | M7 logs, slide rule, Prony's room; M8 Pascaline, stepped reckoner, binary | `parts/gear/` (digit wheels with carry: reused by C2 Babbage), `parts/slide-rule/` |

People and journeys come from `parts/people` (harness). Every step is a person.

## Phase 1 — Branch A (messages over wire), after A2

| Package | Stations | Births |
| --- | --- | --- |
| A-a | A1 optical telegraph, A3 printing telegraph & ticker | `parts/semaphore/`, `parts/typewheel/` + `parts/ratchet/` (reused by B3) |
| A-b | A3b typewriter, A5 teleprinter & tape, A7 Model 33 | `parts/keyboard/` (QWERTY: typewriter, teleprinter, Model 33, VT100 styles), `parts/paper-tape/` (5- and 8-hole, punch, reader), `systems/terminal/` (Model 33: paper roll, echo, local copy, ASR tape) on `core/serial.ts` |
| A-c | A4 Baudot, A6 ASCII | `parts/distributor/` (synchronous distributor), the ASCII chart view |

A-b is sequential inside (A3b → A5 → A7). A-a and A-c run in parallel with it.

## Phase 2 — Branch B (switching)

| Package | Stations | Births |
| --- | --- | --- |
| B-a | B1 telephone, B2 switchboard | `parts/telephone/` (candlestick, carbon transmitter, receiver; reused by H5), `parts/jack-cord/` |
| B-b | B3 Strowger & dial, B4 crossbar | `parts/dial/` (dial pulses: carried, reused by A5 Telex and H5), `parts/selector/` (two-motion), crossbar grid |

## Phase 3 — Branch D (logic) and C (calculation)

| Package | Stations | Births |
| --- | --- | --- |
| D-a | D1 Boole, D1b Turing, D2 Shannon, D3 relay adder | `parts/logic/` (gate models with relay / tube / transistor / symbol faces; half and full adder), the relay breadboard |
| D-b | D4 relay computers, D5 tubes & flip-flop | `parts/tube/`, `parts/flip-flop/` (carried, reused by E2) |
| D-c | D6 Colossus, D7 ENIAC | ring counters, the Lorenz-style cipher |
| C-a | C1 Jacquard, C2 Babbage | `parts/punched-card/` (Jacquard, Hollerith 1890, IBM 80-column; punch and reader: carried) |
| C-b | C3 Hollerith, C4 plugboards | `parts/plugboard/` (reused by D7's cabling idea) |

## Phase 4 — Branch E (memory and stored program)

| Package | Stations | Births |
| --- | --- | --- |
| E-a | E1 Baby & EDSAC, E2 memories | `systems/cpu/` (stored-program core with the Paper lens per cycle; Baby, EDSAC), `parts/crt/` (Williams tube and vector CRT: reused by G1, G2, I2), `parts/memory/` (delay line, drum, core plane) |
| E-b | E3 transistor & IC, E4 tape & disk | `parts/transistor/`, `parts/magnetic/` (tape and disk drives) |

## Phase 5 — Branches F and J

| Package | Stations | Births |
| --- | --- | --- |
| F-a | F1 front panel, F2 assembler | `parts/front-panel/` (switches and lamps: reused by J3), the F1 12-bit machine in `systems/cpu/`, the assembler |
| F-b | F3 batch & FORTRAN, F4 System/360 | keypunch (uses `parts/punched-card`), a FORTRAN subset, S/360 subset |
| J-a | J1 4004/8008/8080, J2 EPROM, J3 Altair | 8080 in `systems/cpu/` |

## Phase 6 — Branch G (interactive)

| Package | Stations | Births |
| --- | --- | --- |
| G-a | G1 SAGE, G2 Spacewar! | (uses `parts/crt/`) |
| G-b | G3 CTSS, G4 Multics | `systems/timeshare/` (the scheduler: reused by G5 and Z) |
| G-c | G5 Unix, G6 SCCS | `systems/unix/` (the biggest single piece: kernel, shell, commands, ttys) |

## Phase 7 — Branches H and I

| Package | Stations | Births |
| --- | --- | --- |
| H-a | H1 packets, H2 ARPANET, H3 Ethernet | `systems/net/` (links, nodes, frames, routing) |
| H-b | H4 TCP/IP, H5 modems, H6 email & UUCP | TCP/IP in `systems/net/`, FSK modem |
| H-c | H7 sockets | sockets on `systems/unix/` + `systems/net/` |
| I-a | I1 VT100, I2 Sketchpad, I3 mouse | glass terminals in `systems/terminal/`, `parts/glyphs/` (character ROM), `parts/mouse/` |
| I-b | I4 Alto, I5 Sun, I6 fonts | bitmap screen and BitBLT, outline fonts and a PostScript subset |

## Phases 8–9

Z (the 1986 lab, entirely carried parts), H8 DNS, H9 the Web, N (the stack today),
and the end-to-end message test (Part 6): one message from M2 to H9.

## How each package is briefed

Every brief says: read `docs/BUILDING.md` and the spec sections; the stations and
the parts/systems it births (and which earlier ones it must import); the folders it
may write; that it must pass `src/stations/conformance.test.ts`, its Done-when tests,
and screenshots with no console errors; and to report once with each Done-when box.

# The Bench: a playable history of how computing was made

A build document for a simulator of computing history, to be read beside `history-of-computing.md`. It's one web app where every machine from the telegraph to the 1986 Unix lab works for real. You can operate each one, open it up, watch what travels down its wire, program it, and trace it by hand. The machines sit on branches of one tree, the way they really grew, and parts from one machine carry into the next, so you can feel every link.

This isn't new design. It's a history of making things, built so it can be felt rather than read.

**The spine is the Reading:** `history-of-computing.md`, a plain history article from the 1790s to 1986. The app opens on it. You read in order, and every ▶ link in it opens that machine's Bench; a link with a version (`v2`) opens the same machine with that small improvement switched on. The back button returns you to the same paragraph. Everything in this build doc exists to make those links work.

---

## Part 1. What it is

### 1.1 The feeling

You open it on **the Reading** (above) and start at the first paragraph. The second way in is **the Map**: a tree of machines growing from the 1790s at the bottom to 1986 at the top. Branches run side by side (messages over wire, calculation by rules, logic, memory, programming, networks, screens and input) and join where they really joined. Click any machine and you're standing at its **Bench**: the machine on a table in 3D, with its side parts beside it (the batteries, relays, paper tape, card punch).

At every Bench you can:
- **Use it,** the way people did: tap the telegraph key, dial the phone, punch the card, type on the teletype.
- **Open it up** and watch the mechanism move: the relay armature pulling in, the Strowger selector stepping up and around, current through the logic gates, bits circulating in a mercury delay line.
- **Watch the wire:** every pulse that leaves the machine, drawn as a timing diagram as it happens.
- **Program it,** if it's programmable: cards, plugboards, switches, assembly, C.
- **Trace it on paper:** a step-by-step state table you can walk one step at a time, the way the engineers desk-checked.

Five things change from machine to machine, and every Bench shows all five side by side:

| What | The question it answers |
| --- | --- |
| **Input** | How does a person put something in? (key, dial, card, switch, keyboard, light pen, mouse) |
| **Computing** | What does the work, and how? (a person, gears, relays, tubes, transistors, chips) |
| **Medium** | What travels, and how? (current pulses, holes in paper, sound in mercury, packets) |
| **Storage** | Where does it remember? (paper, wheels, cards, delay lines, core, disk) |
| **Output** | What comes out? (clicks, printed tape, punched cards, lights, paper, screen) |

### 1.2 How the branches join

```
NOW   ─────────────── the stack today (shown, not simulated) ───────────────
                                     ▲
1991  ──────────────────────── THE WEB, DNS ──────────────────────────────
                                     ▲
1986  ─────────────────────────── THE 1986 LAB ───────────────────────────
                    ▲                ▲                ▲              ▲
              Sun windows      Unix + SCCS        TCP/IP        VT100
                    │                │                │              │
 SCREENS & INPUT ───┤   INTERACTIVE ─┤    NETWORKS ───┤              │
 Sketchpad, mouse,  │   time-sharing,│    ARPANET,    │              │
 Alto               │   CTSS, Multics│    Ethernet    │              │
                    │                │                │              │
            CHIPS ──┤   PROGRAMMING ─┤                │              │
            transistor, assembler,   │                │              │
            IC, 4004   FORTRAN, batch│                │              │
                    │                │                │              │
           MEMORY & STORED PROGRAM ──┤                │              │
           Baby, EDSAC, core         │                │              │
                    │                │                │              │
           LOGIC ───┤ relay adders, Colossus, ENIAC   │              │
           Boole, Shannon            │                │              │
                    │                │                │              │
 CALCULATION ───────┤                │   SWITCHING ───┤ telephone,   │
 loom, Babbage,     │                │   Strowger     │              │
 Hollerith          │                │                │              │
                    │                │   MESSAGES ────┴──────────────┘
                    │                │   telegraph, Baudot, teletype
1790s ─────────────────────────── the roots ─────────────────────────────
                                     ▲
 MARKS BY HAND: tally, clay, ink, the copied book, computus, abacus,
 the press, log tables, human computers, Pascal and Leibniz
                                     ▲
 tens of thousands of years ago ──── a notch on a bone ─────────────────
```

Everything grows from **marks by hand** (Branch M): people as the first computers, writing and copying one mark at a time. The two big lines that follow are **messages** (telegraph → teletype → networks) and **calculation** (loom → cards → logic → computers). They meet in the early 1960s at **time-sharing**, when the teletype becomes the terminal and the computer becomes the shared center.

### 1.3 Carried parts

Real history reused parts, and so does the simulator. A part built at one Bench is the **same object** when it shows up later, and the Bench says where it came from:

| Part | Born at | Shows up again at |
| --- | --- | --- |
| **Relay** | A2 telegraph (as a repeater) | B3 Strowger exchange, D2 Shannon, D3 relay adder, D4 Zuse, Harvard Mark I |
| **Punched card** | C1 Jacquard loom | C3 Hollerith, C4 plugboard machines, F3 batch jobs |
| **Paper tape** | A5 teleprinter | D6 Colossus, A7 Model 33, F1 program loading |
| **5-bit code** | A4 Baudot | A5 teleprinter, D6 Colossus (the codes it broke) |
| **Start and stop bits** | A5 teleprinter | A7 Model 33, H5 modems, and every serial port since |
| **Teletype (Model 33)** | A7 | G3 CTSS, G5 Unix, as the terminal |
| **Dial pulses** | B3 telephone | H5 modems over the phone line |
| **Flip-flop** | D5 tube logic | E2 registers, every memory after |
| **Magnetic recording** | E2 drum | E4 tape and disk, Z's disks |
| **The message** | everywhere (1.5) | every station; it's the one shared state |
| **The keyboard (QWERTY)** | A3b typewriter | A5 teleprinter, A7 Model 33, I1 VT100, I4 Alto, N |
| **Fonts (glyphs)** | I1 character ROM | I4 bitmap fonts, I6 outlines, N |
| **The byte** | F4 System/360 | J1 8080, H4 TCP's byte numbers, every machine after |

### 1.5 One message, carried through every machine

Everything is unified by **one shared job: a message from one person to another, and the reply.** It isn't a thousand separate systems. There is **one message state**, and every machine is only a different way of doing that job.

The message always moves through the same ten steps:

**write → encode → send → carry → route → hold → deliver → decode → understand → reply**

What changes from machine to machine is **which steps exist, and who does each one**: a person, or the machine.

| Era | Who encodes | What carries it | Who routes it | Where it waits | Who replies |
| --- | --- | --- | --- | --- | --- |
| Marks by hand | the writer's hand: notch, wedge, ink | a messenger, on foot or horse | the messenger | the tablet, the page, the library | a person, by letter |
| Optical telegraph | operator, with a codebook | light, tower to tower | each operator | the codebook page | a person, later |
| Morse | operator's hand | current pulses | relay offices, by hand | the clerk's paper | a person |
| Teleprinter, Telex | the machine, from the keys | 5-unit codes | the dial and the exchange | paper tape (offices stored and forwarded messages by tearing off tape and re-feeding it) | a person |
| Cards and early computers | a keypunch | cards, then tape | a program sorts by recipient | cards, tape, drum | a person |
| Time-sharing and Unix | the terminal, in ASCII | serial lines | the system | a mailbox file on disk | a person, or a script |
| ARPANET, email, UUCP | ASCII | packets | IMPs, then routers; `host!host!user`, then `user@host` | spool queues, disks | a person, or an automatic reply |
| The Web and now | bytes (Unicode) | IP packets | DNS and routers | RAM, then disk on a server | people, scripts, programs |

**Where a machine can't do a step, a person does it, on screen.** In Branch M, people do every step. On the telegraph, a clerk at the far office writes the message down and a messenger boy carries it to the door. On Hollerith's machine, a clerk drops each card into its sorting box. That's the real history: the work moved from people into machines, one step at a time. It's also why the top layer can be carried all the way down: at the bottom, a person was the processor.

**Understanding never moves.** It only works because both ends share the code: the codebook, Morse, Baudot, ASCII, Unicode. Every Bench shows the code both ends are using.

**Switching keeps your place.** The message lives in one state, outside every machine. Start it on the Morse key, send half, switch to the teleprinter, and the rest goes out as 5-unit code; the far end receives one message. Switch to Unix and it's in a mailbox file. A **Clear** button starts a fresh message. A few side machines (Spacewar, Sketchpad, the mouse) don't carry the message; they only show it.

### 1.6 Two modes

- **Overview:** the Reading, the Map and every Bench, free to wander.
- **Learn:** it walks you through in order, one Bench at a time. At each Bench it shows what's there and what each part does, then gives you a **mission**.

**What a mission is:**
1. It's the shared message, done the way people did it then: "get this message to your friend in Baltimore before the evening train," "reach your friend without the operator listening," "have a reply go out while you're asleep."
2. You really have to solve it with the machine as it was. Everything you need is on the Bench and explained; nothing is hidden.
3. It's built so you hit the **wall** that pushed the next invention: too slow, needs a person at both ends, can't be stored, has to be rewired, has to wait. When you hit it, the Bench says what people did about it, and points to the next machine.
4. Finishing a mission opens the next Bench in Learn mode. Nothing is ever locked in Overview.

---

## Part 2. How to build it (for building agents)

### 2.1 The shape

- **One web app,** served as static files. TypeScript, Vite, **Three.js** for the 3D Benches, plain HTML/CSS and `<canvas>` for the panels and diagrams **(assumed; a builder may pick better)**.
- **The Reading** (the home), **one Map**, **one Bench shell**, and **one station module per machine.**
- **Links:** `bench:a2` opens station A2; `bench:a2@v3` opens it with version 3 selected. The Reading is the only place these links are written.
- **A shared simulation core** that every station uses (2.2), and **a shared parts library** (2.3).
- No server logic is needed. Everything runs in the page.

```
/src
  /core        the event clock, signals, the step/run controls, the Paper table recorder
  /thread      the one message state (2.2b): the message, its ten steps, who did each, save and clear
  /learn       Learn mode and the mission engine (2.6)
  /parts       switch, battery, wire, relay, sounder, gate, flip-flop, tape, card, CRT, ...
  /lenses      Use, Inside, Wire, Code, Paper, Then: the six panels every Bench shares
  /reading     renders history-of-computing.md; turns bench: links into Bench openers; remembers your place
  /map         the tree of stations, the branch lines, the joins
  /stations
    /a1-optical-telegraph
    /a2-electric-telegraph
    ...
    /z-1986-lab
```

### 2.2 The simulation core

- **A discrete event clock.** Everything happens as events at exact simulated times (microseconds as integers). There's no frame-rate physics. The 3D view only draws what the simulation says.
- **Deterministic.** The same inputs give the same run every time, so a Paper trace always matches the machine.
- **Time controls on every Bench:** pause, step one event, slow motion (watch a relay close over a second), real speed (a Model 33 really prints 10 characters a second), fast.
- **Signals:** a wire carries a level over time (on/off, or a voltage band). Every part reads and writes signals. The Wire lens just records them.
- **Real numbers.** Real timings, real codes, real word sizes, real speeds, from the sources in each station's Then panel. Where something is simplified, the Then panel says exactly what and why.

### 2.2b The message state (one for the whole app)

One store holds the shared message, outside every station. Stations never own it; they read it and move it forward.

```ts
// [assumed] TypeScript shapes; a builder may refine them, but only the lead changes them
type Step = 'write' | 'encode' | 'send' | 'carry' | 'route' | 'hold'
          | 'deliver' | 'decode' | 'understand' | 'reply';

interface Person { id: string; name: string; place: string }   // e.g. "Ada", "Baltimore"

interface Message {
  id: string;
  from: string; to: string;          // Person ids
  text: string;                      // what the writer meant, in plain text
  replyTo?: string;                  // the message this answers
  step: Step;                        // where it is now
  sent: number;                      // how many characters have gone out so far
  trail: Trail[];                    // every step taken, by which station, by whom
}

interface Trail {
  step: Step; station: string; version?: string;
  by: 'person' | 'machine'; who: string;   // "operator", "clerk", "relay", "the shell"
  form: string;                      // how the message looked here: "-- --- .-. ...", "10101", "MAIL\r\n"
}

interface Thread { people: Person[]; messages: Message[] }    // the whole shared state
```

**Every station supplies one adapter** that says how it does the job:

```ts
interface StationAdapter {
  id: string;
  does: Record<Step, 'machine' | 'person' | 'none'>;  // which steps this machine does itself
  code: string;                                         // the code both ends share: "Morse", "ITA2", "ASCII"
  encode(text: string): Unit[];                         // text into this machine's units (pulses, holes, bits)
  decode(units: Unit[]): string;                        // and back
  carry(thread: Thread, sim: Sim): void;                // moves the message forward, one event at a time
}
```

- **Switching stations** keeps the `Thread`. The new station's adapter picks up at `step` and `sent`.
- **Steps marked `person`** are animated as a figure doing them (the clerk writing, the messenger walking), timed realistically.
- **The trail** is the message's whole history, so you can see every form it took on its way.

### 2.3 The parts library

Every part has three faces: how it **looks** (3D model, low-poly, clean), how it **works** (its rule in the core), and how it **opens up** (its Inside animation). Start with these, and add more as stations need them:

- **Electrical:** battery, switch, key, wire, ground, resistor, lamp, sounder (electromagnet + armature), relay (coil, armature, contacts; pull-in and drop-out times)
- **Mechanical:** gear, ratchet, cam, stepping selector, print hammer, typewheel, paper feed
- **Media:** paper tape (5- and 8-hole), punched card (Hollerith round-hole, IBM 80-column), card reader, tape reader and punch
- **Logic:** AND, OR, NOT, NAND, XOR, half adder, full adder, flip-flop, shift register, counter, clock. Every gate can show itself as relays, tubes, transistors or a symbol.
- **Memory:** mercury delay line, Williams tube, drum, magnetic core plane
- **Display and input:** CRT with a beam, lamp panel, toggle switch panel, light pen, keyboard, mouse

### 2.4 The six lenses (every Bench has the same six)

| Lens | What it shows |
| --- | --- |
| **Use** | The machine as its users met it. Operate it with the real controls. |
| **Inside** | The machine opened up: parts moving, current flowing, gates lighting, bits moving. Click any part to see its own rule. |
| **Wire** | Everything on the medium, live: a timing diagram of each signal, with codes decoded under the pulses. |
| **Code** | How it's programmed, for programmable machines: the cards, plugboard, switches, assembly or source, plus the machine stepping through it. Machines that aren't programmable show how they're configured. |
| **Paper** | A desk-check sheet: one row per step, every part's state in a column. Step the machine and the row fills in, or fill it in yourself and check it against the machine. |
| **Then** | The year, the place, the people, what it replaced, which limit pushed the next machine, and the sources. Short and plain. |

Beside the lenses, every Bench shows the **five changing things** (input, computing, medium, storage, output) as one strip, so you can compare any two Benches at a glance.

### 2.4b Versions: the small improvements

Between the big leaps, people kept improving the same machine: the telegraph register gave way to reading by ear, the dial replaced push buttons, Unix gained pipes and then C. Each of those is a **version** of one Bench, not a new station.

- A **version switcher** (`v1 · v2 · v3`) sits on every Bench that has versions.
- Switching keeps the same machine on the table and changes only what that improvement changed. The changed parts **glow** for a moment, and the Then panel says what changed, who did it, when, and why it mattered.
- All six lenses follow the version: the Wire lens shows the new signal, the Paper lens the new steps.
- Each station lists its versions under **Versions**. Where none are listed, the station has one form.

### 2.5 Rules for every station

1. **Accuracy first.** Mechanisms work the way the real ones did. If a detail is simplified, the Then panel names it. Nothing is invented to fill a gap.
2. **Every station really works.** A message sent arrives decoded, the adder adds, and the program runs.
3. **Carried parts are the same objects** (1.3), not copies with new rules.
4. **Each station is self-contained**: it uses the core and the parts, and never reaches into another station's files.
5. **Each station has its own Done-when list.** It's finished only when every box is true.
6. **Build order** is Part 4. One branch at a time, and stop after each one for Tabor to feel it.
7. **The Reading is the spine.** Every station and every version is reached from a ▶ link in `history-of-computing.md`. A station no link reaches isn't finished.
8. **A version is the same Bench with one change,** never a separate machine.

### 2.6 The mission engine

```ts
interface Mission {
  id: string; station: string; version?: string;
  brief: string;                    // what you're asked to do, in plain words
  start(thread: Thread): void;      // sets up the people and the message
  done(thread: Thread, sim: Sim): boolean;   // the goal, checked from the state only
  wall: string;                     // what you'll run into, shown when you hit it
  next: string;                     // the station it points to
}
```

- A mission's goal is checked from the message state and the simulation, never by a script that pretends.
- Every mission can be finished with the machine as it really was.
- The wall is real: it's a limit of the machine (speed, people needed, no storage, rewiring, waiting), shown with numbers from the run you just did.

---

## Part 3. The stations

Each station has the same blocks: **what it is**, **how it works** step by step, **the five things**, **versions** (where there are any), **the message** (how this machine does the shared job, and who does the steps it can't), **the mission** (and the wall it reveals), **on the bench**, what each lens shows where it matters, **build**, **done when**, and **leads to**.

---

### Branch M — Marks by hand: people as the computers

Before any machine, a person made every mark and did every step. Every Bench in this branch shows a person at work, and the message moves only as fast as a hand writes and a messenger walks.

#### M1 · Tally marks (tens of thousands of years ago)

**What it is.** Bones notched long ago, like the Lebombo and Ishango bones, read by many as tallies: one cut per day or per animal. The first record: a mark that outlasts the moment that made it.

**How it works.**
1. Something happens (a day passes, an animal is counted).
2. Cut one notch.
3. Later, anyone counts the notches.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a hand and a blade | the person | none: carried by hand | the notched bone | notches to count |

**The message:** A count, cut into bone, carried by the person who holds it.

**Mission:** Keep count of the days until the full moon, and hand the bone to someone else to finish. **The wall:** A notch says *how many*, never *of what*.

**On the bench:** a bone, a flint blade, a moon through the days.

**Build:** cut notches with real effort per cut; group them in fives; hand the bone over.

**Done when:**
- [ ] The count on the bone matches the days passed
- [ ] A second person can continue the count from the bone alone

**Leads to:** M2.

---

#### M2 · Clay tokens and cuneiform (from about 8000 BCE; writing about 3200 BCE)

**What it is.** Clay tokens stood for goods. Sealed in clay envelopes, their shapes pressed on the outside, they became signs; around 3200 BCE in Uruk, the signs alone became cuneiform, wedges pressed into wet clay with a reed. The first writing was accounting; later, letters on tablets in clay envelopes traveled by messenger.

**How it works.**
1. A trader shapes tokens: one per measure of grain or sheep.
2. The tokens are sealed in a clay envelope, and each one is pressed on the outside first.
3. Scribes realize the pressed signs alone are enough, and write them on flat tablets.
4. Signs gain number marks and word signs; a letter is written, sealed in an envelope, and carried.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a reed stylus, clay | the scribe | clay, carried by a messenger | the baked tablet | signs to read |

**Versions:** `v1` **tokens in a clay envelope.** `v2` **signs pressed on the outside.** `v3` **cuneiform on tablets.**

**The message:** Written in wedges, sealed in clay, carried on foot or by donkey, opened and read by someone who knows the signs.

**Mission:** Send a letter on a tablet to a trader in another city: *ten sheep owed*. The envelope must arrive unbroken. **The wall:** Days of walking, and only a trained scribe can write or read it.

**On the bench:** wet clay, a reed stylus, tokens, an envelope, a map with two cities and a messenger.

**Build:** press wedges from a small real sign set; seal an envelope; a messenger who takes realistic days; breaking the envelope to check.

**Done when:**
- [ ] A tablet's signs read back as the message written
- [ ] The envelope's outside matches the tokens inside

**Leads to:** M3, M5.

---

#### M3 · Ink, the alphabet, and the copied book (about 3000 BCE to the 1400s)

**What it is.** Ink on papyrus in Egypt; a short alphabet from the Phoenicians (around 1050 BCE), given vowels by the Greeks; paper from China (traditionally Cai Lun, about 105 CE), spreading west. Knowledge kept by copying: libraries of scrolls, then monks copying books letter by letter in monastery scriptoria.

**How it works.**
1. Make ink; cut a pen or brush.
2. Write one letter at a time on papyrus, parchment or paper.
3. To share, copy: another hand writes the same letters again.
4. Errors creep in with each copy; careful copyists check against the original.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a pen, ink | the scribe | papyrus, parchment, paper | scrolls, books, libraries | the written page |

**Versions:** `v1` **papyrus scroll.** `v2` **the monastery scriptorium.**

**The message:** Written in ink, folded, carried by courier; kept by copying it out again.

**Mission:** Copy a page for another monastery, with no errors, before the courier leaves. Each copy takes hours, and one slip changes the text. **The wall:** Copying is slow, and every copy can drift from the original.

**On the bench:** a scriptorium desk, ink pot, quill, parchment, an exemplar to copy from.

**Build:** write letter by letter at a real pace; copy errors and checking; a library shelf that grows only as fast as hands copy.

**Done when:**
- [ ] A copy can be checked against its original letter by letter
- [ ] Copy time per page shows on screen

**Leads to:** M4, M6.

---

#### M4 · Computus and the water clock (from the 700s)

**What it is.** *Computus* was the medieval name for calculating the date of Easter from the cycles of the sun and moon; the monk Bede set it out in 725 in *The Reckoning of Time*. Many monasteries kept water clocks, where steadily dripping water marked the hours, to keep the night prayers on time.

**How it works.**
1. Know the year's place in the 19-year cycle of the moon and the days of the week.
2. Look up, or work out by rule, the first full moon after the spring equinox.
3. Easter is the next Sunday.
4. Meanwhile, water drips from one vessel to another at a steady rate; the level marks the hours.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| tables, rules, a dripping vessel | monks, by rule | written tables | the tables; the water level | a date; the hour |

**The message:** The answer to a question (*when is Easter?*), computed by rule and written out for other houses.

**Mission:** A letter asks when Easter falls next year. Work it out from the tables, and wake for the night prayers by the water clock. **The wall:** Every answer is worked by hand, and one slip spreads to everyone who copies it.

**On the bench:** a page of Easter tables, a counting board, a water clock with marked levels.

**Build:** a simplified computus by its real rules (naming the simplification); a water clock whose rate drifts as the vessel empties.

**Done when:**
- [ ] The computed Easter date matches the real one for a chosen year
- [ ] The water clock marks the hours and drifts in a way you can see

**Leads to:** M5.

---

#### M5 · The abacus and written arithmetic (ancient times to 1202)

**What it is.** Counting boards and abacuses held numbers as pebbles or beads in columns. Around 820 in Baghdad, al-Khwarizmi wrote out step-by-step methods for the Hindu numerals with zero, where a digit's position gives its value; his name became *algorithm*. Fibonacci's *Liber Abaci* (1202) brought the numerals to Europe.

**How it works.**
1. On the board: each column is a place (ones, tens, hundreds); add by moving beads and carrying ten as one.
2. On paper: write numbers in columns and follow the written steps, carrying digit by digit.
3. The steps are the algorithm; anyone who follows them gets the same answer.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| beads, or a pen | the person, following steps | the board; paper | the board until cleared; paper | the answer |

**Versions:** `v1` **counting board.** `v2` **place-value arithmetic on paper.**

**The message:** The message asks for a sum, and the answer goes back in writing.

**Mission:** Total a merchant's accounts of 20 entries on the board, then again on paper, and send back the total. **The wall:** Every step is by hand, and the time grows with every digit.

**On the bench:** a counting board with beads; a page of written columns.

**Build:** a working abacus with carries; written column addition, step by step; a timer.

**Done when:**
- [ ] Board and paper give the same total
- [ ] The Paper lens is the written method itself

**Leads to:** M7, C2, D1.

---

#### M6 · The printing press (about 1450)

**What it is.** Johannes Gutenberg printed with movable metal type in Mainz (Bi Sheng had made movable clay type in China four centuries earlier). Copying a book became a press run.

**How it works.**
1. Set type: metal letters arranged in a frame, one per character, backwards.
2. Ink the type.
3. Press paper onto it.
4. Repeat the same page as many times as needed; then reset the type for the next.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| typeset by hand | the press, worked by people | ink on paper | printed books | many identical copies |

**The message:** One message, set once, printed to thousands of readers.

**Mission:** Get a notice to every house in town by tomorrow. Copying by hand can't do it; the press can. **The wall:** The press copies, but it can't calculate.

**On the bench:** a type case, a composing stick, the press, a stack of paper.

**Build:** set type letter by letter; press; identical copies; time per copy versus M3.

**Done when:**
- [ ] Every printed copy is identical
- [ ] Time for 100 copies versus hand copying is shown

**Leads to:** M7, C1.

---

#### M7 · Logarithms, tables and human computers (1614–1790s)

**What it is.** Napier's logarithms (1614) turned multiplying into adding; printed tables and the slide rule carried calculation for centuries. In the 1790s, Gaspard de Prony organized table-making like a factory: a few mathematicians, a few planners, and dozens of workers adding by hand (by one account, many out-of-work hairdressers). *Computer* meant a person who did this work, until the 1940s.

**How it works.**
1. To multiply, look up each number's logarithm, add them, and look up the result.
2. On a slide rule, the scales are logarithms, so sliding adds lengths.
3. In Prony's workshop, mathematicians pick formulas, planners reduce them to differences, and workers add.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| tables, a slide rule | people, organized | printed tables | printed tables | numbers |

**Versions:** `v1` **Napier's tables.** `v2` **the slide rule.** `v3` **Prony's table factory.**

**The message:** A question by letter; an answer computed by a room of people and sent back.

**Mission:** A ship's navigator needs a product of two large numbers before the tide. Use the log tables, then run Prony's room on a whole table. **The wall:** Every human computer makes mistakes, and every table carries them: the problem Babbage set out to end.

**On the bench:** a book of log tables, a slide rule, Prony's room with three ranks of workers.

**Build:** log lookup and add; a working slide rule; a table workshop where you assign the ranks and errors appear at a realistic rate.

**Done when:**
- [ ] A product by logarithms matches the exact product to the table's precision
- [ ] Errors in the workshop's table are found by checking differences

**Leads to:** M8, C2.

---

#### M8 · Pascal's and Leibniz's calculators, and binary (1642–1703)

**What it is.** Blaise Pascal's Pascaline (1642) added with gear wheels and carried automatically. Gottfried Leibniz's stepped reckoner (1670s) could also multiply, using a stepped drum. Leibniz also worked out arithmetic in binary, with only 0 and 1, published in 1703.

**How it works.**
1. Pascaline: turn a wheel to add a digit; passing 9 to 0 kicks the next wheel on by one.
2. Stepped reckoner: a drum with teeth of different lengths adds a number again and again, which multiplies.
3. Binary: every number written with 0 and 1; adding follows the same carry rule with two digits instead of ten.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a stylus on wheels; a crank | gears | shafts | the wheel positions | digits in windows |

**Versions:** `v1` **the Pascaline (1642).** `v2` **Leibniz's stepped reckoner.** `v3` **binary arithmetic (1703).**

**The message:** Machines begin to do the arithmetic a message asks for, though a person still writes and sends the answer.

**Mission:** Total the merchant's accounts on the Pascaline; then multiply on the reckoner; then write the total in binary. **The wall:** Gears calculate, but a person still sets every number and every step.

**On the bench:** a Pascaline with its windows, Leibniz's drum, a binary table.

**Build:** gear adding with the carry visible; multiply by repeated stepped addition; binary conversion and binary addition.

**Done when:**
- [ ] The Pascaline's carry ripples correctly through every wheel
- [ ] Binary addition gives the same total as decimal

**Leads to:** C2, D1.

---

### Branch A — Messages over wire

#### A1 · Optical telegraph (France, 1790s)

**What it is.** Towers on hilltops, each with movable wooden arms. An operator sets the arms to a position, and the next tower, watching through a telescope, copies it on down the line. Claude Chappe's network carried messages across France in minutes instead of days.

**How it works.**
1. A message is turned into codes from a codebook (an arm position stands for a letter, or for a page and line in the book).
2. The operator turns the cranks to set the arms.
3. The next tower's operator sees the position through a telescope and copies it.
4. Each hop repeats until the end of the line, where the codes are looked up.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| hand cranks | people and a codebook | light, line of sight | the codebook | arm positions, then written text |

**The message:** The operator encodes it from the codebook; each tower carries and routes it by copying; at the end, a clerk decodes it and a courier walks it to the door. The machine only carries.

**Mission:** Get *SHIP ARRIVED* from Lille to Paris before dusk. Fog rolls in at tower 3. **The wall:** Daylight, weather, and a trained person at every hop.

**On the bench:** two to five towers on a landscape, a telescope view, the codebook.

**Build:** towers with arms set by clicking; a telescope view of the next tower; a relay of operators passing a message hop by hop; weather (fog stops the line).

**Done when:**
- [ ] A short message goes end to end through 5 towers and is decoded
- [ ] Fog at one tower stops everything beyond it

**Leads to:** A2. Messages could move at the speed of sight, but only by day, in good weather, and one person per hop.

---

#### A2 · Electric telegraph and Morse code (1837–1844)

**What it is.** A battery, a key, a long wire, and an electromagnet at the far end. Pressing the key closes the circuit, and the far sounder clicks. Morse and Vail's code turns letters into short and long presses. The first long US line sent "What hath God wrought" from Washington to Baltimore in 1844.

**How it works.**
1. The operator presses the key: the circuit closes, and current flows down the line.
2. At the far end, current pulls the sounder's iron armature down: *click*. Releasing the key lets a spring pull it back: *clack*.
3. The receiving operator hears the time between click and clack as dot or dash, and the gaps as letter and word breaks.
4. Over long lines the current gets weak, so a **relay** sits in the middle. A weak current moves its light armature, which closes a local circuit with its own battery and sends a fresh, strong signal onward. **This is the relay: born as a repeater, later the switch every logic machine is made of.**

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| the key | the operator's ear and hands | current pulses on one wire, earth as the return path | none (paper and memory) | clicks; later, marks embossed on paper tape |

**Versions:** `v1` **the embossing register (1844):** dots and dashes pressed into a moving paper strip, read by eye. `v2` **the sounder (1850s):** operators read by ear, faster than the strip, and the register goes. `v3` **Edison's quadruplex (1874):** four messages on one wire, two each way, sent by changing the current's polarity and its strength independently.

**The message:** You key it; the far clerk decodes it by ear (or reads the embossed strip in `v1`) and writes it out; a messenger boy delivers it. The wire carries and the relay repeats.

**Mission:** Send a 30-word telegram to Baltimore before the 5:00 train, keying at 15 words a minute. In `v3`, four senders share one wire. **The wall:** Every letter needs a trained operator at both ends, and only so many words fit through one wire.

**On the bench:** key, battery, long line (with resistance growing by length), relay repeater, sounder, the Morse register (an early version that embossed dots and dashes onto a moving paper strip).

**Lenses:**
- **Inside:** current flowing as the key closes, the magnetic field pulling the armature, the relay's armature closing the second circuit.
- **Wire:** on/off levels over time, with dots, dashes and gaps labeled, and letters decoded underneath.
- **Paper:** one row per key event: time, key state, line current, relay state, sounder state.

**Build:** key with real press timing; American Morse and International Morse tables; a line that weakens with length; a relay that only pulls in above its threshold; the register printing onto a moving strip; a speed setting in words per minute.

**Done when:**
- [ ] Keyed letters are decoded correctly at 5 to 25 words per minute
- [ ] A line too long for a direct signal works again when a relay is added
- [ ] The relay's Inside view shows two separate circuits, with one switching the other

**Leads to:** A3, B1, D2. One message at a time per wire, and every letter needs a trained human at both ends.

---

#### A3 · Printing telegraph and the stock ticker (1850s–1870s)

**What it is.** Machines that print the letters themselves, so no one has to decode by ear. Stock tickers (Calahan's in 1867, then Edison's improved version) printed prices onto narrow paper tape in brokers' offices.

**How it works.**
1. At the sender, each key advances the line by a count of pulses.
2. At the receiver, each pulse steps a printing wheel one position by ratchet.
3. When the wheel reaches the right letter, a hammer presses paper against it.
4. Sender and receiver must stay in step. If one pulse is lost, every letter after it is wrong until they're reset.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| piano-style keys | ratchets and typewheels | pulses that step a wheel | none | printed tape |

**The message:** The machine decodes and prints it, so no one reads by ear; a person still delivers it.

**Mission:** Send the day's prices to three offices. A single lost pulse garbles one office's copy. **The wall:** Counting pulses is fragile; every character needs its own fixed code.

**On the bench:** a sending keyboard, a ticker under a glass dome, a typewheel, a ratchet, a tape spool.

**Build:** a stepping typewheel driven by pulses; a lost-pulse button that shows the drift; a reset.

**Done when:**
- [ ] Typed text prints on tape
- [ ] Dropping one pulse corrupts what follows until reset

**Leads to:** A4. Counting pulses was slow and fragile; there had to be a fixed code for each letter.

---

#### A3b · The typewriter and QWERTY (1874)

**What it is.** The Sholes and Glidden typewriter, sold by Remington from 1874: a key for each character, each key swinging a typebar up to strike the paper through an inked ribbon. Its QWERTY layout is still on keyboards today. By one long-told account the layout was meant to keep typebars from jamming; historians still argue over how much that drove it. Its keyboard became the teleprinter's, and every keyboard's since.

**How it works.**
1. Pressing a key swings its typebar up in an arc to strike the paper at the printing point.
2. The carriage (holding the paper) moves one step left after each strike.
3. The shift moves the type so the other character on each bar strikes: capitals.
4. At the end of a line, the return lever slides the carriage back to the left margin **and** turns the paper up one line: the two motions that became carriage return and line feed.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| the keyboard | none: levers | none (no wire) | the typed page | the typed page |

**The message:** It mechanizes **write** only: a clean, legible copy, with no wire.

**Mission:** Type a clean copy of the telegram for the office, fast. Then try to send it. **The wall:** The typed page still has to be carried. The keyboard needs a wire, which is the teleprinter.

**On the bench:** the typewriter, opened so the typebars, ribbon, carriage and escapement show; a sheet of paper.

**Lenses:**
- **Inside:** typebars swinging; the escapement letting the carriage step one space; the return lever doing two motions.
- **Paper:** one row per key: key, typebar, carriage position, line.

**Build:** a typewriter with real typebar motion; two typebars struck close together can tangle; shift; carriage return and line feed as separate motions; the keyboard as a carried part.

**Done when:**
- [ ] Typing fills a page left to right, line by line, with return doing both motions
- [ ] The keyboard on A5, A7 and I1 is this same part

**Leads to:** A5 (the teleprinter's keyboard), A6 (CR and LF).

---

#### A4 · Baudot's code (France, 1874)

**What it is.** Émile Baudot gave every character a fixed pattern of **5 on/off units**, sent with a 5-key keyboard played like piano chords. A rotating distributor shared one wire among several operators by taking turns. The unit of signaling speed, the **baud**, is named after him.

**How it works.**
1. The operator presses a chord: 5 keys, each up or down, which makes 32 possible patterns (letters, plus a shift to figures).
2. A rotating distributor arm sweeps past each key's contact in turn and sends its 5 units down the line in a fixed time order.
3. The receiving distributor turns in sync and routes each unit to the right magnet.
4. The 5 magnets set a combination, and the printer prints that character.
5. With several sectors on the distributor, several operators share one wire, each getting their own slice of every turn: **time-division multiplexing.**

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| 5-key chord keyboard | synchronous distributors, combining magnets | fixed-length 5-unit codes, time slots | none | printed tape |

**The message:** The operator encodes a chord per character; distributors carry it and share the wire; the printer decodes. A person delivers it.

**Mission:** Four clerks must each send a message in the same minute on one wire. Then the distributors drift. **The wall:** Two machines spinning in perfect step across a country is too hard to keep up.

**On the bench:** the 5-key keyboard, two distributors (spinning in sync), the code table, the printer.

**Lenses:**
- **Wire:** 5 units per character, with slots for several operators shown in different colors.
- **Inside:** the distributor brush sweeping contacts; what happens when the two ends drift out of sync.
- **Paper:** a row per unit time: the distributor position, the unit sent, which operator it belongs to.

**Build:** the Baudot code table with letter and figure shift; synchronous distributors with adjustable speed; a drift control; 1 to 4 operators sharing a line.

**Done when:**
- [ ] Each character is exactly 5 units on the wire, and decodes right
- [ ] 4 operators share one line in turn, and each message arrives whole
- [ ] Drift between the distributors scrambles the output in a way you can see

**Leads to:** A5. Fixed-length codes meant machines could send and receive without people decoding them. Keeping two spinning machines in perfect sync was still the hard part.

---

#### A5 · The teleprinter, start-stop, and paper tape (1900s–1930s)

**What it is.** A typewriter keyboard that sends a 5-unit code (Murray's code, standardized as **ITA2**) and a printer that types it out at the other end. The big step was **start-stop**: each character is wrapped in a start signal and a stop signal, so the receiver re-syncs on every character, and the two machines no longer have to spin in lockstep forever. Paper tape could be punched offline and sent at full speed later. This became the Teletype, and the **Telex** network connected them like a phone system for text.

**How it works.**
1. The line rests at "mark" (current on).
2. Pressing a key sends a **start** unit (current off). The receiver's motor-driven cam releases and makes one turn.
3. During that turn, the 5 code units arrive one by one, and the cam samples each in the middle of its time slot.
4. A **stop** unit (current on) ends the character, and the receiver's cam stops and waits for the next start.
5. The 5 sampled units set the printing mechanism, and the character is typed.
6. The paper tape punch makes 5 holes across the tape for each character (hole = mark). The tape reader sends a tape exactly as if it were typed.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| typewriter keyboard, tape reader | cams, clutches, selector magnets | start + 5 units + stop | **5-hole paper tape** | typed paper, punched tape |

**Versions:** `v1` **Murray's code (about 1901):** five units laid out for a typewriter keyboard, still sent in lockstep. `v2` **start-stop (1910s, Morkrum):** a start and a stop unit frame each character, and the receiver re-syncs every time. `v3` **the Teletype Model 15 (1930) and Telex (1930s):** teleprinters that dial each other over their own network.

**The message:** You type it on a typewriter keyboard; the machine encodes, sends and prints it at the far end, unattended; tape holds it for store-and-forward; Telex dials the recipient's machine.

**Mission:** Get a message to a firm in another city overnight, while their office is closed. Their machine prints it with no one there. **The wall:** Messages pile up as paper: no one can search them, sort them or answer them automatically.

**On the bench:** the teleprinter, a tape punch and reader, a reel of tape, the Telex dial (from B3).

**Lenses:**
- **Wire:** start, 5 data units, stop, for each character: the same framing every serial port still uses.
- **Inside:** the start pulse releasing the clutch, the cam sampling each unit, the selector magnets setting the typebars.

**Build:** the ITA2 table with shifts; start-stop framing; a receiver that re-syncs per character; offline tape punching and sending from tape; a Telex call (dial a number via B3, then type).

**Done when:**
- [ ] A typed message prints right, and a tiny speed mismatch is absorbed by start-stop
- [ ] A tape punched offline and fed back in sends the identical message
- [ ] The tape's holes can be read by eye and match the code table

**Leads to:** A7, D6 (Colossus read this code), F1 (tape as program storage).

---

#### A6 · ASCII (1963)

**What it is.** One shared 7-bit code for every machine: 128 positions for capitals, digits, punctuation, and control characters like **carriage return (CR)**, **line feed (LF)**, **bell**, **end of transmission**. CR and LF are two separate characters because a typewriter needed two separate motions. Every line of HTTP and email still ends with those two bytes. The 1963 version had capitals only; lowercase letters were added by 1967.

**How it works.**
1. Each character is a number from 0 to 127.
2. The first 32 are controls: commands to the machine, not letters to print.
3. The layout is deliberate: flipping one bit switches between upper and lowercase, and the digits 0–9 are 0x30–0x39, so their low 4 bits are their value.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| any keyboard | the code table | 7 bits plus a parity bit | 8-hole tape | any printer or screen |

**Versions:** `v1` **1963:** capitals, digits, punctuation, controls. `v2` **1967:** lowercase letters added.

**The message:** The same message as ASCII numbers, so any maker's machine can read it.

**Mission:** Send a message with lowercase and punctuation between two different makers' machines. In `v1` the lowercase can't be sent. **The wall:** One shared code is only as good as what it includes.

**On the bench:** a 16 × 8 chart of the code, with each character lit as it's typed; a typewriter carriage showing what CR and LF physically do.

**Build:** the full chart; type and see the bits; a typewriter carriage animation for CR, LF, backspace and bell; a parity bit with error detection.

**Done when:**
- [ ] Every printable character and control shows its 7 bits
- [ ] CR and LF move the carriage and the paper separately
- [ ] A flipped bit is caught by parity

**Leads to:** A7.

---

#### A7 · The Teletype Model 33 ASR (1963)

**What it is.** The cheap, loud ASCII teleprinter that became the terminal for early minicomputers and for Unix. It printed **10 characters a second** at **110 baud**, uppercase only, with a paper tape punch and reader on the left side (ASR means Automatic Send-Receive). It's why `tty` means terminal, and why Unix commands are short.

**How it works.**
1. Each character goes out as 1 start bit, 7 data bits, 1 parity bit, and 2 stop bits: 11 bits at 110 bits a second, which is 10 characters a second.
2. The keyboard doesn't print locally on its own. In full duplex, the computer **echoes** each character back, and that echo is what prints. (This is where "echo" in terminals comes from.)
3. The tape punch can record everything that passes, and the reader can feed a saved program back in.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| keyboard, tape reader | electromechanical: clutches, codebars | 110 baud serial, current loop | 8-hole paper tape | the paper roll |

**Versions:** `v1` **KSR (keyboard send-receive):** keyboard and printer only. `v2` **ASR (automatic send-receive):** adds the paper tape punch and reader.

**The message:** You type it at the terminal; the far end echoes each letter; the tape punch can hold a draft offline.

**Mission:** Write your message offline onto tape, then send it at full speed when the line connects. **The wall:** Ten characters a second, capitals only, and a roll of paper you can't edit.

**On the bench:** the Model 33 with its paper roll and tape unit; a current loop cable that will plug into G3 and G5.

**Lenses:**
- **Use:** typing at real speed, hearing the clatter, watching the roll grow upward.
- **Wire:** 11 bits per character, at 110 baud.
- **Inside:** the codebars sliding to select a character, and the typing cylinder striking.

**Build:** the Model 33 as a carried part (the same object at G3 and G5); echo on and off; local copy mode; tape punch and read; a real 10-characters-a-second limit.

**Done when:**
- [ ] With echo off, typed keys don't print; with echo on, they print as the far end returns them
- [ ] A 100-character line takes 10 seconds at real speed
- [ ] A tape punched here loads a program at F1 and G5

**Leads to:** G3, G5 (the terminal for time-sharing and Unix).

---

### Branch B — The telephone and switching

#### B1 · The telephone (1876)

**What it is.** A voice turned into a varying electric current and back. Bell's telephone carried sound itself, not codes.

**How it works.**
1. Sound waves move a diaphragm in the transmitter. In Edison's carbon transmitter, the diaphragm presses carbon granules, changing their resistance, so the current rises and falls with the voice.
2. The current travels down the line.
3. In the receiver, the varying current changes an electromagnet's pull on a diaphragm, which moves the air and recreates the sound.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| mouthpiece | none | an analog current that follows the sound wave | none | earpiece |

**The message:** You speak it; the line carries your voice as a wave; nothing is stored; the other person understands by ear.

**Mission:** Tell a friend your news. Then try it when they're not home. **The wall:** There's nowhere for the message to wait.

**On the bench:** a candlestick phone, a carbon transmitter (opened), a receiver, a line.

**Build:** a microphone input driving a simulated current waveform; the same waveform played back; noise growing with line length.

**Done when:**
- [ ] Speaking into the mic shows the current wave and plays back at the far end
- [ ] A longer line adds visible and audible noise

**Leads to:** B2, H5. A continuous wave, unlike the telegraph's on and off.

---

#### B2 · The manual switchboard (1878 onward)

**What it is.** Every phone line runs to a central office, where an operator connects two lines by hand with a patch cord.

**How it works.**
1. The caller lifts the handset, and a lamp lights at the switchboard.
2. The operator plugs into that line and asks for the number.
3. The operator plugs the other end of the cord into the called line's jack and rings it.
4. When both hang up, the lamps signal, and the operator pulls the cord.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a lifted handset, a spoken request | the operator | circuits connected by hand | none | a connected call |

**The message:** The operator routes it by hand, and can listen.

**Mission:** Reach your friend privately. The operator overhears. **The wall:** A person in the middle of every call: slow, and not private.

**On the bench:** a switchboard with jacks, lamps, cords, a few subscriber phones.

**Build:** lamps on lift; drag cords to connect; ring; disconnect.

**Done when:**
- [ ] Two phones connect only after the operator patches them, and both can talk

**Leads to:** B3. The operator was the bottleneck, and could listen in.

---

#### B3 · The Strowger automatic exchange and the rotary dial (1891 onward)

**What it is.** Almon Strowger, an undertaker, patented a switch that connected calls with no operator. The caller's **dial** sends pulses, and a **stepping selector** moves up and around to the right line. It's relays and ratchets counting, the first automatic switching, and the direct ancestor of relay logic.

**How it works.**
1. Turning the rotary dial to a digit and letting go sends that many pulses: each one is a brief break in the line current (10 pulses for 0).
2. Each pulse steps the selector's wiper **up** one level.
3. A pause between digits ends that digit.
4. The next digit's pulses step the wiper **around** to a contact on that level.
5. Each digit selects in turn, through banks of selectors, until the wiper rests on the called line, which then rings.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| the rotary dial | stepping relays counting pulses | pulse trains on the line | the selector's position holds the call | a connected call |

**Versions:** `v1` **push buttons (La Porte, Indiana, 1892):** the caller pressed buttons to send the pulses. `v2` **the rotary dial:** the dial's spring sends exactly as many pulses as the digit. `v3` **banks of selectors:** one selector picks a group, the next picks the line, so exchanges grow to thousands of lines.

**The message:** The dial routes it with no person: pulses step the selectors to the line.

**Mission:** Dial your friend's two-digit number. Dial too fast between digits and see what happens. **The wall:** One call holds one whole circuit, and it carries only voice.

**On the bench:** a rotary dial phone; a two-motion Strowger selector, opened up; a bank of contacts; a few lines.

**Lenses:**
- **Inside:** the wiper stepping up, pausing, then rotating, with each pulse visible.
- **Wire:** each digit as a burst of breaks, and the gaps between digits.
- **Paper:** one row per pulse: digit, pulse number, wiper level, wiper position.

**Build:** a dial with real pulse timing (10 pulses a second); a two-motion selector; a 100-line exchange (two digits); the dial as a carried part for A5's Telex and H5.

**Done when:**
- [ ] Dialing a two-digit number steps the wiper to exactly that line
- [ ] A too-short pause between digits merges them, as in real life

**Leads to:** B4, D2 (Shannon studied exactly these relay circuits), H5.

---

#### B4 · The crossbar switch (1938 onward)

**What it is.** A grid of horizontal and vertical bars. Closing one crosspoint connects one line to another. Common control relays read the dialed number first, then set the right crosspoints, which separated "deciding" from "connecting."

**How it works.**
1. The dialed digits are stored in a register (relays).
2. A marker (a relay "brain") finds a free path through the grid.
3. It operates one horizontal bar and one vertical bar, closing the crosspoint where they meet.
4. The register and marker are freed for the next call. Only the crosspoints stay held.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| the dial | relay registers and markers | the grid | relays hold the digits | a connected path |

**The message:** A register stores the number and a marker decides the route before anything connects: stored control.

**Mission:** Put through many calls at rush hour on one grid. **The wall:** The deciding is still built of fixed relays. It wants to be a program.

**On the bench:** a small crossbar grid (10 × 10), a register, a marker.

**Build:** a register that stores digits; a marker that searches for a free path; crosspoints that latch.

**Done when:**
- [ ] Two calls through the same grid take separate free paths
- [ ] The register and marker are free again as soon as a call is set up

**Leads to:** the idea of **stored control**: a "brain" that decides, separate from the parts that act.

---

### Branch C — Calculation by rules

#### C1 · The Jacquard loom (1804)

**What it is.** A loom whose pattern is set by a chain of punched cards. Each card is one row of the weave: where there's a hole, a hook passes through and lifts its thread. The first stored instructions in a machine.

**How it works.**
1. Cards are laced together in a chain, one card per row of the fabric.
2. For each row, the card presses against a set of needles.
3. Where there's a hole, the needle passes through and its hook lifts a warp thread. Where there's none, it stays down.
4. The shuttle passes, the row is woven, and the chain advances.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a punched card chain | needles and hooks | holes | the cards | woven fabric |

**The message:** The message can be woven: letters as patterns, held in holes on cards. Storage and repeat, with no sending.

**Mission:** Weave your friend's name into a ribbon from cards you punch. **The wall:** The cards store and repeat, but the machine can't decide anything.

**On the bench:** a small loom (16 hooks), a card chain, a card punch.

**Lenses:**
- **Code:** a grid where you punch holes; the program is the pattern.
- **Inside:** needles testing each hole, hooks lifting threads.

**Build:** a 16-thread loom; punch your own cards; weave; a picture-to-cards tool.

**Done when:**
- [ ] A punched card chain weaves exactly the pattern drawn
- [ ] Reordering cards reorders the rows

**Leads to:** C2 (Babbage planned punched cards for the Analytical Engine), C3.

---

#### C2 · Babbage's engines and Lovelace's program (1820s–1843)

**What it is.** Charles Babbage designed the **Difference Engine** to compute tables of numbers by gears, using the method of differences, so no human could make an error. Then he designed the **Analytical Engine**: a general machine with a **store** (memory) and a **mill** (the part that calculates), programmed by punched cards. Ada Lovelace wrote the first published program for it (Note G, 1843, computing Bernoulli numbers) and saw that it could work with symbols, not just numbers. Neither engine was finished in his lifetime. The Science Museum in London built Difference Engine No. 2 in 1991, and it works.

**How it works (Difference Engine).**
1. A polynomial's values can be built by adding only: put the first value and its differences on columns of digit wheels.
2. Each turn of the crank adds each column into the one beside it.
3. The first column now shows the next value in the table.
4. Carries ripple from wheel to wheel through levers.

**How it works (Analytical Engine).**
1. Operation cards say what to do (add, subtract, multiply, divide).
2. Variable cards say which columns in the store to use.
3. Numbers move from the store to the mill, the mill computes, and the result goes back to the store.
4. It could repeat cards and choose a path depending on a result: loops and branching.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a crank; punched cards | gears and carry levers | shafts and racks | digit wheel columns | printed tables |

**Versions:** `v1` **Difference Engine No. 1 (1820s–1833):** only a demonstration section was finished. `v2` **Difference Engine No. 2 (designed 1847–1849, built in 1991):** simpler and complete. `v3` **the Analytical Engine (from 1834):** store, mill and punched cards.

**The message:** The engine can't send. It can compute an answer someone asked for, with no errors, for a person to send.

**Mission:** A letter asks for a table of squares. Compute it with no mistakes. **The wall:** It was never built in its day; gears were too slow and too costly. It needed electricity.

**On the bench:** a small Difference Engine (3 columns, 6 digits), a crank, the carry levers; a diagram-level Analytical Engine with store, mill and card readers.

**Lenses:**
- **Inside:** carries rippling across wheels.
- **Code:** Lovelace's Note G table as a program you can step through on the Analytical Engine model.
- **Paper:** a method-of-differences table, row by row.

**Build:** a working Difference Engine for any polynomial up to degree 2; carry animation; a simplified Analytical Engine running Note G in steps, with the simplifications named in Then.

**Done when:**
- [ ] The Difference Engine prints the table of x² + x + 41 correctly
- [ ] Note G's steps produce the correct Bernoulli number

**Leads to:** C3, D1. The idea of store and mill becomes memory and processor.

---

#### C3 · Hollerith's tabulator and the 1890 census (1890)

**What it is.** Herman Hollerith's machine counted the US census from punched cards: one card per person, a hole for each answer. It finished the count in a fraction of the time the 1880 census took by hand. His company became part of IBM.

**How it works.**
1. A clerk punches one card per person: a hole for age group, sex, birthplace and so on.
2. The card goes into a press. A plate of spring-loaded pins comes down on it.
3. Where there's a hole, the pin passes through and dips into a cup of mercury below, closing a circuit.
4. Each closed circuit advances a dial counter by one, and can open the lid of a sorting box so the clerk drops the card in.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a card punch | electrical counters | holes closing circuits | the cards | dial counters, sorted piles |

**Versions:** `v1` **the hand-fed press (1890).** `v2` **automatic card feeding (around 1900):** cards flow through without a clerk placing each one. `v3` **the 1906 tabulator with a wiring panel:** the job is set by wires, leading to C4.

**The message:** Messages as cards: the machine reads them, and a clerk drops each one into the box for its city.

**Mission:** Sort 200 telegram cards by destination before the trains leave. **The wall:** It counts and sorts, but it can't do anything else.

**On the bench:** a card, a punch, the pin press, mercury cups, a wall of dial counters, a sorting box.

**Build:** punch a stack of census cards; press each; counters advance; sorting by one question; a "census" of 500 generated people.

**Done when:**
- [ ] Counters match the true totals of the generated stack
- [ ] Sorting by a question drops each card in the right box

**Leads to:** C4.

---

#### C4 · Plugboard accounting machines (1920s–1950s)

**What it is.** IBM's unit record machines (card sorters, collators and tabulators) ran business data for decades. A **plugboard** of wires decided what each machine did: which card columns to add, compare or print. Programming was wiring.

**How it works.**
1. Cards carry data in 80 columns, punched in a standard code.
2. The plugboard connects reader hubs (one per column) to counters, comparators and print positions.
3. Cards run through one by one. Each column's value travels along its wire to wherever the board sends it.
4. Change the job by swapping the plugboard.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| 80-column cards | relay counters, wired by plugboard | wires on the board | card files | printed reports |

**The message:** A mail room's list, printed grouped by street; the plugboard wiring decides how.

**Mission:** Print the day's delivery list grouped by street. **The wall:** Every new job means rewiring the board.

**On the bench:** an 80-column card, a reader, a plugboard you wire by dragging, a tabulator printing a report.

**Build:** the IBM card code; a wireable plugboard; a sorter; a tabulator that totals by group.

**Done when:**
- [ ] A plugboard wired to total column 20–25 by the group in column 1 prints correct subtotals

**Leads to:** D7 (ENIAC was also programmed by wiring), F3.

---

### Branch D — Logic and switching

#### D1 · Boole's algebra (1847, 1854)

**What it is.** George Boole showed that logic can be written as algebra over two values: true and false, with AND, OR and NOT.

**How it works.** Truth tables. Laws like x · x = x. Every statement reduced to combinations of yes and no.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| statements | a person, by rules | symbols on paper | paper | conclusions |

**The message:** The routing rule as logic, on paper: *send by the south line if the city is Lyon OR Marseille, AND it's not after closing.*

**Mission:** Write the routing rule as an expression and check its truth table. **The wall:** It's only on paper; a person still has to apply it.

**On the bench:** a chalkboard: write an expression and see its truth table.

**Build:** an expression parser; live truth tables; simplification steps shown.

**Done when:**
- [ ] Any expression of up to 4 variables shows its correct truth table

**Leads to:** D2.

---

#### D1b · Turing's machine (1936)

**What it is.** Alan Turing's definition of computing: a clerk with a pencil, an endless strip of paper in squares, and a short table of rules. Read one square, look up the rule for your current state and that symbol, write a symbol, move one square left or right, change state. He showed that one such machine, given the right table on its tape, can imitate any other: the universal machine.

**How it works.**
1. The tape holds symbols, one per square. The head sits on one square, in one state.
2. Look up (state, symbol) in the table. The entry says: write this, move left or right, go to this state.
3. Repeat until a halt state.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| the tape | the rule table (a person, in Turing's picture) | symbols on paper | the tape | the tape when it halts |

**The message:** A clerk following a table copies the message from one part of the tape to another. Copying is sending.

**Mission:** Write the rule table that copies a message. **The wall:** It's exact, but it's done by hand, one square at a time.

**On the bench:** a long paper tape, a head with a state dial, the rule table on a card.

**Lenses:**
- **Code:** the rule table, editable.
- **Paper:** the clerk's own sheet: one row per step (state, square, symbol read, symbol written, move).

**Build:** a Turing machine with an editable table; examples: binary increment, copying a string, a 3-state busy beaver; a small universal machine that reads another machine's table from its tape.

**Done when:**
- [ ] Binary increment works on any input, and the Paper sheet matches every step
- [ ] The universal machine runs the increment machine from its tape and gives the same answer

**Leads to:** D2, E1. The stored program is this idea in hardware.

---

#### D2 · Shannon: relays compute logic (1937)

**What it is.** In his 1937 master's thesis, Claude Shannon showed that telephone relay circuits are Boolean algebra: switches in series are AND, switches in parallel are OR, and a relay's normally-closed contact is NOT. So any logic can be built from relays, and any relay circuit can be simplified with algebra.

**How it works.**
1. Two switches in series: the lamp lights only if both are closed (AND).
2. Two in parallel: the lamp lights if either is closed (OR).
3. A relay whose contact opens when its coil is powered: the output is the opposite of the input (NOT).
4. A relay's output can drive another relay's coil, so gates chain into anything.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| switches | relays | current | none (yet) | lamps |

**The message:** The D1 routing rule wired in relays: the lamp for the right line lights by itself.

**Mission:** Wire the routing rule so the right lamp lights. **The wall:** Logic, but no memory: it forgets the moment the switches change.

**On the bench:** switches, relays (the carried part from A2), lamps, wires; a gate drawer.

**Lenses:**
- **Inside:** each relay's coil, armature and contacts, current flowing.
- **Code:** the same circuit as a Boolean expression, kept in sync as you wire.

**Build:** a breadboard for relays; series and parallel; NOT; drag to wire; the expression view.

**Done when:**
- [ ] AND, OR and NOT from relays match their truth tables
- [ ] An XOR built from relays matches its expression, and the simplified version uses fewer relays

**Leads to:** D3, D4.

---

#### D3 · The relay adder: Stibitz's Model K (1937)

**What it is.** George Stibitz at Bell Labs built a binary adder from two relays, flashlight bulbs and strips cut from a tobacco tin on his kitchen table (the "K"). It led to Bell Labs' relay calculators.

**How it works.**
1. Two input switches are two bits.
2. The sum bit is their XOR; the carry is their AND.
3. Chain full adders (with a carry in) and you add numbers of any length.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| switches | relays | current | none | lamps |

**The message:** A relay adder counts the messages that arrived.

**Mission:** Count the day's messages in binary on the relay adder. **The wall:** It does one thing, slowly.

**On the bench:** the Model K replica; then a 4-bit relay adder you build from it.

**Build:** half adder, full adder, 4-bit ripple adder from relays, with real relay timing so you see the carry ripple.

**Done when:**
- [ ] The 4-bit adder adds every pair from 0 to 15 correctly
- [ ] Slow motion shows the carry rippling from bit to bit

**Leads to:** D4, D5.

---

#### D4 · Relay computers: Zuse's Z3 and the Harvard Mark I (1941, 1944)

**What it is.** Konrad Zuse's **Z3** (Berlin, 1941) was a programmable relay computer working in binary floating point, reading its program from punched film. The **Harvard Mark I** (Howard Aiken with IBM, 1944) was a 15-metre electromechanical calculator, programmed by punched paper tape, that ran for 15 years.

**How it works (shared idea).**
1. Numbers are held in rows of relays (or counter wheels on the Mark I).
2. Each instruction on the tape says: read from here, operate, store there.
3. The machine steps through the tape, one instruction at a time, at relay speed (a few operations a second).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| punched tape or film | relays | current | relay registers | lamps, typewriter |

**Versions:** `v1` **Z1 (1938):** entirely mechanical, sliding metal plates. `v2` **Z3 (1941):** relays, binary floating point, punched film. `v3` **the Harvard Mark I (1944):** electromechanical, punched paper tape.

**The message:** A tape program totals the messages per city.

**Mission:** Run the tally program on the day's messages. **The wall:** Seconds per operation; relays are too slow.

**On the bench:** a small model of each: a relay register bank, a tape reader, an adder, a control sequencer.

**Build:** a small relay machine with 8 registers, add and subtract, a tape of instructions, real slowness (several seconds a multiply).

**Done when:**
- [ ] A tape program adds a column of numbers and types the total
- [ ] Each instruction can be seen moving numbers between relay registers

**Leads to:** D5, E1. The program is still outside the machine, on tape.

---

#### D5 · Vacuum tubes and the flip-flop (1918, used from the late 1930s)

**What it is.** A vacuum tube can switch thousands of times faster than a relay, with no moving parts. Two tubes cross-coupled make a **flip-flop** (Eccles and Jordan, 1918): a circuit that holds one bit for as long as it has power. That's the first electronic memory cell.

**How it works.**
1. In a tube, a heated cathode emits electrons, and a voltage on the grid lets them through to the plate or stops them.
2. Two tubes are wired so that each one's output holds the other off.
3. One of them is on, the other off: that's a stored bit.
4. A pulse on one input flips it.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| pulses | tubes | voltages | **the flip-flop** | lamps |

**The message:** A flip-flop holds one bit: *a message is waiting.* The first electronic memory is a mailbox flag.

**Mission:** Build a *message waiting* lamp that stays on until the message is read. **The wall:** One bit is not a message.

**On the bench:** an opened tube with electron flow; a two-tube flip-flop; a counter made of flip-flops.

**Build:** a tube model (cathode, grid, plate); a flip-flop; a 4-bit binary counter; a switch to show the same gates as relays, tubes or symbols.

**Done when:**
- [ ] The flip-flop holds its state until pulsed
- [ ] The counter counts 0 to 15 and wraps

**Leads to:** D6, D7, E1, and the carried part "flip-flop."

---

#### D6 · Colossus (Bletchley Park, 1943–1944)

**What it is.** Tommy Flowers' Colossus, the first large-scale programmable electronic machine, used about 1,600 to 2,400 tubes (Mark 1, then Mark 2) to help break German Lorenz teleprinter ciphers. It read the **5-bit teleprinter code** from paper tape at 5,000 characters a second, by light, from a tape loop. It was kept secret until the 1970s.

**How it works.**
1. The intercepted cipher text, punched in teleprinter code (A5), runs as a tape loop past photocells.
2. Tubes generate possible wheel patterns of the cipher machine.
3. For each setting, Colossus counts how often a statistical condition holds.
4. The highest count suggests the true wheel settings, which human codebreakers then used to decrypt the message.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| paper tape, read optically; switches and plugs | tubes, counters | 5-bit codes | the tape loop, flip-flops | a typewriter printing counts |

**The message:** An intercepted message in teleprinter code: break the cipher to understand it.

**Mission:** Read the intercepted message before the deadline. **The wall:** It does one job, set by switches and plugs.

**On the bench:** a tape loop on its frame, photocells, a panel of switches, counters, the typewriter.

**Build:** a simplified Lorenz-style cipher; a tape of ciphertext; counting the condition across wheel settings; the best setting decrypts the message. Name the simplifications in Then.

**Done when:**
- [ ] The highest count finds the right wheel setting, and the message decrypts

**Leads to:** E1. It shows electronics could work at scale, but its program was switches and plugs.

---

#### D7 · ENIAC (1945)

**What it is.** The first general-purpose electronic computer in the US (Penn, 1945): about 17,500 tubes, decimal, built for artillery tables. It was programmed by setting switches and plugging cables between units, which could take days. Its first programmers were six women: Kay McNulty, Betty Jennings, Betty Snyder, Marlyn Wescoff, Fran Bilas and Ruth Lichterman.

**How it works.**
1. 20 accumulators each hold a 10-digit decimal number in ring counters (10 flip-flops in a ring per digit).
2. Program cables carry pulses from unit to unit: "add accumulator 3 into 5, then trigger the next step."
3. A master programmer unit handles repeats.
4. The program is the wiring.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| switches, cables, card reader | tubes | pulse trains on cables | accumulators (ring counters) | card punch, neon lamps |

**The message:** ENIAC computes the answer a message asked for. A new question means rewiring.

**Mission:** A second message asks a different question. Rewire ENIAC to answer it, and watch the clock. **The wall:** Days of rewiring for seconds of running: the program has to move into memory.

**On the bench:** a few accumulators with their neon lamps, a cable board, the master programmer.

**Lenses:**
- **Code:** dragging program cables between units; this is the program.
- **Inside:** the ring counters stepping, digit by digit.

**Build:** 4 accumulators; ring-counter digits; program cables; a trajectory-style program (repeated additions); a counter showing how long the rewiring took versus how long the run took.

**Done when:**
- [ ] A cabled program computes a table of squares by repeated addition
- [ ] The Then panel shows why "the program is the wiring" pushed the next idea

**Leads to:** E1. The next step was to put the program in memory, as numbers.

---

### Branch E — Memory and the stored program

#### E1 · The stored program: the Manchester Baby (1948) and EDSAC (1949)

**What it is.** In 1945, von Neumann's "First Draft" report on the EDVAC described keeping the **program in the same memory as the data**, as numbers. On 21 June 1948, the Manchester **Baby** ran the first stored program: 32 words of 32 bits, held as dots on a CRT screen (the Williams tube), where you could literally watch the bits. In 1949, Wilkes' **EDSAC** at Cambridge was the first practical stored-program computer in regular use, with mercury delay line memory and a small loader built in ("initial orders") that read programs from paper tape.

**How it works (the cycle every computer since runs).**
1. **Fetch:** read the word at the address in the program counter.
2. **Decode:** split it into an operation and an address.
3. **Execute:** do it (load, subtract, store, jump, test).
4. **Next:** add one to the program counter, or set it if the instruction was a jump.
5. Because the program is numbers in memory, a program can change itself, and loading a new program is just reading new numbers.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| switches (Baby); paper tape (EDSAC) | tubes | pulses | **memory holds program and data** | the CRT (Baby); teleprinter (EDSAC) |

**Versions:** `v1` **the Manchester Baby (1948):** 32 words on a Williams tube, 7 instructions. `v2` **EDSAC (1949):** mercury delay lines, paper tape, initial orders. `v3` **the Ferranti Mark 1 (1951):** the Manchester design built and sold commercially.

**The message:** The message's letters are stored in memory as numbers, beside the program that searches them.

**Mission:** Store a short message in the Baby's 32 words and write a program that finds one letter in it. **The wall:** Memory is tiny and fragile.

**On the bench:** the Baby's display tube showing all 32 words as dots, its switches; the Baby's 7-instruction set.

**Lenses:**
- **Inside:** fetch, decode, execute, with the program counter moving across the dots.
- **Code:** the Baby's real instruction set, entered bit by bit on the switches, as it was.
- **Paper:** one row per cycle: PC, instruction, accumulator, memory changed.

**Build:** an exact Baby (its 7 instructions, 32 words, subtraction only, the CRT view of memory); its first program (finding the highest factor of 2¹⁸) runnable, slowed down to watch.

**Done when:**
- [ ] The highest-factor program runs to the right answer
- [ ] Changing a word in memory by the switches changes the program as it runs

**Leads to:** E2, F1.

---

#### E2 · Memory technologies (1940s–1970s)

**What it is.** The hard part of early computers was memory. Each kind is its own Bench, side by side:
- **Mercury delay line** (EDSAC, UNIVAC): bits as sound pulses traveling down a tube of mercury and being re-sent at the end. Memory is a loop in time: you wait for your bit to come around.
- **Williams tube** (Baby): bits as charged dots on a CRT, refreshed constantly.
- **Drum** (1950s): a spinning magnetic cylinder; again, you wait for it to come around.
- **Magnetic core** (Whirlwind, 1953, then nearly every computer until the 1970s): tiny ferrite rings on a grid of wires, each holding one bit by its direction of magnetism. It kept its data with the power off. Reading a bit erased it, so every read was followed by a write.

**How it works (core).**
1. Each core sits where an X wire and a Y wire cross.
2. Half the needed current on X and half on Y: only the one core at the crossing gets enough to flip.
3. To read, try to flip it to 0. If it was 1, it flips, and a pulse appears on the sense wire.
4. That read destroyed the 1, so the machine writes it back.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| addresses and data from the CPU | the memory's own drive circuits | sound, charge, magnetism | **the point of the branch** | bits back to the CPU |

**Versions:** `v1` **mercury delay line.** `v2` **Williams tube.** `v3` **drum.** `v4` **magnetic core (1953).** Each is a version of one memory Bench, so switching shows the same 32 words held four different ways.

**The message:** The message held four ways: circulating as sound, as dots on a tube, on a spinning drum, in cores.

**Mission:** Keep a message safe through a power cut. Only core survives. **The wall:** Small and costly; there's nowhere to keep thousands of messages.

**On the bench:** a mercury tube with pulses traveling; a Williams tube; a drum; a 16 × 16 core plane under a magnifier.

**Build:** each memory working with real latency behavior (waiting for the bit to come around on delay lines and drums); core with half-currents, sense pulses and write-back.

**Done when:**
- [ ] Reading from a delay line waits for the bit's turn, and the wait shows
- [ ] Reading a core plane destroys and rewrites, visibly
- [ ] A side-by-side shows access time and size for all four

**Leads to:** F, G, J.

---

#### E3 · The transistor and the integrated circuit (1947, 1958–1959)

**What it is.** At Bell Labs in December 1947, Bardeen, Brattain and Shockley made the transistor: a solid switch with no vacuum and no glowing filament, far smaller and cooler than a tube. In 1958 to 1959, Kilby (Texas Instruments) and Noyce (Fairchild) put many transistors and their wiring on one piece of silicon: the integrated circuit.

**How it works.**
1. In a transistor, a small current or voltage at the base (or gate) controls a larger current through it: on or off.
2. Transistors make the same gates as relays and tubes.
3. On a chip, they're made together, with wiring printed between them in layers.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| voltages | transistors | voltages | flip-flops, later on-chip memory | voltages |

**The message:** The same gates that will route messages, now tiny and cool.

**Mission:** Build the *message waiting* flag three ways (relays, tubes, transistors) and compare size, power and speed. **The wall:** Still one part at a time, wired by hand: it has to become a chip.

**On the bench:** a transistor, opened; the same NAND gate as relays, tubes and transistors side by side, with size, power and speed for each; a zoom from a chip down to its gates.

**Build:** the three-way NAND comparison with real figures; a chip zoom.

**Done when:**
- [ ] One NAND gate shows as relays, tubes and transistors, with matching behavior and real differences in speed, size and power

**Leads to:** J1, G2.

---

#### E4 · Magnetic tape and the first disk: UNIVAC (1951) and RAMAC (1956)

**What it is.** **UNIVAC I**, the first commercial computer in the US, kept data on reels of **magnetic tape** (metal tape at first). Tape is read in order, so finding one record means winding past everything before it. IBM's **RAMAC** (the 350 disk unit, 1956) put fifty 24-inch platters on one spindle with an arm that could move to any platter and track: about 5 million characters, any of them reachable directly.

**How it works.**
1. **Tape:** records lie one after another. To read record 900, wind past 899 records. Updating meant reading one tape and writing a new one.
2. **Disk:** the arm moves to the platter, then to the track; wait for the record to spin under the head; read it.
3. Either way, bits are stored as the direction of magnetization on a moving surface (as on E2's drum).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| records from the CPU | the drive's controller | magnetized surface | **tape reels; disk platters** | records back to the CPU |

**Versions:** `v1` **UNIVAC's tape (1951).** `v2` **IBM RAMAC's disk (1956).**

**The message:** An archive of thousands of messages; finding one.

**Mission:** Find a message from last March, on tape and on disk. **The wall:** Tape must be read in order; the disk can jump.

**On the bench:** a tape drive with two reels and a vacuum column; the RAMAC's stack of platters with its moving arm; a timer.

**Build:** a tape holding 1,000 records with real winding time; a disk with seek, rotation and read; the same lookup done on both, side by side.

**Done when:**
- [ ] Finding record 900 on tape shows the full wind, and on disk a single seek
- [ ] An update on tape needs a whole new tape written; on disk, one record is rewritten in place

**Leads to:** F3 (batch jobs on tape), G5 (Unix's disk), Z.

---

### Branch F — Programming

#### F1 · Front panels and machine code (1950s–1970s)

**What it is.** The program is numbers in memory, so you put it in by hand: set a row of toggle switches to an address, press **Load Address**, set the switches to a value, press **Deposit**, and repeat. The lights show the registers. You load a tiny loader by hand, and that loader reads the real program from paper tape.

**How it works.**
1. Set the address on the switches, and press Load Address.
2. Set the word, press Deposit; the address moves forward by one.
3. Repeat for each word of the loader.
4. Set the start address, and press Run.
5. The loader reads the tape (A7) into memory, and jumps to it.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| toggle switches | the CPU | the front panel's lights | core | lights |

**The message:** Toggle the message's bytes into memory by hand, then run a program that prints it on the teletype.

**Mission:** Make the machine print *HI* on the teletype, entering everything by switches. **The wall:** Slow and error-prone: it needs names instead of numbers.

**On the bench:** a minicomputer front panel (PDP-8 style: 12 switches, register lights).

**Build:** a small 12-bit machine with a few instructions; toggle in a loader by hand; the loader reads a tape from A7.

**Done when:**
- [ ] A hand-toggled loader reads a punched tape and runs the program on it

**Leads to:** F2.

---

#### F2 · The assembler (late 1940s–1950s)

**What it is.** Writing `TAD 0100` instead of `1100 0100 0000`. An assembler is a program that turns short names into machine code and keeps track of addresses by labels. EDSAC's initial orders already read short letter codes, an early form of this.

**How it works.**
1. **Pass 1:** read the source, count addresses, and note where each label lands.
2. **Pass 2:** turn each line into its number, filling in label addresses.
3. Output: the machine code, plus a **listing** (each line beside its address and code) and a **symbol table**: the papers engineers read by hand to find bugs.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| source on tape or cards | the assembler program | text in, numbers out | tape, cards | code, listing, symbol table |

**Versions:** `v1` **EDSAC's initial orders (1949):** single letters for operations, decimal addresses turned into binary while loading. `v2` **a two-pass assembler with labels, listings and a symbol table.**

**The message:** The print-the-message program, written in names and labels.

**Mission:** Rewrite the print program with labels and a loop. **The wall:** Still tied to one machine's instructions.

**On the bench:** source on the left; listing and symbol table on the right; machine code loading into F1's machine.

**Build:** a two-pass assembler for F1's machine; listings; a symbol table; errors (an undefined label).

**Done when:**
- [ ] A program with labels and a loop assembles, loads and runs on F1
- [ ] The listing matches the memory contents word for word

**Leads to:** F3.

---

#### F3 · Batch processing, punched cards and FORTRAN (1950s–1960s)

**What it is.** Big machines like the IBM 704 and 7090 were too expensive to sit idle while a person thought. You punched your program on cards at a **keypunch**, handed the deck to an operator, and came back hours later for a printout. **FORTRAN** (IBM, 1957) let scientists write formulas instead of machine code.

**How it works.**
1. Type each line onto one card at the keypunch (one line, one card, 80 columns).
2. Add control cards (job name, "compile this," "run this").
3. Hand in the deck. The operator stacks decks into a queue.
4. The machine runs one job after another: compile, load, run, print.
5. Pick up your printout from a pigeonhole. One typo means another wait.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a keypunch | a mainframe, one job at a time | card decks carried by hand | cards, magnetic tape | line printer paper |

**The message:** A card deck prints a mailing list; you get it back hours later.

**Mission:** Print letters to 50 people. One typo costs a whole wait. **The wall:** The waiting is what pushed time-sharing.

**On the bench:** a keypunch, a deck, an operator's in-tray, the mainframe, a line printer, pigeonholes; a clock showing turnaround.

**Build:** a keypunch; a tiny FORTRAN-like compiler to F1's machine (or a real FORTRAN subset in an interpreter); a job queue; a typo costing a full round trip; turnaround time on screen.

**Done when:**
- [ ] A deck compiles, runs and prints
- [ ] A one-card typo returns an error printout after the full wait, and the cost shows

**Leads to:** G. The waiting is what pushed time-sharing.

---

#### F4 · IBM System/360 and the byte (1964)

**What it is.** Before 1964, every computer model had its own instructions, and moving to a bigger machine meant rewriting your programs. IBM's **System/360**, announced in April 1964, was a family of machines, from small to large, that all ran the same programs. It made the **8-bit byte** the unit of memory, addressed byte by byte, which almost every computer since has done. Smaller models carried out the same instructions more slowly using **microcode**: little programs inside the processor.

**How it works.**
1. Memory is a row of bytes, each with its own address. Words are 4 bytes; characters are one byte each (in IBM's EBCDIC code).
2. Every model has the same 16 general registers and the same instructions.
3. A big model does an instruction directly in hardware. A small model runs a microcode routine for it, giving the same result more slowly.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| cards, tape, terminals | a family of CPUs, some microcoded | channels to devices | byte-addressed core, disks, tape | printers, terminals |

**The message:** The message as bytes; the same program moves from a small model to a big one.

**Mission:** Move your mailing program to the bigger model without changing it. **The wall:** Still one central machine, still batch.

**On the bench:** a small model and a large model side by side, the same program loaded into both; a byte-addressed memory view.

**Build:** a small subset of System/360 instructions; one program run on a microcoded small model and a direct large model; the same result, different step counts.

**Done when:**
- [ ] The same program gives byte-identical results on both models, and the step counts differ
- [ ] The memory view shows a word as 4 addressed bytes

**Leads to:** J1, H4 (TCP numbers bytes), Z.

---

### Branch G — Interactive computing and time-sharing

#### G1 · Whirlwind, SAGE and the light gun (1950s)

**What it is.** MIT's **Whirlwind** was built to work in real time: answer immediately, not in a batch. Its descendant, the **SAGE** air defense network, had operators watching radar tracks on round CRT screens and pointing at them with a **light gun**.

**How it works.**
1. The CRT draws each point one after another, very fast, over and over.
2. The light gun has a photocell. When the beam passes under it, it fires a pulse.
3. The computer knows which point it was drawing at that instant, so it knows what was picked.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a light gun, switches | Whirlwind / AN/FSQ-7 | radar data over phone lines | core | a vector CRT |

**The message:** Radar track messages arrive over phone lines and are drawn on the screen; the light gun picks one.

**Mission:** Pick the right track before it leaves the screen. **The wall:** Huge, military, one purpose.

**On the bench:** a round CRT drawing points, a light gun, tracks moving.

**Build:** a point-drawing CRT with a visible beam in slow motion; a light gun selecting by timing.

**Done when:**
- [ ] Clicking a track selects it by beam timing, shown in slow motion

**Leads to:** G2, I1.

---

#### G2 · TX-0, PDP-1 and Spacewar! (1956–1962)

**What it is.** Transistor machines small and cheap enough that one person could sit at them. Hackers at MIT used the **PDP-1** (1959–1960) for **Spacewar!** (1962), one of the first video games, played on its CRT.

**How it works.** One person, one machine, immediate feedback: type, run, watch. The display is drawn point by point, like G1.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a typewriter, switches, control boxes | a transistor CPU | direct | core, paper tape | a CRT |

**The message:** Side station: one person at the machine. Type a message and it's on the screen at once.

**Mission:** Type a message and see it on the scope immediately; then play Spacewar. **The wall:** One person at a time on a machine that costs a fortune.

**On the bench:** a PDP-1 console, its round CRT, two control boxes.

**Build:** a playable Spacewar! (two ships, the star's gravity, torpedoes), drawn point by point on the CRT model.

**Done when:**
- [ ] Two players can play Spacewar! with its gravity

**Leads to:** G3.

---

#### G3 · CTSS: time-sharing (MIT, 1961)

**What it is.** Fernando Corbató's **Compatible Time-Sharing System** gave many people at many terminals the feeling of their own computer by switching between them many times a second. This is where the message line (A7's teletype) meets the calculation line (the mainframe).

**How it works.**
1. Several teletypes connect to one machine.
2. A **clock interrupt** fires every few tens of milliseconds.
3. On each interrupt, the **scheduler** saves the running user's state, picks the next user who's ready, and restores theirs.
4. Users waiting on their slow terminal aren't scheduled until they type.
5. Each user sees their own session, and none can see the whole machine.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| teletypes (A7) | one mainframe, sliced | serial lines into the machine | core and disk, swapped per user | each user's teletype |

**Versions:** `v1` **the 1961 demonstration:** a few terminals on one IBM 709. `v2` **daily service (from 1963):** many users, disk storage per user, the scheduler under real load.

**The message:** People on the same machine leave each other messages: the MAIL command (about 1965) holds it in the other person's file until they log in.

**Mission:** Leave a message for a colleague who logs in later. **The wall:** Only people on the same computer can reach each other.

**On the bench:** four Model 33s (the carried part), the central machine, a scheduler view with time slices.

**Lenses:**
- **Inside:** the scheduler's time slices as colored bars; state saved and restored.
- **Wire:** four serial lines at once.
- **Paper:** one row per clock tick: who's running, who's waiting, who's ready.

**Build:** a scheduler with interrupts and round robin; per-user state; slowdown as users are added (each one's compile slows the others).

**Done when:**
- [ ] Four users each run their own program and see only their own output
- [ ] Adding a heavy user visibly slows everyone else

**Leads to:** G4, G5.

---

#### G4 · Multics (1965–1969)

**What it is.** MIT, Bell Labs and GE set out to build a computer utility: always on, shared like electricity. Multics introduced the hierarchical file system (directories inside directories), protection rings and dynamic linking. It was big and late; Bell Labs left the project in 1969, and two of its people went on to make Unix.

**How it works (the part to feel).** Files in a tree of directories, with paths like `>udd>project>file`. Every file and segment has access rules. Memory and files are the same kind of thing (segments).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| terminals | a GE-645 | serial lines | segments, disk | terminals |

**The message:** Mail and files in a shared tree with access rules: a message only its recipient can read.

**Mission:** Put a message where only your friend can read it. **The wall:** Big and slow to arrive.

**On the bench:** a directory tree you can walk, with access rules on each node.

**Build:** a small hierarchical file system with paths and access lists.

**Done when:**
- [ ] Paths resolve through the tree; a file with no access is refused

**Leads to:** G5.

---

#### G5 · Unix (Bell Labs, 1969–1973)

**What it is.** Ken Thompson and Dennis Ritchie built a small time-sharing system, first on a PDP-7 in 1969, then on a PDP-11, with teletypes as the terminals. The First Edition manual came out in 1971; **pipes** arrived in 1973; Unix was rewritten in **C** in 1973. Small programs, plain text, everything is a file, and commands short enough to type on a 10-character-a-second teletype.

**How it works.**
1. You log in on a terminal (a **tty**, after teletype). The system starts a **shell** for you.
2. The shell reads a line, finds the program, **forks** a copy of itself, and the copy **execs** the program.
3. The program reads standard input and writes standard output, which by default is your tty.
4. A **pipe** connects one program's output to the next one's input: `who | wc -l`.
5. Devices are files: writing to `/dev/tty2` prints on someone else's teletype.
6. `who` lists who's logged in on which tty; `ps` lists the running processes; `ed` edits a line at a time, printing almost nothing, because printing cost time.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| Model 33 teletypes | a PDP-11 | serial lines | disk: one tree of files | the paper roll |

**Versions:** `v1` **First Edition (1971).** `v3` **Third Edition (1973):** pipes. `v4` **Fourth Edition (1973):** the kernel rewritten in C. `v6` **Sixth Edition (1975):** the version in Lions' commentary. `v7` **Seventh Edition (1979):** the Bourne shell, UUCP.

**The message:** `mail user` leaves it in their mailbox file; `write user` prints it on their terminal now; a pipe can send it through a script; a script run by the clock can answer it.

**Mission:** Send mail to another user. Then set up a script that answers while you're asleep. **The wall:** Only people on this machine: it needs a network.

**On the bench:** a PDP-11, several Model 33s (carried from A7), a disk pack.

**Lenses:**
- **Use:** log in on a teletype; `ls`, `who`, `ps`, `ed`, `cat`, pipes; at real 10-character speed or fast.
- **Inside:** fork and exec, processes as boxes, file descriptors as wires, a pipe as a buffer between two processes, the scheduler from G3.
- **Code:** a tiny C compiler or a C subset, plus `cc`.

**Build:** a small Unix-like kernel in the simulation: processes, fork/exec, file descriptors, pipes, a tree file system, ttys; a shell; `ls`, `cat`, `who`, `ps`, `ed`, `wc`. Compare it with the real thing via SIMH (Part 5).

**Done when:**
- [ ] Two users log in on two teletypes; `who` shows both, and `ps` shows their processes
- [ ] `who | wc -l` prints 2, and the Inside lens shows the pipe between the two processes
- [ ] Writing to the other user's `/dev/tty` prints on their roll

**Leads to:** Z (the 1986 lab), with SCCS and C.

---

#### G6 · SCCS: the first version control (Bell Labs, 1972)

**What it is.** Marc Rochkind's **Source Code Control System** kept every version of a file in one history file. You checked a file out to edit it (locking it so others couldn't), and checked it back in with a comment. Any old version could be rebuilt.

**How it works.**
1. A file's history is stored as interleaved changes in one file (an SCCS "s-file"), each change tagged with its version and author.
2. `get` builds any version by including the lines that belong to it.
3. `get -e` locks the file for you; `delta` adds your change as a new version and unlocks it.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| terminal commands | the SCCS tools on Unix | files | the s-file | any version, rebuilt |

**The message:** A letter written by several people: each version is kept, and any old one can be rebuilt.

**Mission:** Two people edit the same letter. The lock stops one overwriting the other; rebuild yesterday's version. **The wall:** Locks make people wait their turn.

**On the bench:** a source file, its s-file opened up with interleaved versions, two users trying to edit it.

**Build:** `get`, `get -e` (lock), `delta`, `prs` (history); the interleaved storage made visible.

**Done when:**
- [ ] Three deltas later, any old version rebuilds exactly
- [ ] A second user's `get -e` on a locked file is refused

**Leads to:** Z.

---

### Branch H — Networks

#### H1 · Packet switching (1960s)

**What it is.** Paul Baran (RAND) and Donald Davies (UK, who coined the word "packet") separately proposed cutting messages into small blocks that travel independently through a mesh of nodes, each node passing them along: store and forward. A network with no single circuit could survive losing nodes.

**How it works.**
1. A message is cut into packets, each with its destination and its number.
2. Each node stores an arriving packet and forwards it toward the destination by its table.
3. Packets may take different paths and arrive out of order.
4. The receiver puts them back in order by number.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a message | nodes that store and forward | packets on links | each node's buffer | the reassembled message |

**The message:** The message cut into packets, each finding its own way.

**Mission:** Get the message through when two links are cut mid-send. **The wall:** An idea until someone builds the network.

**On the bench:** a mesh of 8 nodes; packets as moving blocks; links you can cut.

**Build:** a packet simulator with routing tables; cutting links reroutes; reassembly in order.

**Done when:**
- [ ] A message arrives whole even after two links are cut mid-send

**Leads to:** H2.

---

#### H2 · ARPANET (1969)

**What it is.** The US research network. Each site's computer connected to a small dedicated computer, an **IMP** (a Honeywell DDP-516), which did the packet switching. The first message went from UCLA to SRI on 29 October 1969: the system crashed after "LO" of "LOGIN."

**How it works.**
1. A host hands a message to its IMP.
2. The IMP cuts it into packets and forwards them across 50 kbit/s leased lines to other IMPs.
3. The destination IMP reassembles and hands it to its host.
4. Hosts talk by NCP, the first host-to-host protocol (replaced by TCP/IP in 1983).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| host computers | IMPs | packets on leased lines | IMP buffers | messages between hosts |

**The message:** From one site's computer to another's, through IMPs. In 1971, email between machines, with `@`.

**Mission:** Log in from UCLA to SRI, then send the first mail between machines. **The wall:** One network, one protocol.

**On the bench:** the 1969 map (UCLA, SRI, UCSB, Utah), IMPs, a host terminal at UCLA.

**Build:** four hosts and IMPs; typing L, O, G at UCLA, each echoed from SRI; the crash after O, as a fun replay.

**Done when:**
- [ ] Typed characters travel host → IMP → IMP → host and echo back
- [ ] The Then panel tells the "LO" story

**Leads to:** H3, H4, H6.

---

#### H3 · Ethernet (Xerox PARC, 1973)

**What it is.** Bob Metcalfe's local network: every machine on one shared coaxial cable. Anyone can send when it's quiet. If two send at once, both hear the **collision**, stop, wait a random time, and try again (CSMA/CD).

**How it works.**
1. Listen: is the cable quiet?
2. Send the frame (destination address, source address, data, check).
3. While sending, listen for a collision.
4. On collision: send a jam signal, stop, wait a random backoff that grows after each collision, retry.
5. Every machine sees every frame and keeps only those addressed to it.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| workstations | each one's network interface | one shared cable | frame buffers | frames to the right machine |

**Versions:** `v1` **experimental Ethernet (1973):** about 3 Mbit/s on thick coax. `v2` **10 Mbit/s Ethernet (1980):** the DEC, Intel and Xerox standard.

**The message:** Frames on one shared cable inside a building.

**Mission:** Send while everyone else is sending. **The wall:** Local only.

**On the bench:** a coax cable with taps, several workstations, signals traveling down the cable at a visible speed.

**Build:** a CSMA/CD simulation with real propagation delay; collisions and backoff; load vs. throughput graph.

**Done when:**
- [ ] Two stations sending at once collide, back off and both get through
- [ ] Throughput falls as load rises, on a live graph

**Leads to:** H4, Z.

---

#### H4 · TCP/IP (1974 paper; the switch on 1 January 1983)

**What it is.** Vint Cerf and Bob Kahn's protocols for joining different networks into one internet. **IP** moves packets from network to network with no promises. **TCP**, on top, gives two programs a reliable, ordered stream by numbering bytes, acknowledging them, and resending what's lost. On 1 January 1983, ARPANET switched from NCP to TCP/IP.

**How it works.**
1. **Handshake:** SYN, SYN-ACK, ACK, agreeing on starting numbers.
2. Data is sent in segments, each numbered by byte.
3. The receiver acknowledges what it has. Anything unacknowledged in time is sent again.
4. A window limits how much can be in flight.
5. IP carries each segment hop by hop through routers, across Ethernet, leased lines or radio.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| programs | each host's network stack, routers | IP packets over any network | send and receive buffers | a reliable byte stream |

**Versions:** `v1` **the 1974 design:** one protocol doing both jobs. `v2` **TCP and IP split (1978):** reliability on top, delivery underneath. `v3` **the switch on 1 January 1983:** ARPANET runs on TCP/IP alone.

**The message:** Reliable delivery across different networks: every byte numbered, acknowledged, resent if lost.

**Mission:** Deliver the message over a link that loses one packet in five. **The wall:** Addresses are numbers people can't remember: it needs names.

**On the bench:** two hosts on two different networks (an Ethernet and a leased line) with a router; a lossy link knob.

**Lenses:**
- **Wire:** every segment, with its sequence number and ack, on a sequence diagram.
- **Paper:** each side's sequence number, ack number and window, step by step.

**Build:** the handshake, sequence numbers, acks, retransmission on loss, a window; IP forwarding across two networks.

**Done when:**
- [ ] A file crosses a link with 20% loss and arrives byte-identical
- [ ] The sequence diagram shows each lost segment being resent

**Leads to:** Z.

---

#### H5 · Modems over the phone line (1962 onward)

**What it is.** The phone network carried sound, so to send bits you turned them into tones. The **Bell 103** modem (1962) sent 300 bits a second as two pairs of tones. Early ones were **acoustic couplers**: you pressed the phone handset into rubber cups.

**How it works.**
1. Each 1 or 0 becomes one of two tones (frequency-shift keying).
2. The two directions use different tone pairs, so both can talk at once.
3. The far modem hears the tones and turns them back into bits.
4. The bits are start-stop characters, exactly like A5.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a terminal's serial bits | the modem | sound tones over a voice line | none | serial bits at the far end |

**The message:** The message as tones over the phone line, from home.

**Mission:** Send your message from home at 300 baud through a noisy line. **The wall:** Slow, and noise garbles it.

**On the bench:** an acoustic coupler, a phone handset (from B1), a terminal, the dial (from B3).

**Build:** FSK tones you can hear; dial the far computer; text at 300 baud; line noise causing garbage characters.

**Done when:**
- [ ] Typed text crosses as audible tones and prints on the far side
- [ ] Noise causes visible garbled characters

**Leads to:** H6.

---

#### H6 · Email, UUCP and Usenet (1971–1980)

**What it is.** Ray Tomlinson sent the first networked email in 1971 and chose the **@** sign to separate user from host. **UUCP** (1978–79) let Unix machines call each other over phone modems at night to pass along mail and files. **Usenet** (1979–80) passed discussion posts from machine to machine the same way.

**How it works (UUCP).**
1. Mail for another machine is queued.
2. At night, when calls were cheap, the machine dials its neighbor (H5) and passes the queue.
3. The neighbor passes on what isn't for it. Addresses list the path: `host1!host2!user`.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| mail typed at a terminal | each Unix machine | modem calls at night | spool queues | mail in the recipient's mailbox |

**The message:** Queued, then passed machine to machine on nightly calls.

**Mission:** Get mail to someone three machines away by tomorrow morning. **The wall:** You have to know the whole path: it needs `@` and names.

**On the bench:** four Unix machines, phone lines, a night-time clock, spool queues.

**Build:** mail with `@` on ARPANET hosts; UUCP bang-path routing with nightly calls; a Usenet post spreading.

**Done when:**
- [ ] A bang-path letter hops through two machines over two nights and arrives

**Leads to:** Z.

---

#### H7 · Sockets: Unix meets TCP/IP (4.2BSD, 1983)

**What it is.** At Berkeley, Unix grew into BSD. **4.2BSD** (1983) built TCP/IP into the Unix kernel and gave programs **sockets**: a network connection a program can read and write with the same calls it uses for a file. Unix and the internet became one system.

**How it works.**
1. A server makes a socket, binds it to a port, listens, and accepts a connection.
2. A client makes a socket and connects to the server's address and port (the TCP handshake from H4).
3. Each side gets a file descriptor. `read` and `write` on it move bytes through TCP.
4. To a program, the network is now just another file.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| programs on two Unix machines | each kernel's TCP/IP stack | Ethernet (H3) | socket buffers | bytes at the other program |

**The message:** A program writes the message into a socket the way it writes a file.

**Mission:** Write a tiny program that sends a message to a program on another machine. **The wall:** Every program invents its own way of talking: it needs one shared protocol.

**On the bench:** two Unix machines (G5's) on an Ethernet (H3), each with a terminal.

**Lenses:**
- **Inside:** the socket as a file descriptor joined to TCP's buffers.
- **Wire:** the handshake and the data, from H4's Wire lens.

**Build:** sockets on G5's kernel over H4's stack; an echo server and a client; `rlogin`-style remote login.

**Done when:**
- [ ] A client's `write` on a socket arrives as the server's `read`, through a visible TCP handshake
- [ ] Logging in remotely gives a shell on the other machine

**Leads to:** I5, Z.

---

#### H8 · DNS: names instead of numbers (1983–1987)

**What it is.** Before DNS, one file listing every host's name and address (`HOSTS.TXT`) was copied around by hand, and it couldn't keep up. Paul Mockapetris's **Domain Name System** (1983) put names in a tree (`.com`, `.edu`, `.ch`, then each organization's part), with each part answered by its own servers.

**How it works.**
1. To find `info.cern.ch`, ask a root server: who answers for `.ch`?
2. Ask that server: who answers for `cern.ch`?
3. Ask CERN's server: what's the address of `info.cern.ch`?
4. Keep the answer for a while (caching), so the next lookup is instant.
5. If the machine moves, only CERN's server changes, and everyone finds it by the same name.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a name | resolvers and name servers | small UDP messages over IP | each server's zone; caches | an IP address |

**The message:** Addressed to a name, not a number, so it still arrives when the far machine moves.

**Mission:** Send your message to `friend@host.example` instead of a number. Then the host moves to a new address, and the next message still arrives. **The wall:** Messages still have to be sent to someone. What about putting something up once, for anyone to read?

**On the bench:** a tree of name servers on a map, a resolver, a cache with countdown timers; the old `HOSTS.TXT` beside it.

**Lenses:**
- **Wire:** each query and answer, step by step down the tree.
- **Paper:** the lookup as rows: asked whom, asked what, got what, cached for how long.

**Build:** root, top-level and organization servers; a resolver that walks the tree; caching with expiry; moving a host.

**Done when:**
- [ ] A lookup walks root → top level → organization and returns the right address
- [ ] A second lookup comes from the cache
- [ ] Moving a host changes only its own server, and new lookups follow it

**Leads to:** H9.

---

#### H9 · The Web (CERN 1989–1991; Mosaic 1993)

**What it is.** Tim Berners-Lee proposed it at CERN in March 1989, had it running by the end of 1990, and announced it in August 1991. Three small pieces: a **URL** names a document anywhere; **HTML** writes a page with links in it; **HTTP** fetches it. HTTP is just lines of ASCII text over a socket (H7), each ending in carriage return and line feed. In 1993 NCSA's **Mosaic** showed pictures inside the page, and the Web spread.

**How it works.**
1. You follow a link: `http://info.cern.ch/hypertext/WWW/TheProject.html`.
2. The browser looks up `info.cern.ch` by DNS (H8).
3. It opens a TCP connection to port 80 (H4, H7).
4. It sends `GET /hypertext/WWW/TheProject.html HTTP/1.0`, then a blank line. Every line ends with CR LF.
5. The server answers `HTTP/1.0 200 OK`, a few header lines, a blank line, then the HTML.
6. The browser draws the page with its fonts (I6), and each link is another URL.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| keyboard, mouse, a URL | browser and server programs | HTTP text over TCP/IP | the server's files | the drawn page |

**Versions:** `v1` **CERN's first web (1991):** text pages and links. `v2` **Mosaic (1993):** images inside the page.

**The message:** It doesn't have to be sent at all. You put it up once at a URL, and anyone can come and read it.

**Mission:** Publish your message as a page with a link to your friend's page; then have your friend fetch it by its URL. **The wall:** None in this history: this is where the line reaches the present.

**On the bench:** a NeXT-style server machine and a browser; the HTTP conversation in a terminal beside it.

**Lenses:**
- **Wire:** the whole HTTP exchange as raw text, CR LF visible, inside TCP segments.
- **Code:** the HTML of the page, editable live.

**Build:** a tiny HTTP/1.0 server and browser on the G5/H7 machines; DNS lookups through H8; an HTML subset (headings, paragraphs, links, images in `v2`); the raw text visible in the Wire lens.

**Done when:**
- [ ] Following a link does DNS, TCP and `GET`, and the raw text shows every CR LF
- [ ] An edited page is fetched fresh by the other browser

**Leads to:** N.

---

### Branch I — Screens and input

#### I1 · Video terminals and the VT100 (1970s; VT100 in 1978)

**What it is.** The glass teletype: a CRT screen instead of paper, at 9,600 baud instead of 110. DEC's **VT100** set the standard for **escape sequences**, codes that start with the ESC character and tell the terminal to move the cursor, clear the screen or change attributes. Full-screen editors like `vi` became possible.

**How it works.**
1. Plain characters are drawn at the cursor, which moves right.
2. CR and LF still do what they did on paper (A6).
3. `ESC [ row ; col H` moves the cursor; `ESC [ 2 J` clears the screen.
4. The screen is a grid of character cells, drawn from a character ROM (a font).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a keyboard | the terminal's own microprocessor | serial | the screen's character memory | a CRT of text |

**Versions:** `v1` **VT05 (1970):** a screen that acts like paper. `v2` **VT52 (1975):** cursor control by escape codes. `v3` **VT100 (1978):** the escape sequences that became the standard.

**The message:** You compose on a full screen and edit anywhere in it.

**Mission:** Fix a word in the middle of your message without retyping. In `v1` you can't. **The wall:** Text only, one font.

**On the bench:** a VT100, its character ROM opened up as pixel glyphs, a serial line to G5.

**Build:** an 80 × 24 terminal; the common VT100 escape sequences; a tiny full-screen editor using them.

**Done when:**
- [ ] A program draws a box and moves the cursor using only escape sequences
- [ ] The same session works on G5 instead of a Model 33

**Leads to:** Z.

---

#### I2 · Sketchpad and the light pen (1963)

**What it is.** Ivan Sutherland's **Sketchpad** on the TX-2 let you draw on the screen with a light pen, with shapes that kept their constraints (lines staying parallel, copies following their master). The start of graphical interfaces and object-oriented drawing.

**How it works.** The light pen finds points by beam timing (like G1). Drawn shapes are stored as objects with constraints, and the program re-solves the constraints when you move something.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a light pen, buttons | the TX-2 | direct | shapes and constraints in memory | a vector CRT |

**The message:** Side station: draw a diagram to go with the message.

**Mission:** Draw a map to your house with the light pen. **The wall:** One machine in a lab.

**On the bench:** a vector CRT, a light pen, a button box.

**Build:** draw lines and circles with a light pen; constraints (parallel, equal length); a master shape with instances.

**Done when:**
- [ ] Moving a master shape moves all its instances; constrained lines stay parallel

**Leads to:** I3, I4.

---

#### I3 · Engelbart's mouse and the 1968 demo

**What it is.** Douglas Engelbart's team at SRI showed the **mouse**, windows, hypertext links, shared screens and video calls in one 90-minute live demo on 9 December 1968.

**How it works.** The first mouse had two wheels at right angles. Moving it turned the wheels, and their counts became X and Y motion of a cursor.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a mouse, a chord keyset, a keyboard | the NLS system | video and a remote link | a structured document | screens, shared between sites |

**The message:** Point and click: pick the recipient, follow a linked note.

**Mission:** Open a linked note from inside a message. **The wall:** A demo, not a product.

**On the bench:** the wooden two-wheel mouse, opened; the five-key chord keyset; a split screen.

**Build:** a two-wheel mouse whose wheel counts drive the cursor; linked text you can follow.

**Done when:**
- [ ] Moving the mouse diagonally turns both wheels, and the counts match the cursor

**Leads to:** I4.

---

#### I4 · The Xerox Alto: bitmapped windows (1973)

**What it is.** A personal computer at Xerox PARC with a **bitmapped** screen (every pixel stored in memory), a mouse, overlapping windows, Ethernet (H3) and a laser printer. It's the model for the Mac and for the workstations to come.

**How it works.**
1. Screen memory holds one bit per pixel.
2. Drawing anything (text, a window, an icon) means setting bits in that memory.
3. **BitBLT** copies a rectangle of bits from one place to another, with a logic rule (copy, OR, XOR): the operation that makes windows, fonts and moving the cursor cheap.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| keyboard, mouse | the Alto | Ethernet | disk; screen memory | a bitmapped screen |

**Versions:** `v1` **the Alto (1973).** `v2` **the Xerox Star (1981):** icons, a desktop and documents for office workers.

**The message:** Compose with fonts in a window, send it over Ethernet, print it on a laser printer.

**Mission:** Write and print a formatted letter. **The wall:** Expensive, and almost never sold.

**On the bench:** an Alto with its portrait screen, a mouse; the screen's memory shown as a bit grid beside it.

**Build:** a bitmapped screen backed by a bit array; BitBLT; two overlapping windows; text from a bitmap font; Ethernet to a printer.

**Done when:**
- [ ] Dragging a window moves its bits by BitBLT, shown live in the bit grid

**Leads to:** I5.

---

#### I5 · Sun workstations (1982–1986)

**What it is.** A Unix workstation on a desk: Motorola 68000-family CPU, bitmapped screen, mouse, windows, Ethernet and TCP/IP built in, and **NFS** (1984) so files on one machine appear on another. "The network is the computer."

**How it works.** It's G5 (Unix) plus I4 (bitmaps and windows) plus H3 and H4 (Ethernet and TCP/IP), on one machine. NFS turns a file read into a network request to the server.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| keyboard, mouse | a 68000-family CPU | Ethernet, TCP/IP, NFS | local disk and the server's | a bitmapped screen with windows |

**The message:** A mail tool in a window; home files over NFS on any desk.

**Mission:** Read your mail from someone else's workstation. **The wall:** Names for machines are still kept in a file by hand: it needs DNS.

**On the bench:** a Sun with several windows open (a shell, an editor, mail).

**Build:** windows running G5 shells; NFS reads crossing H3; mail.

**Done when:**
- [ ] A file on the server opens on the workstation, and the Wire lens shows the NFS request

**Leads to:** Z.

---

#### I6 · Fonts, the Macintosh and PostScript (1970s–1985)

**What it is.** How a letter becomes dots on a screen or a page, in three steps. Terminals like the VT100 drew each character from a **character ROM**: a fixed grid of dots per character, one size. The Alto drew **bitmap fonts**: many typefaces, but each size drawn dot by dot. Apple's **Macintosh** (January 1984) brought the bitmapped screen, the mouse and windows to everyone, with **QuickDraw**, the code that draws every shape and letter into screen memory. Adobe's **PostScript** (1984) described each letter as an **outline** of curves that could be filled at any size; Apple's LaserWriter (1985) printed with it, and desktop publishing began. The code that turns "draw this letter here" into bits in screen memory is the ancestor of every graphics driver.

**How it works.**
1. **Character ROM:** the character code picks a row of a chip; each row of dots is read out as the CRT beam sweeps across that line of text.
2. **Bitmap font:** each character is a small picture, copied into screen memory with BitBLT (I4). A bigger size is a separate set of pictures.
3. **Outline font:** each character is curves (in PostScript, cubic Bézier curves). To draw it at any size, scale the curves, then fill in every pixel whose center falls inside them.
4. **Drawing code (QuickDraw, later the graphics driver):** programs ask for "this text, this font, here," and the drawing code writes the bits; the screen hardware shows whatever's in screen memory.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| character codes from programs | ROM lookup; drawing code; a PostScript interpreter in the printer | bits into screen memory or the printer's page memory | font ROMs, font files | the screen; the printed page |

**Versions:** `v1` **character ROM grids.** `v2` **bitmap fonts.** `v3` **outline fonts with PostScript.**

**The message:** The same message, drawn three ways: one grid at one size; picked typefaces at fixed sizes; smooth at any size, on screen and paper.

**Mission:** Print the same message at three sizes. In `v2`, the size you didn't draw comes out blocky; in `v3`, every size is smooth. **The wall:** None to the next station here: this is where letters stopped depending on the machine drawing them.

**On the bench:** a VT100's character ROM opened up as a grid; a Macintosh with a font menu; a LaserWriter; one letter magnified at each stage.

**Lenses:**
- **Inside:** the beam reading a ROM row; BitBLT copying a glyph; an outline scaled and filled pixel by pixel.
- **Code:** a few lines of PostScript drawing the message, editable.

**Build:** a character ROM with real 8×10-style glyph grids; a bitmap font in two sizes; a small outline renderer (straight lines and Bézier curves, filled by pixel centers); a tiny PostScript subset (`moveto`, `lineto`, `curveto`, `fill`, `show`).

**Done when:**
- [ ] One message shows correctly in all three versions
- [ ] Scaling a bitmap font looks blocky, and the outline font stays smooth, at the same size
- [ ] A short PostScript program prints the message on the simulated LaserWriter

**Leads to:** I5, N.

---

### Branch J — Chips and small machines

#### J1 · The microprocessor: Intel 4004 (1971)

**What it is.** A whole CPU on one chip: 4 bits, about 2,300 transistors, made first for a Busicom calculator.

**How it works.** The same fetch-decode-execute cycle as E1, now on one chip, with an external ROM holding the program and RAM holding the data.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| calculator keys | the 4004 | its 4-bit bus | ROM and RAM chips | a display or printer |

**Versions:** `v1` **the 4004 (1971):** 4 bits. `v2` **the 8008 (1972):** 8 bits. `v3` **the 8080 (1974):** the chip in the Altair.

**The message:** A whole processor in a box on a desk runs the message program.

**Mission:** On the 8080 (`v3`), print a message on the teletype. **The wall:** A chip with nothing around it: it needs memory and a way to load programs.

**On the bench:** the 4004 die, zoomable; the calculator board.

**Build:** a 4004 subset running a tiny calculator program; a die view showing which area does what.

**Done when:**
- [ ] The calculator adds two numbers on a simulated 4004

**Leads to:** J2, J3.

---

#### J2 · The UV-erasable EPROM (1971)

**What it is.** Intel's 1702 EPROM held a program that you could write electrically and erase by shining ultraviolet light through a quartz window on top of the chip. Engineers burned a program, tested it, erased it under a UV lamp for several minutes, and burned it again.

**How it works.**
1. Each bit is a transistor with a "floating gate" that can hold trapped charge.
2. Programming: a high voltage pushes electrons onto the floating gate, which stores a bit.
3. Erasing: UV light gives the trapped electrons enough energy to escape, so every bit goes back to its erased state.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| a programmer box | none (it's memory) | high-voltage pulses; UV light | **floating-gate charge** | bits read by the CPU |

**The message:** A message burned into a chip: a machine's start-up banner.

**Mission:** Change the banner: erase it under UV, then burn the new one. **The wall:** Minutes of UV for every change.

**On the bench:** the chip with its window, a programmer, a UV eraser box with a timer.

**Build:** burn a program; read it back; erase under UV (with the real wait, skippable); a cell-level view of charge on the gate.

**Done when:**
- [ ] Burn, run, erase, re-burn works, and the cell view shows charge leaving under UV

**Leads to:** J3.

---

#### J3 · The Altair 8800 (1975)

**What it is.** An Intel 8080 kit computer with a front panel of switches and lights, sold through a magazine cover. Bill Gates and Paul Allen wrote its BASIC. The start of personal computing.

**How it works.** Like F1: toggle in a program by switches, or load BASIC from paper tape through a teletype (A7).

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| switches; a teletype | the 8080 | the S-100 bus | RAM boards | lights; the teletype |

**The message:** Toggle in a program, or load BASIC from tape and `PRINT` the message.

**Mission:** Make the Altair print HELLO on the teletype. **The wall:** Hobbyists only, until machines came ready-made.

**On the bench:** the Altair, its lights and switches; a teletype beside it.

**Build:** an 8080 subset; toggle-in programs; a loader for a BASIC tape.

**Done when:**
- [ ] A toggled-in program blinks the lights in a pattern

**Leads to:** the personal computer line (beyond this tree).

---

### Z · The 1986 lab (where every branch meets)

**What it is.** A university or Bell Labs-style room in 1986. Five people share one Unix machine (a VAX running 4.3BSD), each on a VT100-style terminal. One person has a Sun workstation with windows, a mouse and mail. There's a line printer, an SCCS-managed project, an Ethernet to the Sun, and a modem for UUCP mail at night. Coffee while compiles run.

**How it works (what to feel).**
1. Everyone logs in on their own tty. `who` shows the room.
2. Each person edits their part of the project, checking files out and in with SCCS (G6).
3. Running `make` compiles; while five people compile at once, everyone's slows down (the G3 scheduler, at full load).
4. `ps` shows whose compile is eating the machine.
5. Someone prints their code with `lpr` to read it on paper, with a pen.
6. A race bug: an interrupt lands mid-update. Find it with the Paper lens, the way it was really found.
7. At night the room empties, and the one person left gets the whole machine. Compiles fly.
8. The Sun user reads mail that arrived over UUCP and TCP/IP.

| Input | Computing | Medium | Storage | Output |
| --- | --- | --- | --- | --- |
| VT100s, a Sun's keyboard and mouse | a VAX time-shared five ways; a Sun | serial lines, Ethernet, TCP/IP, modem | disks, SCCS files | screens, the line printer, mail |

**The message:** Everything at once: mail between the five users, UUCP out at night, the Sun reading it, `lpr` printing it.

**Mission:** A day in the lab: get the team's message to another university by morning. **The wall:** Names still kept by hand, and no way to just put something up for anyone to read: DNS and the Web.

**On the bench:** the whole room in 3D: desks, terminals, the VAX cabinet, the Sun, the printer, the coffee machine, a wall clock that runs from day into night.

**Build:** it reuses every carried part: G5's Unix and G3's scheduler, G6's SCCS, I1's terminals, I5's Sun, H3 and H4, H5 and H6, a `make`, an `lpr` queue to a line printer; a day-to-night clock with load falling at night; the race-bug exercise with its Paper trace.

**Done when:**
- [ ] Five sessions compile at once, and each is visibly slower than one alone
- [ ] At night with one user, the same compile is fast
- [ ] The race bug can be found from the Paper lens alone
- [ ] Everything on this Bench is a carried part from an earlier station

---

### N · Now: the stack today (shown, not simulated)

**What it is.** One annotated picture of how the same message moves today. Nothing here is simulated; every layer is a link back to the Bench it came from.

**The message, today, layer by layer:**

| Layer | Today | Came from |
| --- | --- | --- |
| Keys | a keyboard on a glass screen, still QWERTY | A3b |
| Characters | Unicode (ASCII grown to fit every language), sent as UTF-8 bytes | A6, F4 |
| The program | an app on an operating system descended from Unix | G5 |
| The connection | a socket | H7 |
| Sealed | encryption (TLS) on the connection | — |
| Reliable | TCP numbers and resends every byte | H4 |
| Addressed | IP packets, routed hop by hop | H1, H2, H4 |
| Names | DNS | H8 |
| Local link | Wi-Fi radio, or Ethernet | H3 |
| Every hop | routers receive and resend | A1, A2 |
| The request | HTTP, still lines of text ending in CR LF | H9, A6, A3b |
| Held | in RAM, then on disk (flash today) | E2, E4 |
| Drawn | outline fonts filled into pixels by a graphics chip and its driver | I6 |
| Shown | windows, a pointer | I3, I4 |
| Reply | the person, or a program that answers by itself | G5 |

**The message:** Every step is done by a machine except one: understanding, by the person reading it.

**On the bench:** the stack as one tall diagram; clicking any layer opens its ancestor's Bench.

**Build:** the diagram, with every row linked to its Bench.

**Done when:**
- [ ] Every row opens its ancestor Bench
- [ ] The Reading's chapter 17 links here

---

## Part 4. Build order

One branch at a time. After each phase, stop so Tabor can feel it before the next.

| Phase | Build | Why first |
| --- | --- | --- |
| 0 | The core (2.2), the message state (2.2b), the parts library basics (2.3), the six lenses (2.4) and the version switcher (2.4b), the mission engine (2.6), the Reading, the Map, and one Bench shell | Every station uses them; the message is what joins them; the Reading is how they're reached |
| 1a | Branch M, marks by hand (M1–M8) | Where it starts: a person makes every mark and does every step |
| 1 | Branch A, messages (A1–A3, A3b, A4–A7) | The roots, and the relay, the codes, tape and the teletype that everything carries forward |
| 2 | Branch B, switching (B1–B4) | The dial and relay switching, before logic |
| 3 | Branch D, logic (D1, D1b, D2–D7) and C, calculation (C1–C4) | Relays become gates; cards become programs |
| 4 | Branch E, memory and stored program (E1–E4) | The fetch-decode-execute cycle every later machine runs |
| 5 | Branch F, programming (F1–F4) and J, chips (J1–J3) | Front panels, assemblers, batch; the chip line |
| 6 | Branch G, interactive (G1–G6) | Time-sharing, where the two big lines meet; Unix and SCCS |
| 7 | Branch H, networks (H1–H7) and I, screens and input (I1–I6) | The network, the window and the font |
| 8 | Z, the 1986 lab | Everything carried into one room |
| 9 | H8 DNS, H9 the Web, and N, the stack today | The line reaches the present |

Every station is built with its adapter (2.2b) and its mission (2.6) from the start, not added later.

---

## Part 5. Outside things to set beside it

- ***Code: The Hidden Language of Computer Hardware and Software*, Charles Petzold (2nd edition, 2022).** The spine of Branches A, B and D: from Morse code and telegraph relays up to a working computer. Read a chapter, then use its Bench.
- ***The Elements of Computing Systems* ("Nand to Tetris"), Nisan and Schocken.** Building a computer from one gate up to an OS, with its own simulators. A second path through D, E and F.
- **SIMH.** Emulates real historic machines (PDP-8, PDP-11, VAX and more). Run real Unix V6 or 4.3BSD beside G5 and Z to check them against the real thing.
- ***Lions' Commentary on UNIX 6th Edition*** (1977). The real V6 kernel source, walked line by line: a paper trace of a whole operating system.
- **The Computer History Museum's online collections and oral histories.** For each station's Then panel.

---

## Part 6. Done for the whole thing

- [ ] Every station in Part 3 meets its own Done-when list
- [ ] Every carried part in 1.3 is the same object wherever it appears
- [ ] Every Bench shows all six lenses (Code says "not programmable" where it isn't) and the five changing things
- [ ] Every simplification is named in its Then panel
- [ ] From the Map, you can follow any part from where it was born to the 1986 lab
- [ ] Every ▶ link in `history-of-computing.md` opens its Bench (and its version), and every station and version is linked from the Reading
- [ ] One message can be started at M2 and carried, station by station, all the way to H9, keeping its place at every switch, with its whole trail visible
- [ ] Every step a machine can't do is done by a visible person, timed realistically
- [ ] Every mission can be finished with the machine as it was, and its wall shows with numbers from the run
- [ ] Learn mode walks M1 to N in order; Overview never locks anything

---

## Part 7. For the lead agent: splitting this across building agents

This doc is the overview that holds the whole build together. The lead agent hands each building agent one work package, owns the shared contracts, and joins the pieces at each gate.

### 7.1 What the lead owns

- **The shared contracts:** `Thread`, `Message`, `Trail`, `Step` (2.2b), `StationAdapter` (2.2b), `Mission` (2.6), the part interface (2.3), the lens interface (2.4) and the station module shape (7.3). Building agents use them and never change them. A needed change comes to the lead, who changes it once for everyone.
- **The Reading** (`history-of-computing.md`) and the link scheme `bench:id@version`.
- **The gates** in 7.4.

### 7.2 Work packages

| # | Package | Contents | Depends on |
| --- | --- | --- | --- |
| 1 | Core and message state | event clock, signals, time controls, the `Thread` store, save and clear, the trail | — |
| 2 | Parts library | every part in 2.3, each with its look, its rule and its Inside view | 1 |
| 3 | Bench shell and lenses | the six lenses, the five-things strip, the version switcher, the person figures for steps machines can't do | 1, 2 |
| 4 | Reading and Map | rendering the Reading, `bench:` links, keeping your place, the Map tree | 3 |
| 5 | Learn mode | the mission engine, mission order M1 to N, the wall screens | 1, 3 |
| 6a | Branch M | M1–M8 | 1–3 |
| 6 | Branch A | A1–A3, A3b, A4–A7 | 1–3 |
| 7 | Branch B | B1–B4 | 1–3 |
| 8 | Branch C | C1–C4 | 1–3 |
| 9 | Branch D | D1, D1b, D2–D7 | 1–3 |
| 10 | Branch E | E1–E4 | 1–3 |
| 11 | Branches F and J | F1–F4, J1–J3 | 1–3, 10 |
| 12 | Branch G | G1–G6 (G5's small Unix is the biggest single piece) | 1–3, 11 |
| 13 | Branch H | H1–H9 | 1–3, 12 (H7 and H9 run on G5) |
| 14 | Branch I | I1–I6 | 1–3, 12 |
| 15 | Z, N and the whole run | the 1986 lab from carried parts, the Now picture, and the end-to-end message test in Part 6 | all |

Each branch package delivers, for every station: the Bench, its adapter, its versions, its mission, and its Done-when boxes checked.

### 7.3 One station module [assumed shape]

```ts
interface Station {
  id: string;                 // 'a2'
  title: string; years: string; branch: string;
  versions?: { id: string; title: string; changes: string[] }[];   // the parts that glow
  adapter: StationAdapter;    // how this machine does the shared message (2.2b)
  mission?: Mission;          // (2.6); side stations may have none
  parts: string[];            // ids from the parts library; carried parts by their one id
  lenses: { use; inside; wire; code?; paper; then };   // the six lenses
  leadsTo: string[];          // station ids
}
```

### 7.4 Gates (the lead checks, then Tabor tries it)

1. **After packages 1–5:** an empty Bench opens from a Reading link; a test message moves through all ten steps with a dummy adapter; a dummy mission completes.
2. **After each branch package:** every station in it passes its Done-when list; a message started at the branch's first station carries through its last; its Reading links all open.
3. **After package 15:** every box in Part 6 is true.

After each gate, stop so Tabor can use it before the next.

### 7.5 Rules for every building agent

- Stay inside your package's folders. Shared code is changed only by its owner, and the contracts only by the lead.
- Every carried part is the one object from the parts library, never a local copy.
- Accuracy first: real mechanisms, real timings, real codes. Name every simplification in the Then panel.
- Report once, when your whole package is done, with its Done-when boxes.
- Don't commit or push; Tabor does that. No author lines in anything.

# Phase 1a briefs: Branch M (marks by hand)

Three packages, run in parallel. Each agent gets the shared preamble plus its
package. (Lead's drafts; refined after reviewing A2, the reference station.)

## Shared preamble (every package)

You are a building agent on The Bench (`c:\Users\Tabor\Documents\GitHub\history-compute`).
Read, in order: `docs/BUILDING.md` (the contract: follow it exactly); the spec
`history-of-computing-sim.md` Parts 1–2 and your stations in Part 3 (Branch M);
`history-of-computing.md` chapter 0 (the Reading's text for your stations);
`src/contracts/`; `src/stations/a2/` (the reference station: copy its shape);
`src/stations/_people/` (how figures and journeys are used).

In Branch M a person does every step that exists. Your adapters say `'person'`
for every step that happens and `'none'` for those that don't; a person also
"holds" the message (the messenger keeps the tablet, the librarian the scroll).
Every step is shown as a person doing it, with `ctx.people` (`figure`, `do`,
`walkTo`, `face`, `setSeated`, `say`, `do(action, { drive })` to tie a hand to the
model) and `people.journey(...)` for carrying over distance, timed by
`travelTime(km, mode)` from `src/core/carry.ts` (the model schedules the arrival).
Time on these Benches runs from minutes to days: give `speeds.presets` that reach
`3600` (1 h/s) and `86400` (1 day/s), and set `sim.clockStart` so days and nights show.

Use the shared pieces, never your own: `src/ui/controls.ts` (settings, `codeEditor`,
`bitGrid`), `stage.surface` (tablets, pages, boards drawn on canvas), the materials
(`clay`, `clay-wet`, `bone`, `papyrus`, `parchment`, `ink`, `wood`, `stone`…; add
any you need to `materials.ts`), `Motion` for anything that moves.

Accuracy first: real mechanisms and real paces, every simplification named in
`then.simplifications`, sources in `then.sources`. Where scholars disagree (token
theory, tally readings), say so in the Then notes rather than picking silently.

Done means: `src/stations/conformance.test.ts` passes for your stations, every
Done-when box is a passing test where it can be checked headless, all six lenses
mean something (Paper is the person's own working where that's the point, e.g.
M5's written method), the mission is finishable with its wall showing numbers from
the run, screenshots (Use and Inside) show the work clearly with no console errors.
Write only in your stations' folders and the parts you birth (plus add-only
entries in `parts/registry.ts`, `parts/materials.ts`, `codes/`). No new
dependencies, no commits, report once.

## M-a — M1 tally marks, M2 clay tokens and cuneiform, M3 ink, the alphabet and the copied book

Births: `src/parts/writing/` (tools and surfaces as reusable parts: flint blade,
reed stylus, quill and ink pot, brush; bone, wet and baked clay tablet, clay
envelope (bulla) with impressed outside, papyrus scroll, parchment page) and
`src/codes/cuneiform.ts` (a small, real sign set: number signs and a handful of
word signs such as sheep, grain, owed, with their Sumerian readings and sources).

- M1: notches cut with real effort per cut (the model times each cut); the moon's
  phase advancing day by day (synodic month 29.53 days); a second person
  continues the count from the bone alone. The Lebombo and Ishango bones in Then,
  with the caution that reading them as tallies or lunar counts is debated.
  "Group in fives" is the spec's build note: say in Then that this grouping is a
  later convention if that's what the sources say.
- M2: versions v1 tokens in a clay envelope (Schmandt-Besserat's token theory,
  with the debate named), v2 signs pressed on the outside, v3 cuneiform on tablets.
  "Ten sheep owed" written in real signs; the envelope's outside must match the
  tokens inside (Done-when); a messenger walks it between two real cities at
  `travelTime(..., 'foot')` (or donkey); breaking the envelope to check.
- M3: v1 papyrus scroll, v2 the monastery scriptorium. Copying letter by letter at
  a sourced pace; copy errors of the real kinds (skipping a line between two that
  end alike, doubling a word, a misread letter) at a sourced rate; checking a copy
  against its exemplar letter by letter (Done-when); copy time per page on screen.

## M-b — M4 computus and the water clock, M5 the abacus and written arithmetic, M6 the printing press

Births: `src/parts/abacus/` (a counting board with counters on lines, and a bead
frame; reusable), `src/parts/press/` (type sorts, composing stick, forme, the
screw press).

- M4: Easter by the real rules for the Julian calendar (golden number, epacts or
  the Paschal full moon table, the next Sunday), exactly as Bede set it out;
  computed dates must match the real ones (test several years against a published
  table of Julian Easter dates). The water clock's outflow follows the head of
  water (flow falls as the level drops), so its hours drift visibly (Done-when).
- M5: v1 counting board, v2 place-value arithmetic on paper; a merchant's 20
  entries totalled both ways with the same answer (Done-when); the Paper lens IS
  the written method, step by step, carries and all; a timer showing time growing
  with digits.
- M6: setting type letter by letter (backwards, in a composing stick), inking,
  pulling; identical copies (Done-when); time for 100 copies against M3's hand
  copying, with sourced rates for both.

## M-c — M7 logarithms, tables and human computers, M8 Pascal's and Leibniz's calculators and binary

Births: `src/parts/gear/` (digit wheels with a carry: Pascal's weighted carry,
the stepped drum; reusable by C2 Babbage), `src/parts/slide-rule/`.

- M7: v1 Napier's tables (say how Napier's logarithms differ from Briggs's
  base-10 tables, and which the Bench uses), v2 the slide rule (a working one:
  scales as logarithms, sliding adds lengths), v3 Prony's table factory (three
  ranks; workers adding differences; errors appearing at a realistic rate and
  found by checking differences: Done-when).
- M8: v1 the Pascaline with its carry rippling through every wheel (Done-when;
  model the real carry mechanism and name what's simplified), v2 Leibniz's
  stepped reckoner multiplying by repeated stepped addition, v3 binary arithmetic
  from Leibniz's 1703 paper, giving the same total as decimal (Done-when).

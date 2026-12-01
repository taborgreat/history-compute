# The Bench

A playable history of computing: a Vite + TypeScript + three.js web app where every
machine from a notch on a bone to the Web works for real. The Reading
(`history-of-computing.md`) is the spine; the build spec is `history-of-computing-sim.md`.

- Building a station or a part: read `docs/BUILDING.md` first. It is the contract.
- Shared contracts live in `src/contracts/` and are changed only by the lead agent.
- Run `npx tsc --noEmit -p .` and `npm test` (never a bare `npx vitest`) before reporting; look at your
  work with `node scripts/shot.mjs bench/<id>` and open the PNG.
- Stations are headless models (`model.ts`, deterministic, on `ctx.sim`) plus a view;
  every Done-when box in the spec is a test where it can be.
- Don't commit or push; Tabor does that. No author lines in anything.

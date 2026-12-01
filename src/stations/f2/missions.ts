/**
 * F2's mission (spec: "Rewrite the print program with labels and a loop. The
 * wall: still tied to one machine's instructions."). Goals are read from the
 * assembler's result and the PDP-8's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { oct } from '../../systems/cpu/machines/pdp8';
import { HI_PAL } from '../../systems/cpu/machines/pdp8-programs';
import type { PalResult } from '../../systems/cpu/machines/pal';
import type { F2Model, PalStation } from './model';

type Ctx = MissionContext<F2Model>;

function pal(c: Ctx): PalStation | null {
  return c.model.kind === 'pal' ? c.model : null;
}

/** A jump back to a label (not to '.'): a loop over the work, not just a wait. */
export function loopsBack(r: PalResult): { at: number; to: string } | null {
  const sym = new Map(r.symbols.map((s) => [s.name, s.value]));
  for (const l of r.listing) {
    if (l.code === null || l.loc === null || l.line === null) continue;
    const m = /\b(JMP|ISZ)\s+(?:I\s+)?([A-Z][A-Z0-9]*)/i.exec(l.source.replace(/\/.*$/, '').replace(/^\s*[A-Z][A-Z0-9]*\s*,/i, ''));
    if (!m || m[1].toUpperCase() !== 'JMP') continue;
    const target = sym.get(m[2].toUpperCase().slice(0, 6));
    if (target !== undefined && target <= l.loc && target !== l.loc) return { at: l.loc, to: m[2].toUpperCase() };
  }
  return null;
}

const MESSAGE = 'HELLO';

const assembledWithLabels = (c: Ctx) => {
  const p = pal(c);
  return !!p && p.result.ok && p.result.symbols.filter((s) => s.kind === 'label').length >= 2;
};
const hasLoop = (c: Ctx) => {
  const p = pal(c);
  return !!p && p.result.ok && loopsBack(p.result) !== null;
};
const printedIt = (c: Ctx) => {
  const p = pal(c);
  if (!p) return false;
  const want = (c.message?.text ?? MESSAGE).toUpperCase();
  return p.rig.printedText().includes(want) && p.listingMatchesCore().ok;
};

export const loopMission: MissionDef<F2Model> = {
  id: 'labels-and-a-loop',
  version: 'v2',
  brief: `Rewrite F1’s print program in PAL with labels and a loop: keep the message (${MESSAGE}) as character constants ("H "E …) under a label, end it with a 0, and print it with one loop that steps through it (auto-index register 10 does the stepping: TAD I 10). Assemble it, punch the binary, load it into the PDP-8 with the RIM loader, and run it.`,
  setup(thread) {
    thread.write(MESSAGE);
  },
  start(c) {
    const p = pal(c);
    if (p) p.setSource(HI_PAL);
  },
  goals: [
    { text: 'It assembles with no errors, with labels in the symbol table', done: assembledWithLabels },
    { text: 'It has a loop: a JMP back to a label', done: hasLoop },
    { text: 'Loaded into the PDP-8, it prints the message, and the listing matches core word for word', done: (c) => assembledWithLabels(c) && hasLoop(c) && printedIt(c) },
  ],
  wall: {
    text(c) {
      const p = pal(c);
      if (!p) return 'Still tied to one machine’s instructions.';
      const r = p.result;
      const span = (what: string) => {
        const s = p.log.spans.filter((x) => x.what === what && x.t1 !== null).pop();
        return s ? formatDuration(s.t1! - s.t0) : null;
      };
      const parts = [['pass 1', span('pass 1')], ['pass 2, punching the binary', span('pass 2')], ['pass 3, the listing', span('pass 3')]].filter((x) => x[1]);
      const ops = new Set<string>();
      for (const l of r.listing) if (l.code !== null && !l.literal) ops.add(l.source.replace(/\/.*$/, '').replace(/^\s*[A-Z][A-Z0-9]*\s*,/i, '').trim().split(/\s+/)[0]?.toUpperCase() ?? '');
      const machine = [...ops].filter((o) => /^(TAD|DCA|ISZ|AND|JMS|JMP|TLS|TSF|KSF|KRB|CLA|SNA|SZA|HLT|IAC|CMA|CIA)$/.test(o) || o.startsWith('CLA'));
      return (
        `${r.lines} lines became ${r.words.length} words, with ${r.symbols.length} names in the symbol table instead of addresses you worked out by hand` +
        (parts.length ? `; on the PDP-8 every pass went through the Teletype’s reader at ten characters a second (${parts.map(([w, t]) => `${w} ${t}`).join(', ')})` : '') +
        `. But every instruction in it is the PDP-8’s: ${machine.slice(0, 8).join(', ')}, the auto-index register at ${oct(0o10)}, the Teletype’s IOTs. ` +
        `On an IBM 7090 or a CDC 1604 none of it means anything: you would write it all again in their instructions. The next step was a language for the problem, not the machine: FORTRAN.`
      );
    },
    hit: (c) => assembledWithLabels(c) && hasLoop(c) && printedIt(c),
  },
  next: 'f3',
};

export const missions = [loopMission];

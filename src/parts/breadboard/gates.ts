/**
 * The gate drawer: a gate from the logic part (its relay recipe) laid onto the
 * breadboard as wires. One relay per input, its coil fed from the input post
 * and returned to the − rail; its contacts wired by Shannon's recipe from the
 * + rail to the output post. Pairs of front and back contacts that share a
 * point use one changeover set (common, front, back), as a relay's springs do.
 */
import { relayRecipe, type ContactSpec, type RelayRecipe } from '../logic/relay-face';
import type { GateKind } from '../logic/gates';
import type { TerminalId } from './model';

export interface GatePlacement {
  /** Board relays to use, one per input ('R1', 'R2'). */
  relays: string[];
  /** The post each input comes from ('S1.out', or another gate's output post). */
  inputs: TerminalId[];
  /** Where the output goes ('L1.a', or the next gate's 'R7.coil1'). */
  output: TerminalId;
  /** A + rail post and a − rail post to use. */
  plus: TerminalId;
  minus: TerminalId;
}

/** The wires that build `kind` on the board. Throws if a relay would need more than its two changeover sets. */
export function gateWires(kind: GateKind, p: GatePlacement): [TerminalId, TerminalId][] {
  return recipeWires(relayRecipe(kind, p.inputs.length), p, { out: p.output });
}

/** Any recipe (its points named in `points`, '+' is the rail) laid on the board. */
export function recipeWires(recipe: RelayRecipe, p: Omit<GatePlacement, 'output'>, points: Record<string, TerminalId>): [TerminalId, TerminalId][] {
  if (p.relays.length < recipe.relays) throw new Error(`needs ${recipe.relays} relays`);
  const wires: [TerminalId, TerminalId][] = [];
  const anchor: Record<string, TerminalId> = { '+': p.plus, ...points };
  /** Join this post to the point (the first post that takes a point becomes its anchor). */
  const join = (point: string, post: TerminalId) => {
    const a = anchor[point];
    if (a === undefined) anchor[point] = post;
    else if (a !== post) wires.push([a, post]);
  };
  for (let r = 0; r < recipe.relays; r++) {
    const R = p.relays[r];
    wires.push([p.inputs[r], `${R}.coil1`], [`${R}.coil2`, p.minus]);
    const mine = recipe.contacts.filter((c) => c.relay === r);
    // pair a front and a back contact sharing a point into one changeover
    const sets: { common: string; no?: string; nc?: string }[] = [];
    const used = new Set<ContactSpec>();
    for (const a of mine) {
      if (used.has(a)) continue;
      const b = mine.find((x) => !used.has(x) && x !== a && x.kind !== a.kind && (x.from === a.from || x.from === a.to || x.to === a.from || x.to === a.to));
      if (b) {
        const common = b.from === a.from || b.to === a.from ? a.from : a.to;
        const far = (c: ContactSpec) => (c.from === common ? c.to : c.from);
        sets.push({ common, [a.kind === 'NO' ? 'no' : 'nc']: far(a), [b.kind === 'NO' ? 'no' : 'nc']: far(b) });
        used.add(a);
        used.add(b);
      } else {
        sets.push({ common: a.from, [a.kind === 'NO' ? 'no' : 'nc']: a.to });
        used.add(a);
      }
    }
    if (sets.length > 2) throw new Error(`relay ${R} would need ${sets.length} contact sets; the board's relays have two`);
    sets.forEach((s, k) => {
      join(s.common, `${R}.${k + 1}.C`);
      if (s.no) join(s.no, `${R}.${k + 1}.NO`);
      if (s.nc) join(s.nc, `${R}.${k + 1}.NC`);
    });
  }
  return wires;
}

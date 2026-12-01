/**
 * Reading a breadboard's wiring as Boolean algebra, the way Shannon read relay
 * circuits (1937): each lamp (and each relay coil) lights when a path of closed
 * contacts joins it to the + rail on one side and the − rail on the other. A
 * switch's contact is its letter; a relay's front contact is the relay, its
 * back contact the relay's NOT. Contacts in series multiply (AND), alternative
 * paths add (OR). Then each relay is replaced by what works its own coil, so
 * every lamp comes out as an expression of the switches alone.
 *
 * A relay whose coil depends on its own contacts holds itself: feedback, the
 * beginning of memory. It is kept as a letter of its own (R2) and flagged.
 */
import { AND, equivalent, foldConstants, NOT, ONE, OR, simplify, substitute, V, variables, ZERO, type Expr } from '../logic/expr';
import type { Breadboard, TerminalId } from './model';

export interface LoadReading {
  kind: 'lamp' | 'coil';
  /** Lamp or relay number (0-based). */
  index: number;
  /** 'L1', 'R3' */
  label: string;
  /** Wired at both ends? */
  wired: boolean;
  /** What reaches it through the contacts, with relays as letters (R1…), before they are replaced by their coils. */
  raw: Expr;
  /** In terms of the switches (and any relay that holds itself), simplified. Null when not wired. */
  expr: Expr | null;
  /** The same, as first read off the wiring (unsimplified). */
  unsimplified: Expr | null;
  /** It depends on a relay that holds itself (memory). */
  feedback: boolean;
  /** A short note when it is not a plain logic output. */
  note?: string;
}

export interface BoardReading {
  lamps: LoadReading[];
  coils: LoadReading[];
  /** Relays with a wire on any post. */
  relaysUsed: number;
  /** Contacts (front or back) that have wires at both ends. */
  contactsUsed: number;
  /** Relays that hold themselves in. */
  latched: string[];
  /** A path of contacts straight from + to −. */
  shortPossible: boolean;
}

interface Edge {
  a: number;
  b: number;
  lit: Expr;
}

/** The variable name for relay i. */
export const relayVar = (i: number) => `R${i + 1}`;

export function readBoard(board: Breadboard): BoardReading {
  // 1. nets: posts joined by wires (union-find), the rails already one node each
  const ids = [...board.terminals.keys()];
  const parent = new Map<number, number>();
  const find = (n: number): number => {
    let r = n;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    let x = n;
    while (parent.has(x) && parent.get(x) !== r) {
      const nx = parent.get(x)!;
      parent.set(x, r);
      x = nx;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const nodeOf = (t: TerminalId) => board.terminals.get(t)!.node;
  for (const id of ids) parent.set(nodeOf(id), parent.get(nodeOf(id)) ?? nodeOf(id));
  for (const w of board.wires) union(nodeOf(w.a), nodeOf(w.b));
  const net = (t: TerminalId) => find(nodeOf(t));
  const P = find(board.plus);
  const G = find(board.minus);

  // posts with a wire (a post with nothing on it joins nothing)
  const wiredPosts = new Set<TerminalId>();
  for (const w of board.wires) {
    wiredPosts.add(w.a);
    wiredPosts.add(w.b);
  }
  const isWired = (t: TerminalId) => wiredPosts.has(t);

  // 2. the contact graph
  const edges: Edge[] = [];
  let contactsUsed = 0;
  board.switches.forEach((s, i) => {
    const a = `S${i + 1}.in`;
    const b = `S${i + 1}.out`;
    if (isWired(a) && isWired(b)) edges.push({ a: net(a), b: net(b), lit: V(s.label) });
  });
  board.relays.forEach((r, i) => {
    for (const set of r.sets) {
      const c = `${r.label}.${set.set}.C`;
      for (const kind of ['NO', 'NC'] as const) {
        const t = `${r.label}.${set.set}.${kind}`;
        if (!isWired(c) || !isWired(t)) continue;
        contactsUsed++;
        edges.push({ a: net(c), b: net(t), lit: kind === 'NO' ? V(relayVar(i)) : NOT(V(relayVar(i))) });
      }
    }
  });

  // 3. transmission between two nets: every simple path of closed contacts, never through the other rail
  const transmission = (from: number, to: number, avoid: number): Expr => {
    if (from === to) return ONE;
    const terms: Expr[] = [];
    const visited = new Set<number>([from]);
    const lits: Expr[] = [];
    let count = 0;
    const go = (n: number) => {
      if (count > 400) return;
      for (const e of edges) {
        const other = e.a === n ? e.b : e.b === n ? e.a : null;
        if (other === null || visited.has(other) || other === avoid) continue;
        lits.push(e.lit);
        if (other === to) {
          terms.push(AND(...lits));
          count++;
        } else {
          visited.add(other);
          go(other);
          visited.delete(other);
        }
        lits.pop();
      }
    };
    go(from);
    return terms.length ? OR(...terms) : ZERO;
  };

  const loadRaw = (x: number, y: number): Expr => foldConstants(OR(AND(transmission(P, x, G), transmission(y, G, P)), AND(transmission(P, y, G), transmission(x, G, P))));

  const coilsRaw = board.relays.map((r) => {
    const a = `${r.label}.coil1`;
    const b = `${r.label}.coil2`;
    const wired = isWired(a) && isWired(b);
    return { wired, raw: wired && net(a) !== net(b) ? loadRaw(net(a), net(b)) : ZERO };
  });
  const lampsRaw = board.lamps.map((l) => {
    const a = `${l.label}.a`;
    const b = `${l.label}.b`;
    const wired = isWired(a) && isWired(b);
    return { wired, raw: wired && net(a) !== net(b) ? loadRaw(net(a), net(b)) : ZERO, same: wired && net(a) === net(b) };
  });

  // 4. replace each relay by what works its coil; a relay that depends on itself holds itself (memory)
  const n = board.relays.length;
  const deps = coilsRaw.map((c) => variables(c.raw).filter((v) => /^R\d+$/.test(v)).map((v) => Number(v.slice(1)) - 1));
  const latched = new Set<number>();
  const onCycle = (start: number) => {
    const seen = new Set<number>();
    const stack = [...deps[start]];
    while (stack.length) {
      const j = stack.pop()!;
      if (j === start) return true;
      if (seen.has(j)) continue;
      seen.add(j);
      stack.push(...deps[j]);
    }
    return false;
  };
  for (let i = 0; i < n; i++) if (onCycle(i)) latched.add(i);
  const resolved = new Map<number, Expr>();
  const resolve = (i: number, depth = 0): Expr => {
    if (latched.has(i) || depth > n + 2) return V(relayVar(i));
    const have = resolved.get(i);
    if (have) return have;
    const map: Record<string, Expr> = {};
    for (const j of deps[i]) map[relayVar(j)] = resolve(j, depth + 1);
    const e = foldConstants(substitute(coilsRaw[i].raw, map));
    resolved.set(i, e);
    return e;
  };
  const resolveAll = (raw: Expr): Expr => {
    const map: Record<string, Expr> = {};
    for (const v of variables(raw)) if (/^R\d+$/.test(v)) map[v] = resolve(Number(v.slice(1)) - 1);
    return foldConstants(substitute(raw, map));
  };
  const reading = (kind: 'lamp' | 'coil', index: number, label: string, wired: boolean, raw: Expr, same = false): LoadReading => {
    if (!wired) return { kind, index, label, wired, raw, expr: null, unsimplified: null, feedback: false };
    const full = resolveAll(raw);
    const feedback = variables(full).some((v) => /^R\d+$/.test(v));
    let expr: Expr;
    try {
      expr = variables(full).length <= 8 ? simplify(full).best : full;
    } catch {
      expr = full;
    }
    let note: string | undefined;
    if (same) note = 'both ends on the same wire: it can never light';
    else if (equivalent(expr, ZERO)) note = 'no path of contacts from the + rail to one end and the − rail to the other';
    else if (feedback) note = 'a relay holds itself in: this remembers';
    return { kind, index, label, wired, raw, expr, unsimplified: full, feedback, note };
  };

  const lamps = board.lamps.map((l, i) => reading('lamp', i, l.label, lampsRaw[i].wired, lampsRaw[i].raw, lampsRaw[i].same));
  const coils = board.relays.map((r, i) => reading('coil', i, r.label, coilsRaw[i].wired, coilsRaw[i].raw));
  const shortPossible = !equivalent(transmission(P, G, -1), ZERO);
  return {
    lamps,
    coils,
    relaysUsed: board.relaysWired().length,
    contactsUsed,
    latched: [...latched].map(relayVar),
    shortPossible,
  };
}

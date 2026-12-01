/**
 * A small universal machine: a Turing machine U whose tape holds ANOTHER
 * machine M (M's rule table, M's state, and M's tape), and which then does,
 * square by square, what M would do. U is an ordinary rule table, run by the
 * same simulator as every other table on this bench; nothing here interprets
 * M in JavaScript. This file only writes U's table (from a few repeated
 * blocks, the way Turing built his U from "skeleton tables") and writes M
 * onto U's tape, and reads the answer back off it.
 *
 * U's tape:
 *
 *     … _  I I  $  ; I 0 0 R I  ; I 1 1 R I  …  $  1 0 1^ 1  _ …
 *          Q    $1  one rule      next rule      $2   M's tape
 *
 *  Q    M's state now, in tallies (I I I is state 3), just left of $1. It grows
 *       to the left. No tallies: M has halted.
 *  ;    starts one of M's rules: tallies for its state, the symbol it reads,
 *       the symbol it writes, its move (L, R or N), tallies for its next state
 *       (none for the halt state).
 *  T    M's tape after $2: 0, 1 and b (M's blank). The square M is scanning
 *       is marked: 0^, 1^ or b^.
 *
 * Each round U looks along the rules for the one whose state is Q and whose
 * symbol is the marked square's. It compares state numbers the way Turing's U
 * compares instructions: by ticking off tallies in pairs (I becomes i), one on
 * the rule, one in Q, back and forth, until one side runs out. A rule being
 * tried has its `;` changed to `:`. When a rule fits, U writes its symbol on
 * the marked square, moves the mark, rubs out Q and copies the rule's next
 * state into it, tally by tally. If M's head walks off the left end of T, U
 * shifts T one square to the right to make room for a new blank square.
 *
 * M may use the symbols 0, 1 and the blank, and any number of states.
 * (Turing's own U took any symbols, each written as D followed by C's.)
 */
import { BLANK, isHaltState, Tape, type CompiledTable } from './tm';

type Line = [state: string, read: string, write: string, move: string, next: string, note?: string] | string;

const SYM = ['0', '1', 'b'] as const;
type Sym = (typeof SYM)[number];
const MARKED: Record<Sym, string> = { '0': '0^', '1': '1^', b: 'b^' };

function lines(): Line[] {
  const L: Line[] = [
    '// THE UNIVERSAL MACHINE. Its tape holds another machine M:',
    '//   Q $ ;S r w m N ;S r w m N … $ T',
    "// Q: M's state in tallies (I I = state 2), growing to the left.",
    "// Each rule: ; tallies for its state, the symbol read, the symbol",
    '// written, the move, tallies for the next state (none: halt).',
    "// T: M's tape (0, 1, b for blank) with the scanned square marked:",
    '// 0^ 1^ b^. U ticks tallies in pairs (I → i) to compare states.',
    '// * means "any other symbol" (read) and "the same one" (write).',
    'start begin',
    ['begin', '$', '$', 'N', 'cycle', 'walk right to $1, the end of Q'],
    ['begin', '*', '*', 'R', 'begin'],
    '',
    "// 1. Has M halted? Look for a tally in Q, just left of $1.",
    ['cycle', '$', '$', 'L', 'chk'],
    ['chk', 'I', 'I', 'R', 'scan0', 'a tally: M is still working'],
    ['chk', '_', '_', 'N', 'halt', 'Q is empty: M has halted, and so does U'],
    ['scan0', '$', '$', 'R', 'scan'],
    '',
    '// 2. Try each rule in turn: mark it (; becomes :).',
    ['scan', ';', ':', 'R', 'cmp', 'try this rule'],
    ['scan', '$', '$', 'N', 'no-rule', '$2: no rule fits, so M is stuck, and so is U'],
    ['scan', '*', '*', 'R', 'scan'],
    '',
    "// 3. Compare the rule's state with Q, ticking a tally off each.",
    ['cmp', 'i', 'i', 'R', 'cmp'],
    ['cmp', 'I', 'i', 'L', 'tickq', 'tick one of the rule’s tallies'],
    ['cmp', '0', '0', 'L', 'qleft', 'the rule’s tallies are used up'],
    ['cmp', '1', '1', 'L', 'qleft'],
    ['cmp', 'b', 'b', 'L', 'qleft'],
    ['tickq', '$', '$', 'L', 'tickq2'],
    ['tickq', '*', '*', 'L', 'tickq'],
    ['tickq2', 'i', 'i', 'L', 'tickq2'],
    ['tickq2', 'I', 'i', 'R', 'back', '… and one of Q’s'],
    ['tickq2', '_', '_', 'R', 'untickq', 'Q ran out first: not this rule'],
    ['back', ':', ':', 'R', 'cmp'],
    ['back', '*', '*', 'R', 'back'],
    ['qleft', '$', '$', 'L', 'qleft2'],
    ['qleft', '*', '*', 'L', 'qleft'],
    ['qleft2', 'i', 'i', 'L', 'qleft2'],
    ['qleft2', 'I', 'I', 'R', 'untickq', 'Q has more: not this rule'],
    ['qleft2', '_', '_', 'R', 'totape', 'both ran out together: the state fits'],
    '',
    '// 4. Not this rule: untick Q and the rule, unmark it, try the next.',
    ['untickq', 'i', 'I', 'R', 'untickq'],
    ['untickq', 'I', 'I', 'R', 'untickq'],
    ['untickq', '$', '$', 'R', 'unrule'],
    ['unrule', ':', ':', 'R', 'unrule2'],
    ['unrule', '*', '*', 'R', 'unrule'],
    ['unrule2', 'i', 'I', 'R', 'unrule2'],
    ['unrule2', 'I', 'I', 'R', 'unrule2'],
    ['unrule2', '*', '*', 'L', 'unmark'],
    ['unmark', ':', ';', 'R', 'scan'],
    ['unmark', '*', '*', 'L', 'unmark'],
    '',
    "// 5. The state fits. Read M's scanned square and carry it back to the rule.",
  ];
  for (const s of SYM) L.push(['totape', MARKED[s], MARKED[s], 'L', `sym${s}`, s === '0' ? 'the marked square' : undefined]);
  L.push(['totape', '*', '*', 'R', 'totape']);
  for (const s of SYM) {
    L.push([`sym${s}`, ':', ':', 'R', `rd${s}`]);
    L.push([`sym${s}`, '*', '*', 'L', `sym${s}`]);
  }
  for (const s of SYM) {
    L.push([`rd${s}`, 'i', 'i', 'R', `rd${s}`]);
    for (const r of SYM) L.push([`rd${s}`, r, r, r === s ? 'R' : 'L', r === s ? 'fire' : 'nomatch', r === s ? `the rule reads ${s}: it fires` : undefined]);
  }
  L.push(
    ['nomatch', '$', '$', 'L', 'nomatch2', 'wrong symbol: untick everything'],
    ['nomatch', '*', '*', 'L', 'nomatch'],
    ['nomatch2', 'i', 'i', 'L', 'nomatch2'],
    ['nomatch2', '_', '_', 'R', 'untickq'],
    '',
    "// 6. Fire: write the rule's symbol on the marked square …",
  );
  for (const s of SYM) L.push(['fire', s, s, 'R', `put${s}`]);
  for (const s of SYM) {
    for (const x of SYM) L.push([`put${s}`, MARKED[x], MARKED[s], 'L', 'ret']);
    L.push([`put${s}`, '*', '*', 'R', `put${s}`]);
  }
  L.push(
    ['ret', ':', ':', 'R', 'mv1'],
    ['ret', '*', '*', 'L', 'ret'],
    '',
    '// 7. … read its move, and move the mark.',
    ['mv1', 'i', 'i', 'R', 'mv1'],
    ['mv1', '*', '*', 'R', 'mv2', 'past the symbol read'],
    ['mv2', '*', '*', 'R', 'mv3', 'past the symbol written'],
    ['mv3', 'L', 'L', 'R', 'goL'],
    ['mv3', 'R', 'R', 'R', 'goR'],
    ['mv3', 'N', 'N', 'R', 'goN'],
  );
  for (const x of SYM) L.push(['goN', MARKED[x], MARKED[x], 'L', 'newq']);
  L.push(['goN', '*', '*', 'R', 'goN']);
  for (const x of SYM) L.push(['goR', MARKED[x], x, 'R', 'headR']);
  L.push(['goR', '*', '*', 'R', 'goR']);
  for (const x of SYM) L.push(['headR', x, MARKED[x], 'L', 'newq']);
  L.push(['headR', '_', 'b^', 'L', 'newq', 'off the right end: a new blank square']);
  for (const x of SYM) L.push(['goL', MARKED[x], x, 'L', 'headL']);
  L.push(['goL', '*', '*', 'R', 'goL']);
  for (const x of SYM) L.push(['headL', x, MARKED[x], 'L', 'newq']);
  L.push(['headL', '$', '$', 'R', 'ins', 'off the left end: make room']);
  for (const x of SYM) L.push(['ins', x, 'b^', 'R', `sh${x}`, x === '0' ? 'a new blank square here; shift the rest right' : undefined]);
  for (const c of SYM) {
    for (const x of SYM) L.push([`sh${c}`, x, c, 'R', `sh${x}`]);
    L.push([`sh${c}`, '_', c, 'L', 'newq']);
  }
  L.push(
    '',
    "// 8. Rub out Q and copy the rule's next state into it, tally by tally.",
    ['newq', ':', ':', 'L', 'erase'],
    ['newq', '*', '*', 'L', 'newq'],
    ['erase', '$', '$', 'L', 'erase2'],
    ['erase', '*', '*', 'L', 'erase'],
    ['erase2', 'i', '_', 'L', 'erase2'],
    ['erase2', 'I', '_', 'L', 'erase2'],
    ['erase2', '_', '_', 'R', 'copyn'],
    ['copyn', ':', ':', 'R', 'findn'],
    ['copyn', '*', '*', 'R', 'copyn'],
    ['findn', 'I', 'i', 'L', 'addq', 'a tally of the next state'],
    ['findn', ';', ';', 'L', 'cleanup', 'all copied'],
    ['findn', '$', '$', 'L', 'cleanup'],
    ['findn', '*', '*', 'R', 'findn'],
    ['addq', '$', '$', 'L', 'addq2'],
    ['addq', '*', '*', 'L', 'addq'],
    ['addq2', 'I', 'I', 'L', 'addq2'],
    ['addq2', '_', 'I', 'R', 'copyn', 'one more tally in Q'],
    '',
    '// 9. Untick the rule, unmark it, and start the next round.',
    ['cleanup', 'i', 'I', 'L', 'cleanup'],
    ['cleanup', ':', ';', 'L', 'home'],
    ['cleanup', '*', '*', 'L', 'cleanup'],
    ['home', '$', '$', 'N', 'cycle'],
    ['home', '*', '*', 'L', 'home'],
  );
  return L;
}

/** U's rule table as text, aligned in columns, the way the Code lens shows it. */
export function utmTableText(): string {
  const rows = lines();
  const w = [8, 4, 4, 2, 9];
  return rows
    .map((r) => {
      if (typeof r === 'string') return r;
      const [s, a, b, m, n, note] = r;
      const cols = [s, a, b, m, n].map((x, i) => (i < 4 ? x.padEnd(w[i]) : x)).join(' ');
      return note ? `${cols.padEnd(36)} // ${note}` : cols;
    })
    .join('\n');
}

export const UTM_TABLE = utmTableText();

/** The tape symbols U uses (besides the blank). */
export const UTM_SYMBOLS = ['$', ';', ':', 'I', 'i', '0', '1', 'b', '0^', '1^', 'b^', 'L', 'R', 'N'] as const;

/** How M's symbols are written on U's tape. */
function utmSymbol(s: string): Sym {
  if (s === BLANK) return 'b';
  if (s === '0' || s === '1') return s;
  throw new Error(`the universal machine here reads machines whose squares hold 0, 1 or blank; this one uses “${s}”`);
}

export interface UtmEncoding {
  /** U's tape, from its first square (U's head starts on it). */
  squares: string[];
  /** M's states and their numbers (0: halt). */
  numbers: Map<string, number>;
  /** Where M's tape starts on U's tape (the square after $2). */
  tapeAt: number;
  /** The rules, one string each, as written on the tape. */
  ruleTexts: string[];
}

/** Can U run this machine? (Its squares hold only 0, 1 and blank.) */
export function utmCanRun(m: CompiledTable): boolean {
  return m.alphabet.every((s) => s === BLANK || s === '0' || s === '1');
}

/**
 * Write M (its compiled rules) and M's starting tape onto U's tape. M's start
 * state is 1, the others are numbered in order of first appearance, halt states 0.
 */
export function encodeForUtm(m: CompiledTable, input: readonly string[], head = 0): UtmEncoding {
  const numbers = new Map<string, number>();
  let k = 0;
  const number = (s: string) => {
    if (!numbers.has(s)) numbers.set(s, isHaltState(s) ? 0 : ++k);
    return numbers.get(s)!;
  };
  number(m.start);
  for (const s of m.states) number(s);
  const tally = (n: number) => Array.from({ length: n }, () => 'I');
  const rules = [...m.rules].sort((a, b) => number(a.state) - number(b.state) || SYM.indexOf(utmSymbol(a.read)) - SYM.indexOf(utmSymbol(b.read)));
  const squares: string[] = [...tally(number(m.start)), '$'];
  const ruleTexts: string[] = [];
  for (const r of rules) {
    const enc = [';', ...tally(number(r.state)), utmSymbol(r.read), utmSymbol(r.write), r.move, ...tally(number(r.next))];
    ruleTexts.push(enc.join(' '));
    squares.push(...enc);
  }
  squares.push('$');
  const tapeAt = squares.length;
  let lo = Math.min(0, head);
  let hi = Math.max(input.length - 1, head);
  // trim blanks at the ends of the input (they are blank either way), but keep the head's square
  while (lo < hi && lo < head && (input[lo] ?? BLANK) === BLANK) lo++;
  while (hi > lo && hi > head && (input[hi] ?? BLANK) === BLANK) hi--;
  for (let i = lo; i <= hi; i++) {
    const s = utmSymbol(input[i] ?? BLANK);
    squares.push(i === head ? MARKED[s] : s);
  }
  return { squares, numbers, tapeAt, ruleTexts };
}

export interface UtmReading {
  /** M's tape as U holds it, blank as `_`, trimmed of blanks at both ends. */
  text: string;
  /** M's state number now (0: halted). */
  state: number;
  /** The scanned square, counted from the first non-blank square of `text` (may be outside it). */
  head: number;
}

/** Read M's tape, state and head back off U's tape. */
export function readUtmTape(tape: Tape): UtmReading {
  const e = tape.extent();
  if (!e) return { text: '', state: 0, head: 0 };
  let i = e.lo;
  let state = 0;
  while (i <= e.hi && tape.get(i) !== '$') {
    if (tape.get(i) === 'I' || tape.get(i) === 'i') state++;
    i++;
  }
  i++;
  while (i <= e.hi && tape.get(i) !== '$') i++;
  i++;
  const cells: string[] = [];
  let headAt = -1;
  for (let j = i; j <= e.hi && tape.get(j) !== BLANK; j++) {
    const s = tape.get(j);
    const plain = s.endsWith('^') ? s.slice(0, -1) : s;
    if (plain !== s) headAt = cells.length;
    cells.push(plain === 'b' ? BLANK : plain);
  }
  let first = cells.findIndex((c) => c !== BLANK);
  let last = cells.length - 1;
  while (last >= 0 && cells[last] === BLANK) last--;
  if (first < 0) first = headAt >= 0 ? headAt : 0;
  return { text: cells.slice(first, last + 1).join(''), state, head: headAt - first };
}

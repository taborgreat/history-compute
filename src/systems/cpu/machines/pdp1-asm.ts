/**
 * A small assembler for the PDP-1, in the notation of DEC's MACRO assembler
 * where it matters: `tag,` labels, octal numbers (until `decimal`), `200/` to
 * set the location, `name=expr` assignments, `/` comments, and instructions as
 * sums of symbols (a space adds, as in MACRO: `lac i x` is 200000 + 10000 + x;
 * `sza sma-skp` combines two skips; `dpy-i` is the display without the in-out
 * wait; `ral 3s` rotates three places). Negative values assemble to their
 * ones' complement (-1 is 777776). `start expr` ends the program and names
 * its first instruction.
 *
 * It is not MACRO: there are no macros, constants in parentheses, `flexo` or
 * `variables`; G2's programs are written within that.
 *
 *   const a = assemblePdp1(source);   // { image, start, lines, symbols, errors }
 *   for (const { addr, value } of a.image) pdp1.core.write(addr, value, 'read in');
 */

export interface AsmLine {
  /** 1-based source line. */
  line: number;
  /** The address the line's word went to. */
  addr: number;
}

export interface AsmResult {
  image: { addr: number; value: number }[];
  start: number | null;
  /** Source line of each assembled word. */
  lines: AsmLine[];
  /** Address → source line. */
  lineOf: Map<number, number>;
  symbols: Map<string, number>;
  errors: { line: number; message: string }[];
}

/** The PDP-1's permanent symbols, as MACRO defined them. */
export const PDP1_SYMBOLS: Readonly<Record<string, number>> = {
  i: 0o10000,
  and: 0o020000, ior: 0o040000, xor: 0o060000, xct: 0o100000, cal: 0o160000, jda: 0o170000,
  lac: 0o200000, lio: 0o220000, dac: 0o240000, dap: 0o260000, dip: 0o300000, dio: 0o320000, dzm: 0o340000,
  add: 0o400000, sub: 0o420000, idx: 0o440000, isp: 0o460000, sad: 0o500000, sas: 0o520000,
  mul: 0o540000, mus: 0o540000, div: 0o560000, dis: 0o560000, jmp: 0o600000, jsp: 0o620000,
  skp: 0o640000, sza: 0o640100, spa: 0o640200, sma: 0o640400, szo: 0o641000, spi: 0o642000, szs: 0o640000, szf: 0o640000,
  sft: 0o660000, ral: 0o661000, ril: 0o662000, rcl: 0o663000, sal: 0o665000, sil: 0o666000, scl: 0o667000,
  rar: 0o671000, rir: 0o672000, rcr: 0o673000, sar: 0o675000, sir: 0o676000, scr: 0o677000,
  law: 0o700000, iot: 0o720000, tyo: 0o730003, tyi: 0o720004, dpy: 0o730007, cks: 0o720033,
  esm: 0o720055, lsm: 0o720054, cbs: 0o720056,
  opr: 0o760000, nop: 0o760000, cla: 0o760200, cli: 0o764000, cma: 0o761000, hlt: 0o760400, lat: 0o762200, lap: 0o760100,
  clf: 0o760000, stf: 0o760010,
  '1s': 0o1, '2s': 0o3, '3s': 0o7, '4s': 0o17, '5s': 0o37, '6s': 0o77, '7s': 0o177, '8s': 0o377, '9s': 0o777,
};

const WORD = 0o777777;

function toWord(v: number): number {
  if (v < 0) return ~Math.min(0o377777, -v) & WORD;
  return v & WORD;
}

interface Stmt {
  line: number;
  label: string | null;
  kind: 'origin' | 'assign' | 'word' | 'start' | 'radix' | 'none';
  expr: string;
  name?: string;
  radix: 8 | 10;
}

export function assemblePdp1(source: string): AsmResult {
  const errors: AsmResult['errors'] = [];
  const symbols = new Map<string, number>();
  const stmts: Stmt[] = [];
  let radix: 8 | 10 = 8;
  const rows = source.split(/\r?\n/);
  for (let n = 0; n < rows.length; n++) {
    const line = n + 1;
    let text = rows[n];
    // a location assignment: digits then '/', at the start of the line
    const org = /^\s*([0-7]+)\/(.*)$/.exec(text);
    if (org) {
      stmts.push({ line, label: null, kind: 'origin', expr: org[1], radix: 8 });
      continue;
    }
    const slash = text.indexOf('/');
    if (slash >= 0) text = text.slice(0, slash);
    text = text.trim();
    if (!text) continue;
    let label: string | null = null;
    const lab = /^([a-z][a-z0-9]*),\s*(.*)$/i.exec(text);
    if (lab) {
      label = lab[1];
      text = lab[2].trim();
    }
    const asg = /^([a-z][a-z0-9]*)\s*=\s*(.+)$/i.exec(text);
    if (asg) {
      stmts.push({ line, label, kind: 'assign', expr: asg[2], name: asg[1], radix });
      continue;
    }
    if (text === 'decimal' || text === 'octal') {
      radix = text === 'decimal' ? 10 : 8;
      stmts.push({ line, label, kind: 'radix', expr: '', radix });
      continue;
    }
    const st = /^start\b\s*(.*)$/.exec(text);
    if (st) {
      stmts.push({ line, label, kind: 'start', expr: st[1], radix });
      break;
    }
    stmts.push({ line, label, kind: text ? 'word' : 'none', expr: text, radix });
  }

  // pass 1: where every tag lands
  let loc = 0;
  const evalOrNull = (expr: string, r: 8 | 10, here: number, line: number, report: boolean): number | null => {
    try {
      return evaluate(expr, r, here, symbols);
    } catch (e) {
      if (report) errors.push({ line, message: (e as Error).message });
      return null;
    }
  };
  for (const s of stmts) {
    if (s.kind === 'origin') {
      loc = parseInt(s.expr, 8) & 0o7777;
      continue;
    }
    if (s.label) {
      if (symbols.has(s.label) && !(s.label in PDP1_SYMBOLS)) errors.push({ line: s.line, message: `tag ${s.label} defined twice` });
      symbols.set(s.label, loc);
    }
    if (s.kind === 'assign') {
      const v = evalOrNull(s.expr, s.radix, loc, s.line, false);
      if (v !== null) symbols.set(s.name!, v);
    }
    if (s.kind === 'word') loc = (loc + 1) & 0o7777;
  }

  // pass 2: the words
  loc = 0;
  const image: AsmResult['image'] = [];
  const lines: AsmLine[] = [];
  const lineOf = new Map<number, number>();
  let start: number | null = null;
  for (const s of stmts) {
    if (s.kind === 'origin') {
      loc = parseInt(s.expr, 8) & 0o7777;
      continue;
    }
    if (s.kind === 'assign') {
      const v = evalOrNull(s.expr, s.radix, loc, s.line, true);
      if (v !== null) symbols.set(s.name!, v);
      continue;
    }
    if (s.kind === 'start') {
      start = s.expr ? evalOrNull(s.expr, s.radix, loc, s.line, true) : null;
      continue;
    }
    if (s.kind !== 'word') continue;
    const v = evalOrNull(s.expr, s.radix, loc, s.line, true) ?? 0;
    // '-0' is minus zero, all ones, as in MACRO
    const value = /^-\s*0+$/.test(s.expr.trim()) ? WORD : toWord(v);
    image.push({ addr: loc, value });
    lines.push({ line: s.line, addr: loc });
    lineOf.set(loc, s.line);
    loc = (loc + 1) & 0o7777;
  }
  return { image, start: start === null ? null : start & 0o7777, lines, lineOf, symbols, errors };
}

/** An expression: terms joined by spaces (add), + and -. Terms: numbers, symbols, '.'. */
function evaluate(expr: string, radix: 8 | 10, here: number, symbols: Map<string, number>): number {
  const tokens = expr.match(/[a-z0-9]+|\.|[+-]/gi);
  if (!tokens) throw new Error(`nothing to assemble in '${expr}'`);
  let total = 0;
  let sign = 1;
  let expectTerm = true;
  for (const t of tokens) {
    if (t === '+' || t === '-') {
      sign = t === '-' ? -sign : sign;
      expectTerm = true;
      continue;
    }
    let v: number;
    if (t === '.') v = here;
    else if (/^[0-9]+$/.test(t)) {
      if (radix === 8 && /[89]/.test(t)) throw new Error(`'${t}' is not an octal number`);
      v = parseInt(t, radix);
    } else if (t in PDP1_SYMBOLS) v = PDP1_SYMBOLS[t];
    else if (symbols.has(t)) v = symbols.get(t)!;
    else throw new Error(`undefined symbol '${t}'`);
    total += sign * v;
    sign = 1;
    expectTerm = false;
  }
  if (expectTerm && tokens.length) throw new Error(`'${expr}' ends with an operator`);
  return total;
}

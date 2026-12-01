/**
 * An 8008 assembler in the 8008's own 1972 mnemonics (the MCS-8 manual's),
 * on the shared passes in intel-asm.ts. The register is part of the name:
 *
 *   LAB      load A from B            LAI 41H   load A with 41H
 *   LMA      store A at H,L           LAM       load A from H,L
 *   INB DCC  increment B, decrement C (INA and DCA do not exist: they are HLT)
 *   ADB ACM SUI SBL NDI XRA ORM CPI   add, add with carry, subtract, … compare
 *   RLC RRC RAL RAR
 *   JMP a    JFC JFZ JFS JFP a  (jump if carry/zero/sign/parity is false)   JTC JTZ JTS JTP a
 *   CAL a    CFc CTc a          RET  RFc RTc   RST n
 *   INP n (0–7)   OUT n (8–31)   HLT
 *
 * Addresses are 14 bits (16K).
 */
import { assembleIntel, type EncodeContext, type IntelAsmResult } from './intel-asm';

const R = 'ABCDEHLM';
const ALU = ['AD', 'AC', 'SU', 'SB', 'ND', 'XR', 'OR', 'CP'];
const COND = 'CZSP';

const addr = (s: string | undefined, ctx: EncodeContext) => {
  const v = ctx.value(s ?? '') & 0x3fff;
  return [v & 0xff, v >> 8];
};

export function encode8008(op: string, ops: string[], ctx: EncodeContext): number[] | null {
  switch (op) {
    case 'HLT':
      return [0xff];
    case 'RET':
      return [0x07];
    case 'RLC':
      return [0x02];
    case 'RRC':
      return [0x0a];
    case 'RAL':
      return [0x12];
    case 'RAR':
      return [0x1a];
    case 'JMP':
      return [0x44, ...addr(ops[0], ctx)];
    case 'CAL':
      return [0x46, ...addr(ops[0], ctx)];
    case 'RST': {
      const n = ctx.value(ops[0] ?? '');
      if (ctx.pass === 2 && (n < 0 || n > 7)) ctx.fail('RST takes 0–7');
      return [0x05 | ((n & 7) << 3)];
    }
    case 'INP': {
      const p = ctx.value(ops[0] ?? '');
      if (ctx.pass === 2 && (p < 0 || p > 7)) ctx.fail('input ports are 0–7');
      return [0x41 | ((p & 7) << 1)];
    }
    case 'OUT': {
      const p = ctx.value(ops[0] ?? '');
      if (ctx.pass === 2 && (p < 8 || p > 31)) ctx.fail('output ports are 8–31');
      return [0x41 | ((p & 31) << 1)];
    }
  }
  if (op.length !== 3) return null;
  const [a, b, c] = op;
  // conditional jumps, calls and returns: JFC … RTP
  if ((a === 'J' || a === 'C' || a === 'R') && (b === 'F' || b === 'T') && COND.includes(c)) {
    const cc = COND.indexOf(c) | (b === 'T' ? 4 : 0);
    if (a === 'R') return [0x03 | (cc << 3)];
    return [(a === 'J' ? 0x40 : 0x42) | (cc << 3), ...addr(ops[0], ctx)];
  }
  // Lr1r2, LrI
  if (a === 'L' && R.includes(b)) {
    const d = R.indexOf(b);
    if (c === 'I') return [0x06 | (d << 3), ctx.value(ops[0] ?? '') & 0xff];
    if (R.includes(c)) {
      const s = R.indexOf(c);
      if (d === 7 && s === 7) ctx.fail('LMM is HLT');
      return [0xc0 | (d << 3) | s];
    }
  }
  // INr, DCr
  if ((op.startsWith('IN') || op.startsWith('DC')) && R.includes(c) && c !== 'M') {
    const d = R.indexOf(c);
    if (d === 0) ctx.fail(`${op} does not exist (it would be HLT)`);
    return [(op.startsWith('IN') ? 0x00 : 0x01) | (d << 3)];
  }
  // ALU with a register, M, or immediate
  const k = ALU.indexOf(a + b);
  if (k >= 0) {
    if (c === 'I') return [0x04 | (k << 3), ctx.value(ops[0] ?? '') & 0xff];
    if (R.includes(c)) return [0x80 | (k << 3) | R.indexOf(c)];
  }
  return null;
}

export function assemble8008(source: string): IntelAsmResult {
  return assembleIntel(source, encode8008, { addressBits: 14 });
}

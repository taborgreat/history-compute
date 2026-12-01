/**
 * An 8080 assembler in Intel's mnemonics (the 8080 Assembly Language
 * Programming Manual's), on the shared passes in intel-asm.ts:
 *
 *           ORG  0
 *   START:  LXI  H,MSG      ; HL → the message
 *   NEXT:   MOV  A,M
 *           ORA  A
 *           JZ   DONE
 *           ...
 *   MSG:    DB   'HELLO',0DH,0AH,0
 *
 * Registers B C D E H L M A; pairs B D H SP (PSW for PUSH and POP).
 *
 *   const r = assemble8080(source);   // { image, start, lineOf, symbols, errors, listing }
 */
import { assembleIntel, type EncodeContext, type IntelAsmResult } from './intel-asm';

const R8: Record<string, number> = { B: 0, C: 1, D: 2, E: 3, H: 4, L: 5, M: 6, A: 7 };
const RP: Record<string, number> = { B: 0, BC: 0, D: 1, DE: 1, H: 2, HL: 2, SP: 3 };
const RPSW: Record<string, number> = { B: 0, BC: 0, D: 1, DE: 1, H: 2, HL: 2, PSW: 3 };
const CC = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'];
const ALU = ['ADD', 'ADC', 'SUB', 'SBB', 'ANA', 'XRA', 'ORA', 'CMP'];
const ALUI = ['ADI', 'ACI', 'SUI', 'SBI', 'ANI', 'XRI', 'ORI', 'CPI'];
const NONE: Record<string, number> = {
  NOP: 0x00, RLC: 0x07, RRC: 0x0f, RAL: 0x17, RAR: 0x1f, DAA: 0x27, CMA: 0x2f, STC: 0x37, CMC: 0x3f,
  HLT: 0x76, RET: 0xc9, PCHL: 0xe9, SPHL: 0xf9, XCHG: 0xeb, XTHL: 0xe3, DI: 0xf3, EI: 0xfb,
};

function r8(s: string | undefined, ctx: EncodeContext): number {
  const v = R8[(s ?? '').trim().toUpperCase()];
  if (v === undefined) ctx.fail(`not a register: ${s ?? '(none)'}`);
  return v;
}

function rp(s: string | undefined, table: Record<string, number>, ctx: EncodeContext): number {
  const v = table[(s ?? '').trim().toUpperCase()];
  if (v === undefined) ctx.fail(`not a register pair: ${s ?? '(none)'}`);
  return v;
}

const byte = (s: string | undefined, ctx: EncodeContext) => ctx.value(s ?? '') & 0xff;
const word = (s: string | undefined, ctx: EncodeContext) => {
  const v = ctx.value(s ?? '') & 0xffff;
  return [v & 0xff, v >> 8];
};

export function encode8080(op: string, ops: string[], ctx: EncodeContext): number[] | null {
  if (op in NONE) return [NONE[op]];
  const ai = ALU.indexOf(op);
  if (ai >= 0) return [0x80 | (ai << 3) | r8(ops[0], ctx)];
  const ii = ALUI.indexOf(op);
  if (ii >= 0) return [0xc6 | (ii << 3), byte(ops[0], ctx)];
  if (op.length >= 2 && op.length <= 3 && (op[0] === 'J' || op[0] === 'C' || op[0] === 'R') && CC.includes(op.slice(1))) {
    const c = CC.indexOf(op.slice(1));
    if (op[0] === 'R') return [0xc0 | (c << 3)];
    return [(op[0] === 'J' ? 0xc2 : 0xc4) | (c << 3), ...word(ops[0], ctx)];
  }
  switch (op) {
    case 'MOV': {
      const d = r8(ops[0], ctx);
      const s = r8(ops[1], ctx);
      if (d === 6 && s === 6) ctx.fail('MOV M,M is HLT');
      return [0x40 | (d << 3) | s];
    }
    case 'MVI':
      return [0x06 | (r8(ops[0], ctx) << 3), byte(ops[1], ctx)];
    case 'INR':
      return [0x04 | (r8(ops[0], ctx) << 3)];
    case 'DCR':
      return [0x05 | (r8(ops[0], ctx) << 3)];
    case 'LXI':
      return [0x01 | (rp(ops[0], RP, ctx) << 4), ...word(ops[1], ctx)];
    case 'DAD':
      return [0x09 | (rp(ops[0], RP, ctx) << 4)];
    case 'INX':
      return [0x03 | (rp(ops[0], RP, ctx) << 4)];
    case 'DCX':
      return [0x0b | (rp(ops[0], RP, ctx) << 4)];
    case 'PUSH':
      return [0xc5 | (rp(ops[0], RPSW, ctx) << 4)];
    case 'POP':
      return [0xc1 | (rp(ops[0], RPSW, ctx) << 4)];
    case 'STAX':
    case 'LDAX': {
      const p = rp(ops[0], RP, ctx);
      if (p > 1) ctx.fail(`${op} takes B or D`);
      return [(op === 'STAX' ? 0x02 : 0x0a) | (p << 4)];
    }
    case 'SHLD':
      return [0x22, ...word(ops[0], ctx)];
    case 'LHLD':
      return [0x2a, ...word(ops[0], ctx)];
    case 'STA':
      return [0x32, ...word(ops[0], ctx)];
    case 'LDA':
      return [0x3a, ...word(ops[0], ctx)];
    case 'JMP':
      return [0xc3, ...word(ops[0], ctx)];
    case 'CALL':
      return [0xcd, ...word(ops[0], ctx)];
    case 'IN':
      return [0xdb, byte(ops[0], ctx)];
    case 'OUT':
      return [0xd3, byte(ops[0], ctx)];
    case 'RST': {
      const n = ctx.value(ops[0] ?? '');
      if (ctx.pass === 2 && (n < 0 || n > 7)) ctx.fail('RST takes 0–7');
      return [0xc7 | ((n & 7) << 3)];
    }
    default:
      return null;
  }
}

export function assemble8080(source: string): IntelAsmResult {
  return assembleIntel(source, encode8080, { addressBits: 16 });
}

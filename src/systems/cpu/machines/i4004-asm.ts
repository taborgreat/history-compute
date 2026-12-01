/**
 * An assembler for the 4004, in the MCS-4 mnemonics (intel-asm.ts does the
 * passes, labels and data). Registers are R0–R15 (or plain numbers), register
 * pairs P0–P7 (or 0P–7P, as Intel wrote them, or plain numbers); JCN's
 * condition is a number (C1 C2 C3 C4: invert, A = 0, carry, TEST = 0) or a
 * name: AZ (A = 0), AN (A ≠ 0), C1 (carry), C0 (no carry), TZ (TEST = 0),
 * TN (TEST = 1).
 *
 *   const r = assemble4004(`
 *           FIM P1,00H
 *   LOOP:   SRC P1
 *           RDM
 *           ...
 *           ISZ R6,LOOP`);
 *
 * JCN, ISZ, JIN and FIN reach only their own 256-byte page (the page after
 * the instruction): a target on another page is an error, as with Intel's own.
 */
import { JCN_CONDITIONS } from './i4004';
import { assembleIntel, type EncodeContext, type IntelAsmResult } from './intel-asm';

const ONE: Record<string, number> = {
  NOP: 0x00,
  WRM: 0xe0, WMP: 0xe1, WRR: 0xe2, WPM: 0xe3, WR0: 0xe4, WR1: 0xe5, WR2: 0xe6, WR3: 0xe7,
  SBM: 0xe8, RDM: 0xe9, RDR: 0xea, ADM: 0xeb, RD0: 0xec, RD1: 0xed, RD2: 0xee, RD3: 0xef,
  CLB: 0xf0, CLC: 0xf1, IAC: 0xf2, CMC: 0xf3, CMA: 0xf4, RAL: 0xf5, RAR: 0xf6, TCC: 0xf7,
  DAC: 0xf8, TCS: 0xf9, STC: 0xfa, DAA: 0xfb, KBP: 0xfc, DCL: 0xfd,
};

const REG_OPS: Record<string, number> = { INC: 0x60, ADD: 0x80, SUB: 0x90, LD: 0xa0, XCH: 0xb0 };
const DATA_OPS: Record<string, number> = { BBL: 0xc0, LDM: 0xd0 };

function reg(s: string | undefined, ctx: EncodeContext): number {
  if (!s) return ctx.fail('a register (R0–R15) is needed');
  const m = /^R(\d+)$/i.exec(s.trim());
  const v = m ? Number(m[1]) : ctx.value(s);
  if (v < 0 || v > 15) ctx.fail(`no register ${s}`);
  return v;
}

function pair(s: string | undefined, ctx: EncodeContext): number {
  if (!s) return ctx.fail('a register pair (P0–P7) is needed');
  const t = s.trim();
  const m = /^P(\d)$/i.exec(t) ?? /^(\d)P$/i.exec(t);
  const v = m ? Number(m[1]) : ctx.value(t);
  if (v < 0 || v > 7) ctx.fail(`no register pair ${s}`);
  return v;
}

function nibble(s: string | undefined, ctx: EncodeContext): number {
  const v = ctx.value(s ?? '');
  if (ctx.pass === 2 && (v < 0 || v > 15)) ctx.fail(`${s} does not fit in four bits`);
  return v & 15;
}

/** A jump within the page the instruction ends on. */
function inPage(target: string | undefined, size: number, ctx: EncodeContext): number {
  const a = ctx.value(target ?? '');
  const page = (ctx.pc + size) & 0xf00;
  if (ctx.pass === 2 && (a & 0xf00) !== page) ctx.fail(`${target} (${a.toString(16).toUpperCase()}H) is not on this page (${(page >> 8).toString(16).toUpperCase()}00H–${(page >> 8).toString(16).toUpperCase()}FFH)`);
  return a & 0xff;
}

export function encode4004(op: string, ops: string[], ctx: EncodeContext): number[] | null {
  if (op in ONE) return [ONE[op]];
  if (op in REG_OPS) return [REG_OPS[op] | reg(ops[0], ctx)];
  if (op in DATA_OPS) return [DATA_OPS[op] | nibble(ops[0], ctx)];
  switch (op) {
    case 'JCN': {
      const c = ops[0]?.trim().toUpperCase() ?? '';
      const cond = c in JCN_CONDITIONS ? JCN_CONDITIONS[c] : nibble(c, ctx);
      return [0x10 | cond, inPage(ops[1], 2, ctx)];
    }
    case 'FIM':
      return [0x20 | (pair(ops[0], ctx) << 1), ctx.value(ops[1] ?? '') & 0xff];
    case 'SRC':
      return [0x21 | (pair(ops[0], ctx) << 1)];
    case 'FIN':
      return [0x30 | (pair(ops[0], ctx) << 1)];
    case 'JIN':
      return [0x31 | (pair(ops[0], ctx) << 1)];
    case 'JUN':
    case 'JMS': {
      const a = ctx.value(ops[0] ?? '') & 0xfff;
      return [(op === 'JUN' ? 0x40 : 0x50) | (a >> 8), a & 0xff];
    }
    case 'ISZ':
      return [0x70 | reg(ops[0], ctx), inPage(ops[1], 2, ctx)];
    default:
      return null;
  }
}

export function assemble4004(source: string): IntelAsmResult {
  return assembleIntel(source, encode4004, { addressBits: 12 });
}

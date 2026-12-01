/**
 * The machine's programs: every built-in program (its code and the sizes
 * its a.out claims), and which edition keeps which where.
 *
 * Sizes are estimates of the real PDP-11 binaries (text and data bytes, the
 * Sixth Edition's in C); the First Edition's programs were written in
 * assembly and are taken as half as big.
 */
import type { Edition } from '../editions';
import type { NativeProgram } from '../program';
import { cat, chmod, cp, date, echo, exitCmd, falseCmd, gotoCmd, ifCmd, kill, ln, ls, mkdir, mv, pwd, rm, rmdir, sleep, test, trueCmd, tty, wc } from './cmds';
import { ed } from './ed';
import { cron, getty, init, login } from './init';
import { bourneSh } from './sh-bourne';
import { thompsonSh } from './sh-thompson';
import { mail, mesg, ps, su, who, writeCmd } from './users';

export const PROGRAMS: NativeProgram[] = [
  { name: 'init', main: init, text: 1300, data: 200 },
  { name: 'getty', main: getty, text: 900, data: 300 },
  { name: 'login', main: login, text: 2300, data: 300 },
  { name: 'cron', main: cron, text: 1700, data: 200 },
  { name: 'sh-thompson', main: thompsonSh, text: 5100, data: 600, bss: 1200 },
  { name: 'sh-bourne', main: bourneSh, text: 17800, data: 2400, bss: 2000 },
  { name: 'ls', main: ls, text: 4300, data: 500, bss: 1600 },
  { name: 'cat', main: cat, text: 900, data: 100, bss: 512 },
  { name: 'echo', main: echo, text: 300 },
  { name: 'wc', main: wc, text: 900, data: 100, bss: 512 },
  { name: 'date', main: date, text: 1600, data: 200 },
  { name: 'cp', main: cp, text: 1100, bss: 512 },
  { name: 'mv', main: mv, text: 1500 },
  { name: 'rm', main: rm, text: 1000 },
  { name: 'ln', main: ln, text: 600 },
  { name: 'mkdir', main: mkdir, text: 800 },
  { name: 'rmdir', main: rmdir, text: 900 },
  { name: 'chmod', main: chmod, text: 800 },
  { name: 'pwd', main: pwd, text: 900 },
  { name: 'tty', main: tty, text: 500 },
  { name: 'kill', main: kill, text: 600 },
  { name: 'sleep', main: sleep, text: 400 },
  { name: 'who', main: who, text: 1100, bss: 512 },
  { name: 'ps', main: ps, text: 4300, data: 400, bss: 2400 },
  { name: 'mail', main: mail, text: 3800, data: 400, bss: 1024 },
  { name: 'write', main: writeCmd, text: 1600, data: 200 },
  { name: 'mesg', main: mesg, text: 600 },
  { name: 'su', main: su, text: 1600, data: 200 },
  { name: 'ed', main: ed, text: 8300, data: 1200, bss: 3000 },
  { name: 'test', main: test, text: 1900 },
  { name: 'if', main: ifCmd, text: 1500 },
  { name: 'goto', main: gotoCmd, text: 500 },
  { name: 'exit', main: exitCmd, text: 300 },
  { name: 'true', main: trueCmd, text: 64 },
  { name: 'false', main: falseCmd, text: 64 },
];

export interface Placement {
  path: string;
  /** The built-in program's name. */
  program: string;
  mode: number;
}

/** Where an edition keeps each built-in program. */
export function placements(e: Edition): Placement[] {
  const out: Placement[] = [];
  const put = (path: string, program: string, mode = 0o755) => out.push({ path, program, mode });
  put('/etc/init', 'init', 0o700);
  put('/etc/getty', 'getty', 0o700);
  put('/bin/login', 'login');
  put('/bin/sh', e.shell === 'bourne' ? 'sh-bourne' : 'sh-thompson');
  for (const p of ['ls', 'cat', 'echo', 'wc', 'date', 'cp', 'mv', 'rm', 'ln', 'mkdir', 'chmod', 'tty', 'who', 'write', 'mesg', 'ed']) put(`/bin/${p}`, p);
  put('/bin/mail', 'mail', 0o4755);
  put('/bin/su', 'su', 0o4755);
  if (e.id !== 'v1') {
    put('/bin/rmdir', 'rmdir');
    put('/bin/sleep', 'sleep');
  }
  if (e.id !== 'v1' && e.id !== 'v3') {
    put('/bin/kill', 'kill');
    put('/bin/pwd', 'pwd');
  }
  if (e.ps !== 'none') put(e.psPath, 'ps');
  if (e.cron !== 'none') put('/etc/cron', 'cron', 0o700);
  if (e.hasIf) {
    put('/bin/if', 'if');
    put('/bin/goto', 'goto');
    put('/bin/exit', 'exit');
  }
  if (e.hasTest) {
    put('/bin/test', 'test');
    put('/bin/true', 'true');
    put('/bin/false', 'false');
  }
  return out;
}

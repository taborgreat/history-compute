/**
 * The line printer and its spooler, as a Unix package (for Z, the 1986 lab;
 * any machine with a printer can install it): /dev/lp (an LP11 and its
 * driver, lp.ts, on the line-printer part), and 4.3BSD's lpr, lpd, lpq and
 * lprm (progs.ts) with their spool in /usr/spool/lpd.
 *
 *   import { LinePrinter, DEC_LP26_96 } from '../../parts/line-printer';
 *   const printer = new LinePrinter(sim, DEC_LP26_96);
 *   const lp = lprPackage(printer, { spl: false });      // false: the lab's driver, with its race
 *   new UnixSystem(sim, { …, packages: [lp.pkg] });
 *   lp.driver.trace.on((step) => paper.row(…));          // every step of the driver, for a Paper lens
 *   lp.driver.spl = true;                                // the fix
 *
 * lpr, lpq and lprm are in /usr/ucb (4.3BSD's place for Berkeley's
 * programs: put it on the PATH), lpd in /usr/lib.
 */
import type { LinePrinter } from '../../../parts/line-printer';
import { IFCHR } from '../stat';
import type { NativeProgram } from '../program';
import type { UnixPackage } from '../system';
import { LpDriver, MAJOR_LP, type LpDriverOptions } from './lp';
import { lpd, lpq, lpr, lprm, SPOOL } from './progs';

export * from './lp';
export { lpd, lpq, lpr, lprm, parseControl, SPOOL, PRINTER, type ControlFile } from './progs';

export const LPR_PROGRAMS: NativeProgram[] = [
  { name: 'lpr', main: lpr, text: 11_000, data: 2_000, bss: 3_000 },
  { name: 'lpd', main: lpd, text: 24_000, data: 3_000, bss: 6_000 },
  { name: 'lpq', main: lpq, text: 13_000, data: 2_000, bss: 3_000 },
  { name: 'lprm', main: lprm, text: 11_000, data: 2_000, bss: 3_000 },
];

export const PRINTCAP = 'lp|local line printer:\\\n\t:lp=/dev/lp:sd=/usr/spool/lpd:lf=/usr/adm/lpd-errs:sb:\n';

/** The printer's driver and the spooler for one machine. */
export function lprPackage(printer: LinePrinter, o: LpDriverOptions = {}): { pkg: UnixPackage; driver: LpDriver } {
  const driver = new LpDriver(printer, o);
  const pkg: UnixPackage = {
    programs: LPR_PROGRAMS,
    placements: [
      { path: '/usr/ucb/lpr', program: 'lpr', mode: 0o4755 },
      { path: '/usr/ucb/lpq', program: 'lpq', mode: 0o4755 },
      { path: '/usr/ucb/lprm', program: 'lprm', mode: 0o4755 },
      { path: '/usr/lib/lpd', program: 'lpd', mode: 0o4755 },
    ],
    install(s) {
      driver.install(s.kernel);
      s.fs.mknod('/dev/lp', IFCHR | 0o660, { major: MAJOR_LP, minor: 0 }, { uid: 1, gid: 1 });
      s.fs.mkdir(SPOOL, { mode: 0o775, uid: 1, gid: 1 });
      s.fs.writeFile('/etc/printcap', PRINTCAP, { mode: 0o644 });
    },
  };
  return { pkg, driver };
}

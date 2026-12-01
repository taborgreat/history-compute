/**
 * make (S. I. Feldman, "Make — A Program for Maintaining Computer Programs",
 * Software—Practice and Experience 9(4), April 1979), as a Unix package: it
 * reads the description file (makefile, else Makefile, or -f file), makes
 * each target's dependencies first, and runs a target's commands when the
 * target is missing or older than anything it depends on, comparing the
 * files' modification times. So after one file changes, only what depends on
 * it is compiled again.
 *
 *   unix.install(makePackage());           // /bin/make
 *   $ make                                 // the first target in the file
 *   cc -o fmt fmt.c                        // each command is printed, then run
 *   $ make
 *   `fmt' is up to date.
 *
 * Its words are 4.3BSD's (doname.c, misc.c, dosys.c): a command that fails
 * stops it with "*** Exit 1" and "Stop."; a file it has no rule for and that
 * doesn't exist, "Make:  Don't know how to make x.  Stop.". A command with
 * no shell metacharacters is run directly (found on the PATH); one with
 * them by sh -c. Flags: -f file, -n (print, don't run), -s (silent), -i
 * (ignore errors), -k (keep going with other targets), -t (touch);
 * NAME=value on the command line sets a macro. A command starting with @ is
 * not printed, one starting with - may fail.
 */
import { compute, creat, close, eprint, fork, print, readFile, stat, time, wait } from '../libc';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../program';
import type { UnixPackage } from '../system';
import { expand, MAKE_META, parseMakefile, type Makefile } from './makefile';

export { expand, parseMakefile, MAKE_META, type Makefile, type MakeRule } from './makefile';

/** Instructions make spends reading each line of its description file, and on each file it looks at (estimates). */
const PER_LINE = 1_500;
const PER_STAT = 600;

class MakeStop extends Error {}

interface Flags {
  noexec: boolean;
  silent: boolean;
  ignore: boolean;
  keepGoing: boolean;
  touch: boolean;
}

export function* make(x: Exec): Program {
  yield* compute(4_000);
  const fl: Flags = { noexec: false, silent: false, ignore: false, keepGoing: false, touch: false };
  let file: string | null = null;
  const overrides: Record<string, string> = {};
  const goals: string[] = [];
  const args = x.argv.slice(1);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-f') file = args[++i] ?? null;
    else if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (ch === 'n') fl.noexec = true;
        else if (ch === 's') fl.silent = true;
        else if (ch === 'i') fl.ignore = true;
        else if (ch === 'k') fl.keepGoing = true;
        else if (ch === 't') fl.touch = true;
      }
    } else if (/^[A-Za-z0-9_.]+=/.test(a)) {
      const eq = a.indexOf('=');
      overrides[a.slice(0, eq)] = a.slice(eq + 1);
    } else goals.push(a);
  }
  const fatal = function* (msg: string | null): Gen<never> {
    yield* eprint(msg === null ? '\nStop.\n' : `Make: ${msg}.  Stop.\n`);
    throw new MakeStop();
  };
  try {
    // the description file
    let text: string | number = -1;
    if (file) {
      text = yield* readFile(file);
      if (typeof text !== 'string') yield* fatal(`Cannot open ${file}`);
    } else {
      for (const name of ['makefile', 'Makefile']) {
        text = yield* readFile(name);
        if (typeof text === 'string') break;
      }
    }
    const src = typeof text === 'string' ? text : '';
    yield* compute(src.split('\n').length * PER_LINE);
    const mf: Makefile = parseMakefile(src, { CC: 'cc', ...overrides });
    if (mf.errors.length) yield* fatal(mf.errors[0].replace(/^line (\d+): (.*)$/, 'line $1: $2'));
    if (!goals.length) {
      if (!mf.first) yield* fatal('No arguments or description file');
      goals.push(mf.first!);
    }
    const env = x.envp;
    const pathDirs = (env.PATH ?? ':/bin:/usr/bin').split(':').map((d) => d || '.');
    const done = new Map<string, { ok: boolean; did: boolean; t: number }>();
    let errors = 0;

    /** Run one command line; its exit status. */
    const run = function* (cmd: string): Gen<number> {
      if (MAKE_META.test(cmd)) {
        const pid = yield* fork(function* (): Program {
          yield sys.exec('/bin/sh', ['sh', '-c', cmd], env);
          yield* eprint(`Make: Cannot load /bin/sh.  Stop.\n`);
          return 1;
        });
        return yield* reap(pid);
      }
      const argv = cmd.split(/\s+/).filter(Boolean);
      if (!argv.length) return 0;
      const pid = yield* fork(function* (): Program {
        const dirs = argv[0].includes('/') ? [''] : pathDirs;
        for (const d of dirs) yield sys.exec(d ? `${d}/${argv[0]}` : argv[0], argv, env);
        yield* eprint(`Make: Cannot load ${argv[0]}.  Stop.\n`);
        return 1;
      });
      return yield* reap(pid);
    };
    const reap = function* (pid: number): Gen<number> {
      if (pid < 0) return 1 << 8;
      for (;;) {
        const r = yield* wait();
        if (typeof r === 'number') return 1 << 8;
        if (r.pid === pid) return r.status;
      }
    };
    const mtimeOf = function* (name: string): Gen<number> {
      yield* compute(PER_STAT);
      const st = yield* stat(name);
      return typeof st === 'number' ? 0 : st.mtime;
    };

    const doname = function* (name: string, level: number): Gen<{ ok: boolean; did: boolean; t: number }> {
      const seen = done.get(name);
      if (seen) return seen;
      const r = mf.rules.get(name);
      const tTarget = yield* mtimeOf(name);
      let ok = true;
      let did = false;
      const newer: string[] = [];
      for (const d of r?.deps ?? []) {
        const sub = yield* doname(d, level + 1);
        if (!sub.ok) ok = false;
        did ||= sub.did;
        if (sub.t > tTarget || sub.t === 0) newer.push(d);
      }
      if (!ok) {
        if (level === 0) yield* print(`\`${name}' not remade because of errors\n`);
        const res = { ok: false, did, t: tTarget };
        done.set(name, res);
        return res;
      }
      const exists = tTarget > 0;
      if (!r || (!r.cmds.length && !r.deps.length)) {
        if (!exists && !r) {
          if (fl.keepGoing) {
            yield* print(`Don't know how to make ${name}\n`);
            errors++;
            const res = { ok: false, did, t: 0 };
            done.set(name, res);
            return res;
          }
          yield* fatal(` Don't know how to make ${name}`);
        }
        const res = { ok: true, did, t: tTarget };
        done.set(name, res);
        return res;
      }
      let t = tTarget;
      if (!exists || newer.length) {
        if (r.cmds.length) {
          const lookup = (m: string) => (m === '@' ? name : m === '?' ? newer.join(' ') : m === '*' ? name.replace(/\.[^.]*$/, '') : mf.macros.get(m));
          if (fl.touch) {
            if (!fl.silent) yield* print(`touch(${name})\n`);
            const fd = yield* creat(name, 0o666);
            if (fd >= 0) yield* close(fd);
          } else
            for (const raw of r.cmds) {
              let cmd = expand(raw, lookup).trim();
              let quiet = fl.silent;
              let mayFail = fl.ignore;
              while (cmd.startsWith('@') || cmd.startsWith('-')) {
                if (cmd[0] === '@') quiet = true;
                else mayFail = true;
                cmd = cmd.slice(1).trimStart();
              }
              if (!quiet || fl.noexec) yield* print(`${cmd}\n`);
              if (fl.noexec) continue;
              const status = yield* run(cmd);
              if (status !== 0) {
                const sig = status & 0x7f;
                yield* print(sig ? `*** Signal ${sig}` : `*** Exit ${status >> 8}`);
                if (mayFail) {
                  yield* print(' (ignored)\n');
                  continue;
                }
                yield* print('\n');
                if (!fl.keepGoing) yield* fatal(null);
                errors++;
                const res = { ok: false, did: true, t: tTarget };
                done.set(name, res);
                return res;
              }
            }
          did = true;
        }
        const after = yield* mtimeOf(name);
        t = after || (yield* time());
      }
      if (level === 0 && !did) yield* print(`\`${name}' is up to date.\n`);
      const res = { ok: true, did, t };
      done.set(name, res);
      return res;
    };

    for (const g of goals) yield* doname(g, 0);
    return errors ? 1 : 0;
  } catch (err) {
    if (err instanceof MakeStop) return 1;
    throw err;
  }
}

export const MAKE_PROGRAMS: NativeProgram[] = [{ name: 'make', main: make, text: 22_000, data: 4_000, bss: 9_000 }];

/** make for a Unix machine: /bin/make. */
export function makePackage(): UnixPackage {
  return {
    programs: MAKE_PROGRAMS,
    placements: [{ path: '/bin/make', program: 'make' }],
  };
}

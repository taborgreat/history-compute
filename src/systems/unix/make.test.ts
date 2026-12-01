/**
 * make on 4.3BSD: it builds what is missing or older than what it depends
 * on, and nothing else; it prints each command, stops at the first that
 * fails, and says when there is nothing to do or no rule.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { TerminalLine } from '../terminal';
import { GlassTerminal, GlassTypist, glassFormat } from '../terminal/glass';
import { UnixSystem } from './index';
import { makePackage, parseMakefile, expand } from './make';

const HELLO = 'main()\n{\n\tprintf("hello, world\\n");\n}\n';
const BYE = 'main()\n{\n\tprintf("goodbye\\n");\n}\n';
const MAKEFILE = 'all: hello bye\n\nhello: hello.c\n\tcc -o hello hello.c\n\nbye: bye.c\n\tcc -o bye bye.c\n';

function lab(files: Record<string, string>) {
  const sim = new Sim({ seed: 4 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 10;
  const unix = new UnixSystem(sim, {
    hostname: 'labvax',
    edition: '4.3bsd',
    users: [{ name: 'ann', uid: 20, files }],
    lines: 1,
    packages: [makePackage()],
  });
  const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty00') });
  unix.attach(0, vt.port);
  const typist = new GlassTypist(sim, vt, { cps: 20 });
  let out = '';
  vt.port.sentByte.on(({ byte }) => (out += String.fromCharCode(byte)));
  const line = (text: string) => {
    const t = unix.tty(0);
    sim.runUntilTrue(() => t.wantsLine && !typist.busy, { maxTime: sim.now + minutes(5) });
    typist.type(text + '\r');
    sim.runUntilTrue(() => !typist.busy, { maxTime: sim.now + minutes(1) });
    sim.runUntilTrue(() => t.wantsLine, { maxTime: sim.now + minutes(5) });
  };
  const transcript = () => out.replace(/\r/g, '');
  return { sim, unix, line, transcript };
}

describe('make: reading the description file', () => {
  it('macros, rules, commands and continued lines', () => {
    const mf = parseMakefile('# the lab\nCFLAGS = -O\nOBJ = a b\nall: $(OBJ) \\\n  c\n\tcc $(CFLAGS) -o $@ x.c\n', { CC: 'cc' });
    expect(mf.first).toBe('all');
    expect(mf.rules.get('all')!.deps).toEqual(['a', 'b', 'c']);
    expect(mf.rules.get('all')!.cmds).toEqual(['cc $(CFLAGS) -o $@ x.c']);
    expect(expand('cc $(CFLAGS) ${CC} $$HOME -o $@', (n) => (n === '@' ? 'prog' : mf.macros.get(n)))).toBe('cc -O cc $HOME -o prog');
  });

  it('a command line macro wins over the file', () => {
    const mf = parseMakefile('CFLAGS = -O\nx: y\n', { CFLAGS: '-g' });
    expect(mf.macros.get('CFLAGS')).toBe('-g');
  });
});

describe('make on 4.3BSD', () => {
  it('builds both programs, then says it is up to date, then rebuilds only what changed', () => {
    const m = lab({ 'hello.c': HELLO, 'bye.c': BYE, Makefile: MAKEFILE });
    m.line('ann');
    m.line('make');
    m.sim.runFor(sec(2));
    let t = m.transcript();
    expect(t).toContain('$ make\ncc -o hello hello.c\ncc -o bye bye.c\n$ ');
    m.line('hello');
    expect(m.transcript()).toContain('hello, world');
    m.line('make');
    expect(m.transcript()).toContain("`all' is up to date.");
    // a minute later ann changes bye.c: only bye is compiled again
    m.sim.runFor(minutes(1));
    m.unix.fs.writeFile('/usr/ann/bye.c', BYE.replace('goodbye', 'see you'), { uid: 20, gid: 1, mode: 0o644 });
    const before = m.transcript().length;
    m.line('make');
    t = m.transcript().slice(before);
    expect(t).toContain('cc -o bye bye.c');
    expect(t).not.toContain('cc -o hello');
    m.line('bye');
    expect(m.transcript()).toContain('see you');
  });

  it('a command that fails stops make: *** Exit 1, then Stop.', () => {
    const m = lab({ 'bad.c': 'main()\n{\n\tx = 1;\n}\n', Makefile: 'bad: bad.c\n\tcc -o bad bad.c\n' });
    m.line('ann');
    m.line('make');
    const t = m.transcript();
    expect(t).toContain('cc -o bad bad.c\n3: x undefined\n*** Exit 1\n\nStop.\n');
  });

  it('no rule and no file: Make:  Don\'t know how to make; -n prints without running', () => {
    const m = lab({ Makefile: MAKEFILE, 'hello.c': HELLO });
    m.line('ann');
    m.line('make bye');
    expect(m.transcript()).toContain("Make:  Don't know how to make bye.c.  Stop.");
    m.line('make -n hello');
    expect(m.transcript()).toContain('$ make -n hello\ncc -o hello hello.c\n$ ');
    expect(m.unix.fs.exists('/usr/ann/hello')).toBe(false);
  });
});

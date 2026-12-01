/**
 * SCCS: the s-file exactly as release 4 wrote it (checked against the
 * "lang" example of the 1977 SCCS/PWB User's Manual, checksums and all),
 * any old version rebuilt exactly, and the lock.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { Model33, Typist } from '../terminal';
import { newSFile, parseSFile, rebuild, SOH, weave, writeSFile, type SFile } from './sccs';
import { UnixSystem } from './index';

const LANG = ['c', 'pl/i', 'fortran', 'cobol', 'algol'];

function addDelta(s: SFile, base: number, sid: string, date: string, lines: string[], comment: string) {
  const serial = Math.max(...s.deltas.map((d) => d.serial)) + 1;
  const stats = weave(s, base, serial, lines);
  s.deltas.unshift({ type: 'D', sid, date, user: 'smith', serial, pred: base, stats, mrs: [], comments: [comment] });
}

describe('SCCS: the s-file', () => {
  it('writes the manual\'s example byte for byte, checksums included', () => {
    const s = newSFile(LANG, 'smith', '77/06/01 10:15:00');
    expect(writeSFile(s).split('\n')[0]).toBe(`${SOH}h06207`);
    addDelta(s, 1, '1.2', '77/06/02 14:30:45', [...LANG, 'snobol', 'ratfor'], 'added more languages');
    expect(writeSFile(s).split('\n')[0]).toBe(`${SOH}h13064`);
    addDelta(s, 2, '2.1', '77/06/03 09:05:12', ['c', 'pl/i', 'fortran', 'algol', 'snobol', 'ratfor'], 'deleted cobol from list of languages');
    const text = writeSFile(s);
    const want = [
      'h20104',
      's 00000/00001/00006',
      'd D 2.1 77/06/03 09:05:12 smith 3 2',
      'c deleted cobol from list of languages',
      'e',
      's 00002/00000/00005',
      'd D 1.2 77/06/02 14:30:45 smith 2 1',
      'c added more languages',
      'e',
      's 00005/00000/00000',
      'd D 1.1 77/06/01 10:15:00 smith 1 0',
      'e',
      'u',
      'U',
      't',
      'T',
      'I 1',
      '-c',
      '-pl/i',
      '-fortran',
      'D 3',
      '-cobol',
      'E 3',
      '-algol',
      'I 2',
      '-snobol',
      '-ratfor',
      'E 2',
      'E 1',
    ]
      .map((l) => (l.startsWith('-') ? l.slice(1) : SOH + l))
      .join('\n');
    expect(text).toBe(want + '\n');
    // and reads back
    const back = parseSFile(text);
    expect(back.deltas.map((d) => d.sid)).toEqual(['2.1', '1.2', '1.1']);
  });

  it('three deltas later, every old version rebuilds exactly', () => {
    const versions = [LANG, [...LANG, 'snobol'], ['c', 'fortran', 'cobol', 'algol', 'snobol', 'lisp'], ['lisp', 'c', 'fortran', 'algol']];
    const s = newSFile(versions[0], 'ann', '77/06/01 10:00:00');
    for (let k = 1; k < versions.length; k++) addDelta(s, k, `1.${k + 1}`, `77/06/0${k + 1} 10:00:00`, versions[k], `change ${k}`);
    const again = parseSFile(writeSFile(s));
    versions.forEach((v, k) => expect(rebuild(again, k + 1).lines).toEqual(v));
  });

  it('a corrupted file is noticed by its checksum', () => {
    const text = writeSFile(newSFile(LANG, 'ann', '77/06/01 10:00:00')).replace('fortran', 'FORTRAN');
    expect(() => parseSFile(text)).toThrow(/corrupted file \(co6\)/);
  });
});

describe('SCCS on PWB/UNIX: two people and one letter', () => {
  function pwb() {
    const sim = new Sim({ seed: 5 });
    sim.calendar = { year: 1977, month: 6, day: 1 };
    sim.clockStart = 9;
    const unix = new UnixSystem(sim, {
      hostname: 'pwb',
      edition: 'pwb',
      // the project's s-files in /usr/proj, each person working in a directory of their own under it
      users: [
        { name: 'ann', uid: 10, home: '/usr/proj/ann' },
        { name: 'bob', uid: 11, home: '/usr/proj/bob' },
      ],
      files: { '/usr/proj/note': 'Dear Sir,\nThank you for your letter.\nYours,\nAnn\n' },
    });
    unix.fs.find('/usr/proj')!.mode = 0o40777;
    const ttys = [0, 1].map((i) => {
      const tty = new Model33(sim, { set: 'KSR', duplex: 'full' });
      unix.attach(i, tty.port, { upperOnly: true });
      return { tty, typist: new Typist(sim, tty, { cps: 10 }) };
    });
    const line = (i: number, text: string) => {
      const t = unix.tty(i);
      sim.runUntilTrue(() => t.wantsLine && ttys[i].tty.canType, { maxTime: sim.now + minutes(2) });
      ttys[i].typist.type(text + '\r');
      sim.runUntilTrue(() => !ttys[i].typist.busy, { maxTime: sim.now + minutes(2) });
      sim.runUntilTrue(() => t.wantsLine, { maxTime: sim.now + minutes(2) });
    };
    return { sim, unix, ttys, line };
  }

  it('admin, get -e, a second get -e refused with ge17, delta, prs', () => {
    const { sim, unix, ttys, line } = pwb();
    line(0, 'ann');
    line(1, 'bob');
    line(0, 'admin -i../note ../s.note');
    line(0, 'get -e ../s.note');
    line(1, 'get -e ../s.note');
    sim.runFor(sec(10));
    const bob = ttys[1].tty.paperText();
    // the Model 33 has no backquote: upper-case mode prints it as \'
    expect(bob).toMatch(/1\.1\nERROR \[\.\.\/S\.NOTE\]: BEING EDITED: \\'1\.1 1\.2 ANN 77\/06\/01 09:\d\d:\d\d' \(GE17\)/);
    expect(unix.fs.readFile('/usr/proj/p.note')).toMatch(/^1\.1 1\.2 ann 77\/06\/01 09:\d\d:\d\d\n$/);
    // ann edits her copy and makes the delta
    unix.fs.writeFile('/usr/proj/ann/note', 'Dear Sir,\nThank you for your kind letter.\nYours,\nAnn\n', { uid: 10, gid: 1, mode: 0o644 });
    line(0, 'delta ../s.note');
    line(0, 'kinder');
    sim.runFor(sec(10));
    const ann = ttys[0].tty.paperText();
    expect(ann).toContain('COMMENTS? KINDER');
    expect(ann).toMatch(/1\.2\n1 INSERTED\n1 DELETED\n3 UNCHANGED/);
    expect(unix.fs.exists('/usr/proj/p.note')).toBe(false);
    // now bob may edit it
    line(1, 'get -e ../s.note');
    sim.runFor(sec(10));
    expect(ttys[1].tty.paperText()).toMatch(/1\.2\n4 LINES/);
    // yesterday's version still rebuilds
    line(0, 'get -r1.1 -p ../s.note');
    sim.runFor(sec(10));
    expect(ttys[0].tty.paperText()).toContain('THANK YOU FOR YOUR LETTER.');
  });

  it("help prints PWB's own words; each error carries its code", () => {
    const { sim, unix, ttys, line } = pwb();
    line(0, 'ann');
    line(0, 'help ge4');
    line(0, 'help ge99');
    line(0, 'get');
    line(0, 'get ../note');
    line(0, 'admin -i../note ../s.note');
    line(0, 'admin -i../note ../s.note');
    line(0, 'get -r1.5 ../s.note');
    line(0, 'delta ../s.note');
    line(0, 'nothing yet');
    sim.runFor(sec(10));
    const ann = ttys[0].tty.paperText();
    // upper-case mode: the backquote prints as \'
    expect(ann).toContain("% HELP GE4\n\nGE4:\n\"WRITABLE \\'...' EXISTS\"\nFOR SAFETY'S SAKE, SCCS WON'T OVERWRITE AN EXISTING G-FILE IF IT'S WRI");
    // (a line longer than the Model 33's 72 columns prints its end over the last column)
    expect(ann).toContain("\nIF YOU DON'T NEED THE G-FILE, REMOVE IT AND RERUN THE GET COMMAND.\n");
    expect(ann).toContain('% HELP GE99\n\nERROR: GE99 NOT FOUND (HE1)\n');
    expect(ann).toContain('% GET\nERROR: MISSING FILE ARG (CM3)\n');
    expect(ann).toContain('% GET ../NOTE\nERROR [../NOTE]: NOT AN SCCS FILE (CO1)\n');
    expect(ann).toContain('ERROR [../S.NOTE]: FILE ../S.NOTE EXISTS (AD19)\n');
    expect(ann).toContain('% GET -R1.5 ../S.NOTE\nERROR [../S.NOTE]: NONEXISTENT SID (GE5)\n');
    // delta asks first, then finds no edited copy here
    expect(ann).toContain("COMMENTS? NOTHING YET\nERROR [../S.NOTE]: \\'NOTE' NONEXISTENT (UT4)\n");
    expect(unix.fs.readFile('/usr/lib/help/ge')).toContain('-17\n"being edited: `...\'"\n');
  });

  it('get -e of an old version makes a branch, 1.1.1.1, as newsid() did', () => {
    const { sim, unix, ttys, line } = pwb();
    line(0, 'ann');
    line(1, 'bob');
    line(0, 'admin -i../note ../s.note');
    line(0, 'get -e ../s.note');
    unix.fs.writeFile('/usr/proj/ann/note', 'Dear Sir,\nThank you for your kind letter.\nYours,\nAnn\n', { uid: 10, gid: 1, mode: 0o644 });
    line(0, 'delta ../s.note');
    line(0, 'kinder');
    // bob goes back to 1.1: 1.2 is made already, so his change is a branch
    line(1, 'get -e -r1.1 ../s.note');
    expect(unix.fs.readFile('/usr/proj/p.note')).toMatch(/^1\.1 1\.1\.1\.1 bob /);
    unix.fs.writeFile('/usr/proj/bob/note', 'Dear Sir,\nThank you for your letter.\nSee you on Friday.\nYours,\nAnn\n', { uid: 11, gid: 1, mode: 0o644 });
    line(1, 'delta ../s.note');
    line(1, 'friday');
    sim.runFor(sec(10));
    expect(ttys[1].tty.paperText()).toMatch(/COMMENTS\? FRIDAY\nNO ID KEYWORDS \(CM7\)\n1\.1\.1\.1\n1 INSERTED\n0 DELETED\n4 UNCHANGED/);
    const s = parseSFile(unix.fs.readFile('/usr/proj/s.note')!);
    expect(s.deltas.map((d) => `${d.sid} ${d.serial} ${d.pred}`)).toEqual(['1.1.1.1 3 1', '1.2 2 1', '1.1 1 0']);
    // the trunk's newest is still 1.2 (without bob's line); the branch has bob's line and not ann's change
    expect(rebuild(s, 2).lines).toEqual(['Dear Sir,', 'Thank you for your kind letter.', 'Yours,', 'Ann']);
    expect(rebuild(s, 3).lines).toEqual(['Dear Sir,', 'Thank you for your letter.', 'See you on Friday.', 'Yours,', 'Ann']);
    line(0, 'get -p ../s.note');
    sim.runFor(sec(10));
    expect(ttys[0].tty.paperText()).toMatch(/% GET -P \.\.\/S\.NOTE\n1\.2\nDEAR SIR,\nTHANK YOU FOR YOUR KIND LETTER\./);
  });
});

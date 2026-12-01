/**
 * G4's Done-when list, headless:
 *  - paths resolve through the tree; a file with no access is refused
 * plus: the access rules (search on every directory, the most specific ACL
 * entry), the Model 33 conventions, set_acl, the Paper rows, the message
 * put where only your friend can read it, auto-carry, the mission.
 */
import { describe, expect, it } from 'vitest';
import { minutes, sec } from '../../core/time';
import { line } from '../../systems/timeshare';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { canonical, render, typed, unrender } from './escapes';
import { ERR, FileSystem, normMode, pathOf } from './fs';
import station from './index';
import { FRIEND_MESSAGE } from './missions';
import type { G4Model } from './model';

const mount = (message = 'HELLO') => {
  const b = mountHeadless(station, { message });
  return Object.assign(b, { m: b.model as G4Model });
};

/** Log you in and type Multics lines at tty1 (escaped for the Model 33), then let it all print. */
function session(m: G4Model, b: ReturnType<typeof mount>, lines: string[]) {
  const seat = m.seats[0];
  seat.op.run([line(typed('login Adams Alpha')), line(typed('rose')), ...lines.map((l) => line(typed(l)))]);
  b.sim.runUntilTrue(() => !seat.op.busy, { maxTime: minutes(10) });
  b.sim.runFor(sec(40));
  return seat.tty.paperText();
}

describe('G4 · paths resolve through the tree; a file with no access is refused', () => {
  it('absolute, relative and upward paths reach the same segments', () => {
    const b = mount();
    const p = session(b.m, b, ['print >udd>Alpha>Adams>notes', 'print notes', 'print <Green>results', 'print >user_dir_dir>Alpha>Green>results', 'pwd']);
    // the Model 33 prints capitals after a backslash
    expect(p.split('\\NOTES FOR THE \\THURSDAY MEETING').length - 1).toBe(2);
    expect(p.split('\\RUN 14: 2.31 SECONDS.').length - 1).toBe(2);
    expect(p).toContain('>UDD>\\ALPHA>\\ADAMS');
  });

  it('a segment with no access, and a directory you may not search, are refused in Multics’s words', () => {
    const b = mount();
    const p = session(b.m, b, ['print >udd>Alpha>Cole>reading', 'print >udd>Alpha>Holt>diary', 'cwd >udd>Alpha>Holt', 'list >udd>Alpha>Cole', 'print >udd>Alpha>Adams>nothing_here']);
    // long lines are folded at the Model 33's 72 columns: read them joined up
    const text = unrender(p).replace(/\n/g, '');
    expect(text).toContain(`print: ${ERR.moderr} >udd>Alpha>Cole>reading`);
    expect(text).toContain(`print: ${ERR.dirAccess} >udd>Alpha>Holt>diary`);
    expect(text).toContain(`change_wdir: ${ERR.moderr} >udd>Alpha>Holt`);
    expect(text).toContain(`list: ${ERR.moderr} >udd>Alpha>Cole`);
    expect(text).toContain(`print: ${ERR.noentry} >udd>Alpha>Adams>nothing_here`);
    expect(text).not.toContain('Private.');
    // the Paper lens shows the walk, and where it was refused
    const rows = b.paper.rows.filter((r) => r.cells.op === 'print');
    const holt = rows.filter((r) => r.cells.at.startsWith('>udd>Alpha>Holt'));
    expect(holt.some((r) => r.cells.ok === 'REFUSED' && r.cells.need === 'e')).toBe(true);
    expect(rows.some((r) => r.cells.at === '>' && r.cells.need === 'e' && r.cells.ok === 'yes')).toBe(true);
  });

  it('the rules: search every directory on the way, then the entry’s own list; the most specific entry decides', () => {
    const fs = new FileSystem();
    const a = fs.make(fs.root, 'a', 'dir', [{ who: '*.*', mode: 'e' }], 'x.y');
    const s = fs.make(a, 's', 'seg', [{ who: '*.P', mode: 'r' }, { who: 'Bad.P', mode: '' }], 'x.y', ['hi']);
    expect(fs.walk('Ann.P', fs.root, '>a>s', 'r').ok).toBe(true);
    expect(fs.walk('Bad.P', fs.root, '>a>s', 'r').error).toBe(ERR.moderr); // Bad.P is more specific than *.P
    expect(fs.walk('Ann.Q', fs.root, '>a>s', 'r').error).toBe(ERR.moderr);
    fs.setAcl(a, '*.*', '');
    expect(fs.walk('Ann.P', fs.root, '>a>s', 'r').error).toBe(ERR.dirAccess);
    expect(fs.canRead('Ann.P', s)).toBe(false);
    expect(pathOf(s)).toBe('>a>s');
    expect(normMode('wr')).toBe('rw');
    expect(normMode('null')).toBe('');
    expect(normMode('x')).toBeNull();
  });
});

describe('G4 · Multics at a capitals-only Model 33', () => {
  it('letters are small, a backslash makes a capital; # erases, @ kills; output shows capitals after a backslash', () => {
    expect(canonical('LOGIN \\ADAMS \\ALPHA')).toBe('login Adams Alpha');
    expect(canonical('PRINT NOTS#ES')).toBe('print notes');
    expect(canonical('XYZ@LIST')).toBe('list');
    expect(canonical('A\\#B')).toBe('a#b');
    expect(render('Adams.Alpha logged in')).toBe('\\ADAMS.\\ALPHA LOGGED IN');
    expect(typed('Meet me at 5.')).toBe('\\MEET ME AT 5.');
    expect(canonical(typed('Meet me @ the Coop #5'))).toBe('Meet me @ the Coop #5');
    expect(unrender(render('Meet me at the Coop.'))).toBe('Meet me at the Coop.');
  });

  it('login asks for the password and doesn’t print it back', () => {
    const b = mount();
    const p = session(b.m, b, []);
    expect(p).toContain('\\PASSWORD:');
    expect(p).not.toContain('ROSE');
    expect(p).toMatch(/\\ADAMS\.\\ALPHA LOGGED IN 10\/14\/69 \d{4}\.\d EDT \\TUE/);
    expect(p).toMatch(/R 14:\d\d \d\.\d{3}/);
  });
});

describe('G4 · the message: where only your friend can read it', () => {
  it('auto-carry writes it with edm, sets its ACL for Cole only, and Cole prints it later', () => {
    const b = mount(FRIEND_MESSAGE);
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.stats().friendReadAt !== null, { maxTime: minutes(30) });
    b.sim.runFor(sec(30));
    const n = b.m.messageNode()!;
    expect(pathOf(n)).toBe('>udd>Alpha>Adams>note');
    expect(n.lines.join(' ')).toBe(FRIEND_MESSAGE);
    expect(b.m.readers(n).sort()).toEqual(['Adams.Alpha', 'Cole.Alpha']);
    expect(b.message.received.trim()).toBe(FRIEND_MESSAGE);
    expect(b.m.seats[1].tty.paperText()).toContain('\\MEET ME AT THE \\COOP AT 5. \\TELL NO ONE.');
    const steps = b.message.trail.filter((t) => t.station === 'g4').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely');
    thread.current!.sent = 3;
    const b = mountHeadless(station, { thread });
    expect(b.courier.peek()).toBe('i');
    b.model.adapter.carry!({ maxChars: 5 });
    b.sim.runUntilTrue(() => (b.message.sent ?? 0) >= 8, { maxTime: minutes(10) });
    expect(b.message.sent).toBe(8);
  });

  it('the adapter keeps case through the escapes', () => {
    const b = mount();
    expect(b.m.adapter.decode(b.m.adapter.encode('Meet me at the Coop.'))).toBe('Meet me at the Coop.');
  });
});

describe('G4 · the mission', () => {
  it('put a message where only your friend can read it', () => {
    const b = mount();
    const run = b.mission('only-your-friend');
    expect(b.message.text).toBe(FRIEND_MESSAGE);
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: minutes(60) });
    expect(run.state.complete).toBe(true);
    expect(b.m.stats().friendReadAt!).toBeGreaterThanOrEqual(minutes(20));
    const wall = run.wallText('');
    expect(wall).toContain('>udd>Alpha>Adams>note');
    expect(wall).toMatch(/\d+ of them backslashes/);
    expect(wall).toContain('April 1969');
  });

  it('a message left readable by the whole project does not count', () => {
    const b = mount();
    const run = b.mission('only-your-friend');
    const seat = b.m.seats[0];
    seat.op.run([line(typed('login Adams Alpha')), line(typed('rose')), line(typed('edm note')), line(typed(FRIEND_MESSAGE)), line('.'), line('W'), line('Q'), line(typed('sa note r *.Alpha'))]);
    b.sim.runUntilTrue(() => !seat.op.busy, { maxTime: minutes(10) });
    b.sim.runFor(sec(10));
    run.check();
    expect(run.state.goals[1]).toBe(true); // Cole can read it…
    expect(run.state.goals[2]).toBe(false); // …but so can Holt and Green
  });
});

/**
 * Z · the 1986 lab: its Done-when list, headless.
 *
 *  - Five sessions compile at once, and each is visibly slower than one alone
 *  - At night with one user, the same compile is fast
 *  - The race bug can be found from the Paper lens alone (its rows show the interleaving and the lost update)
 *  - Everything on this Bench is a carried part from an earlier station
 *
 * and what to feel along the way: who shows the room, SCCS deltas, ps aux,
 * lpr, mail between the users, UUCP out at night, sendmail speaking SMTP to
 * the Sun over its own TCP socket, and pat reading mail that came over UUCP
 * and TCP/IP in the Sun's own mail tool (I5's Sun: its windows, keyboard and
 * optical mouse); the mission.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaperRow } from '../../core/paper';
import { hours, minutes, ms, sec } from '../../core/time';
import { MOUSE_SUN_OPTICAL } from '../../parts/mouse';
import { PARTS, partSpec } from '../../parts/registry';
import { SunWorkstation } from '../../systems/sun';
import { parseSFile } from '../../systems/unix';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { FAR_NAME, START_HOUR } from './lab';
import { MISSION_TEXT, TOMORROW_8AM } from './missions';
import type { ZModel } from './model';
import { LAB_TAGS, PART_VIEWS } from './parts';
import { PROJECT } from './project';

type Mounted = ReturnType<typeof mountHeadless<ZModel>>;

/** Everything sent to each terminal, from the start. */
function transcripts(b: Mounted) {
  const out = new Map<string, string>();
  for (const t of b.model.terms) {
    out.set(t.person.id, '');
    t.term.port.sentByte.on(({ byte }) => out.set(t.person.id, out.get(t.person.id) + String.fromCharCode(byte)));
  }
  return (id: string) => (out.get(id) ?? '').replace(/\r/g, '');
}

/** The bench's whole day, from 9 on Tuesday to `hour` (on day `day`). */
function day(opts: { until: number; day?: number; carry?: boolean; spl?: boolean } = { until: 24 }) {
  const thread = new ThreadStore(null);
  thread.write('The tape goes out on Friday.');
  const b = mountHeadless(station, { thread, params: { spl: opts.spl ?? false } });
  const log = transcripts(b);
  if (opts.carry) {
    b.sim.runFor(hours(5.5));
    b.model.adapter.carry!();
  }
  b.sim.runUntil(hours((opts.day ?? 0) * 24 + opts.until - START_HOUR));
  return { b, log };
}

const secs = (c: { t0: number; t1: number | null }) => (c.t1! - c.t0) / 1e6;

describe('Z · the day: five compiles at once, and one at night', () => {
  const { b, log } = day({ until: 23.5 });
  const m = b.model;

  it('everyone logs in on their own tty, and who shows the room', () => {
    const who = /\$ who\n((\S+ +tty0\d +Oct 14 \d\d:\d\d\n){5})/.exec(log('sam'));
    expect(who, 'sam’s who').not.toBeNull();
    for (const name of ['you', 'ann', 'sam', 'liz', 'raj']) expect(who![1]).toMatch(new RegExp(`${name} +tty0\\d`));
  });

  it('five sessions compile at once, and each is visibly slower than one alone', () => {
    const alone = m.compiles.filter((c) => c.t1 !== null && c.together === 1);
    const five = m.compiles.filter((c) => c.t1 !== null && c.together >= 5);
    expect(alone.length).toBeGreaterThan(2);
    expect(five.length).toBeGreaterThanOrEqual(5);
    // five people, each with a compile of their own running in the same minutes
    expect(new Set(five.map((c) => c.who)).size).toBe(5);
    const aloneS = Math.min(...alone.map(secs));
    expect(aloneS).toBeGreaterThan(1);
    for (const c of five) expect(secs(c), `${c.who}'s ${c.file}`).toBeGreaterThan(2 * aloneS);
    const avgFive = five.reduce((a, c) => a + secs(c), 0) / five.length;
    expect(avgFive).toBeGreaterThan(3 * aloneS);
    // the load average shows it
    expect(m.stats().peakLoad).toBeGreaterThan(1.5);
  });

  it('ps aux shows whose compile is eating the machine', () => {
    const t = log('sam');
    const i = t.indexOf('USER       PID %CPU');
    expect(i).toBeGreaterThan(0);
    const table = t.slice(i).split('\n').slice(0, 11);
    expect(table[0]).toBe('USER       PID %CPU %MEM   SZ  RSS TT STAT  TIME COMMAND');
    // the compiles are there, each with its owner's name
    const compiling = table.filter((l) => /\b(make|cc -o|\/lib\/c[01]|\/bin\/as|\/bin\/ld)\b/.test(l));
    expect(new Set(compiling.map((l) => l.split(/\s+/)[0])).size).toBeGreaterThanOrEqual(4);
    // sorted by %CPU, highest first (sam's own make, in the background, prints into the middle of it: those lines are torn)
    const pcts = table.slice(1).filter((l) => /^\w+ +\d+ +\d+\.\d +\d+\.\d +\d+ +\d+ /.test(l)).map((l) => Number(l.split(/\s+/)[2]));
    expect(pcts.length).toBeGreaterThan(4);
    expect(pcts[0]).toBeGreaterThan(5);
    for (let k = 1; k < pcts.length; k++) expect(pcts[k]).toBeLessThanOrEqual(pcts[k - 1]);
  });

  it('at night with one user, the same compile is fast, and the load has fallen', () => {
    const night = m.compiles.filter((c) => c.t1 !== null && c.who === 'raj' && c.file.includes('sort') && (b.sim.timeOfDay(c.t0) ?? 0) >= 21);
    expect(night.length).toBe(1);
    expect(night[0].users).toBe(1);
    const sortFive = m.compiles.filter((c) => c.t1 !== null && c.together >= 5 && c.file.includes('sort.c'));
    expect(sortFive.length).toBeGreaterThan(0);
    const alone = Math.min(...m.compiles.filter((c) => c.t1 !== null && c.together === 1).map(secs));
    expect(secs(night[0])).toBeLessThan(1.5 * alone);
    for (const c of sortFive) expect(secs(c)).toBeGreaterThan(2 * secs(night[0]));
    // the people went home on the day's schedule: one left at night, and the load fell with them
    const at = (h: number) => m.loadSamples.filter((s) => Math.abs(s.hour - h) < 0.01)[0];
    expect(at(11).users).toBe(5);
    expect(at(21).users).toBe(1);
    expect(at(22).load[0]).toBeLessThan(0.5);
    expect(log('raj')).toMatch(/\$ uptime\n *9:30pm {2}up 12:30, {2}1 user, {2}load average: 0\.\d\d, 0\.\d\d, 0\.\d\d\n/);
  });

  it('each person checks their file out and in with SCCS: a new delta by its owner', () => {
    for (const f of PROJECT) {
      const s = parseSFile(m.unix.fs.readFile(`/usr/proj/SCCS/s.${f.file}`) ?? '');
      const d = s.deltas.find((x) => x.sid === '1.2');
      if (f.owner === 'you') continue;
      expect(d, f.file).toBeDefined();
      expect(d!.user).toBe(f.owner);
    }
    // 4.3BSD's SCCS through Allman's sccs front end: get -e (System III's) also says which delta the edit will make
    expect(log('ann')).toMatch(/\$ sccs edit table\.c\n1\.1\nnew delta 1\.2\n\d+ lines\n/);
    expect(log('ann')).toMatch(/\$ sccs delget table\.c\ncomments\? /);
    expect(log('ann')).toMatch(/comments\? twelve rows for the handout\n(No id keywords \(cm7\)\n)?1\.2\n1 inserted\n1 deleted\n\d+ unchanged\n/);
  });

  it('mail between the users: ann asks sam to lunch; sam reads it', () => {
    expect(log('ann')).toContain('$ Mail sam\nSubject: lunch\nNoon at the union?\n.\n');
    expect(log('sam')).toMatch(/From ann Tue Oct 14 10:\d\d:\d\d 1986\n(.*\n)*Subject: lunch\n\nNoon at the union\?\n/);
  });
});

describe('Z · the race bug, found from the Paper lens alone', () => {
  /** A quiet afternoon: ann alone prints the project's code. */
  function print(spl: boolean) {
    const b = mountHeadless(station, { message: 'x', params: { script: false, spl } });
    b.model.type('ann', 'ann');
    b.model.type('ann', 'cd proj');
    b.model.type('ann', 'lpr *.c');
    b.sim.runUntilTrue(() => b.model.printer.count > 80 && !b.model.driver.open && !b.model.printer.busy, { within: minutes(10) });
    b.sim.runFor(sec(10));
    return b;
  }

  /** Read only the sheet: rows of cells, as the Paper lens shows them. */
  const cells = (rows: PaperRow[]) => rows.map((r) => r.cells);

  it('its rows show the interleaving (an interrupt between cnt = lp_count and lp_count = cnt) and the lost update', () => {
    const b = print(false);
    const rows = cells(b.paper.rows);
    expect(b.paper.columns.map((c) => c.key)).toEqual(['when', 'who', 'line', 'ipl', 'cnt', 'count', 'ring', 'printer', 'note']);
    let found: { read: number; store: number; between: number[] } | null = null;
    for (let i = 0; i < rows.length && !found; i++) {
      if (rows[i].line !== 'cnt = lp_count;') continue;
      const j = rows.findIndex((r, k) => k > i && r.line === 'lp_count = cnt;' && r.who === rows[i].who);
      const between = rows.slice(i + 1, j).map((r, k) => ({ r, k: i + 1 + k })).filter(({ r }) => r.who.startsWith('interrupt') && /lp_count--/.test(r.line));
      if (between.length && rows[j].count !== rows[j].ring) found = { read: i, store: j, between: between.map((x) => x.k) };
    }
    expect(found, 'an interrupt between the read and the write, and a count that disagrees after').not.toBeNull();
    const { read, store, between } = found!;
    const n = (s: string) => Number(s);
    // the read: the register takes the count; process at priority 0
    expect(rows[read].ipl).toBe('0');
    expect(rows[read].cnt).toBe(rows[read].count);
    // the interrupt, at priority 20, changes lp_count in memory, not the register
    let taken = 0;
    for (const k of between) {
      expect(rows[k].ipl).toBe('20');
      const prev = rows[k - 1];
      taken += n(prev.count) - n(rows[k].count);
    }
    expect(taken).toBeGreaterThan(0);
    // the write puts back the register: lp_count is now `taken` more than the ring really holds
    expect(n(rows[store].count) - n(rows[store].ring)).toBe(taken + (n(rows[read].count) - n(rows[read].ring)));
    // and every row after keeps the disagreement until the stale characters print
    const after = rows.slice(store + 1).filter((r) => r.line.startsWith('lp_count--'));
    expect(after.some((r) => n(r.count) !== n(r.ring))).toBe(true);
    expect(b.model.driver.stats.ghosts).toBeGreaterThan(0);
  });

  it('with spl4 round the count the interrupt is held until splx: no row ever disagrees after the write', () => {
    const b = print(true);
    const rows = cells(b.paper.rows);
    const stores = rows.filter((r) => r.line === 'lp_count = cnt;');
    expect(stores.length).toBeGreaterThan(2);
    for (const r of stores) expect(r.count).toBe(r.ring);
    const held = rows.findIndex((r) => r.line === '(interrupt asked for)');
    expect(held).toBeGreaterThan(0);
    expect(rows.slice(held).findIndex((r) => r.line === 'splx(s);')).toBeGreaterThan(0);
    expect(b.model.driver.stats.lostUpdates).toBe(0);
    expect(b.model.driver.stats.ghosts).toBe(0);
  });

  it('the lab’s day finds it too: ann’s listing in the afternoon', () => {
    const { b } = day({ until: 14 });
    expect(b.model.driver.stats.lostUpdates).toBeGreaterThan(0);
  });
});

describe('Z · the message: mail everywhere at once', () => {
  const { b } = day({ until: 9.5, day: 1, carry: true });
  const m = b.model;

  it('the team’s letter: a copy in each mailbox, one to the Sun by SMTP, one queued for UUCP; lpr prints it', () => {
    for (const p of ['you', 'ann', 'sam', 'liz', 'raj']) expect(m.unix.fs.readFile(`/usr/spool/mail/${p}`) ?? '', p).toContain('The tape goes out on Friday.');
    expect(m.sunMail.some((r) => r.body.includes('The tape goes out on Friday.'))).toBe(true);
    expect(m.printer.pages.flat().join('\n')).toContain('The tape goes out on Friday.');
  });

  it('labvax’s sendmail speaks SMTP to the Sun itself, over a TCP socket of its own (4.3BSD’s way)', () => {
    const log = b.wire.byteLogs.find((l) => l.def.id === 'smtp')!;
    const said = (dir: 'tx' | 'rx') => String.fromCharCode(...log.events.filter((e) => e.dir === dir).map((e) => e.byte));
    // what sendmail wrote to its socket, and read from it: the Sun's sendmail greeting it, then usersmtp.c's conversation
    expect(said('rx')).toMatch(/^sun: 220 sun Sendmail 5\.52 ready at Tue, 14 Oct 86 14:3\d:\d\d EDT\nsun: 250 sun Hello labvax, pleased to meet you\nsun: 250 Sender ok\nsun: 250 Recipient ok\nsun: 354 /);
    expect(said('tx')).toMatch(/^labvax: HELO labvax\nlabvax: MAIL From:<you@labvax>\nlabvax: RCPT To:<pat@sun>\nlabvax: DATA\nlabvax: Date: Tue, 14 Oct 86 14:3\d:\d\d EDT\nlabvax: From: you@labvax\n(.*\n)*labvax: The tape goes out on Friday\.\nlabvax: \.\nlabvax: QUIT\n/);
    // the night's letter for pat went the same way, after rmail had it from UUCP
    expect(said('tx')).toContain('labvax: MAIL From:<hostvax!friend@labvax>\nlabvax: RCPT To:<pat@sun>\n');
  });

  it('pat reads the mail in the Sun’s own mail tool, in its own windows: what came by TCP/IP in the afternoon and by UUCP in the night', () => {
    const sun = m.sun;
    expect(sun.sessionUser).toBe('pat');
    expect(sun.ws.desk.windows.map((w) => w.title)).toEqual(expect.arrayContaining(['shell: pat', 'editor: ed notes', 'mailtool: pat@sun']));
    // the Sun's own mail host put both letters in pat's mailbox, on the Sun's own disk
    const box = sun.unix.fs.readFile('/usr/spool/mail/pat') ?? '';
    expect(box).toMatch(/^From you@labvax Tue Oct 14 14:3\d:\d\d 1986\n/);
    expect(box).toMatch(/\nFrom hostvax!friend@labvax Tue Oct 14 23:\d\d:\d\d 1986\n/);
    // the mail tool lists them; the night's letter came up on the screen as it came, and in the morning pat pressed
    // Check, then Back for the team's letter (the Sun's mouse, its buttons)
    const mail = m.sunMailTool()!;
    expect(mail.view.headers.length).toBe(2);
    expect(mail.view.headers[0]).toMatch(/^you@labvax/);
    expect(mail.view.headers[1]).toMatch(/^hostvax!friend@l.*your tape/);
    const night = m.sunShown.find((s) => s.text.includes('The tape came today and everything compiled.'));
    expect(night, 'the night’s letter on the Sun’s screen').toBeDefined();
    expect(b.sim.timeOfDay(night!.t)).toBeGreaterThan(23);
    const morning = m.sunShown.filter((s) => s.t > hours(24 + 8.5 - START_HOUR));
    expect(morning.map((s) => s.index)).toEqual([0]);
    expect(morning[0].text).toContain('The tape goes out on Friday.');
    expect(mail.view.current).toBe(0);
    // and pat edited the notes in the editor's window in the afternoon, with the Sun's keyboard
    expect(sun.unix.fs.readFile('/usr/pat/notes')).toContain('- the tape goes out on Friday\n');
    expect(sun.screen.equals(sun.ws.desk.composed())).toBe(true);
  });

  it('UUCP runs out at night through the modem; the letter reaches hostvax; the Sun reads what came in by UUCP and TCP/IP', () => {
    const calls = m.uucp.calls.filter((c) => c.ok);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const h = b.sim.timeOfDay(c.startedAt)!;
      expect(h >= 23 || h < 8).toBe(true);
    }
    expect(m.friendMail.some((l) => l.body.includes('The tape goes out on Friday.'))).toBe(true);
    expect(b.message.received).toContain('The tape goes out on Friday.');
    const inbound = m.sunMail.find((r) => r.data.includes('From: hostvax!friend'));
    expect(inbound, 'the letter that came in on the night call, sent on to the Sun').toBeDefined();
  });
});

describe('Z · the mission: a day in the lab', () => {
  it('the team’s letter reaches the other university by morning; the wall has the run’s numbers', () => {
    const b = mountHeadless(station, { mission: 'by-morning' });
    const run = b.mission('by-morning');
    expect(b.message.text).toBe(MISSION_TEXT);
    b.sim.runFor(hours(3));
    b.model.adapter.carry!();
    b.sim.runUntil(TOMORROW_8AM);
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: b.model });
    expect(wall).toMatch(/A compile took \d+\.\d s alone and \d+\.\d s with five at once/);
    expect(wall).toMatch(/kept by hand: \d+ lines/);
    expect(wall).toContain(FAR_NAME);
  });
});

describe('Z · everything on this Bench is a carried part', () => {
  const here = resolve(__dirname);
  const sources = readdirSync(here)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => ({ f, text: readFileSync(resolve(here, f), 'utf8') }));

  it('every part the lab’s view tags is in the registry, carried from an earlier station', () => {
    for (const id of Object.keys(LAB_TAGS)) {
      const p = partSpec(id);
      expect(p, id).toBeDefined();
      expect(p!.bornAt, id).not.toBe('z');
    }
    for (const id of Object.keys(PART_VIEWS)) expect(partSpec(id), id).toBeDefined();
  });

  it('the carried parts the registry says end in the lab are all on the bench', () => {
    const endHere = PARTS.filter((p) => p.showsUpAt.includes('z')).map((p) => p.id);
    expect(endHere.length).toBeGreaterThan(4);
    for (const id of endHere) expect(id in LAB_TAGS || id in PART_VIEWS, id).toBe(true);
  });

  it('nothing on the bench is a local copy of a part', () => {
    for (const { f, text } of sources) {
      // no part specs, no cards of the lab's own: every tag goes through tagLab with a registry id
      expect(text, f).not.toMatch(/PartSpec/);
      if (f !== 'parts.ts') expect(text, f).not.toMatch(/\.tagPart\(/);
    }
    const view = sources.find((s) => s.f === 'view.ts')!.text;
    // each part that stands in the room is built by its own module
    for (const mod of ['line-printer', 'disk-drive', 'tape-drive', 'modem']) expect(view, mod).toMatch(new RegExp(`from '\\.\\./\\.\\./parts/${mod}/view'`));
    expect(view).toMatch(/from '\.\.\/\.\.\/systems\/terminal\/glass\/view'/);
    // the Sun is I5's own view, and it builds its keyboard and its mouse (the mouse part's optical variant) from the parts library
    expect(view).toMatch(/from '\.\.\/\.\.\/systems\/sun\/view'/);
    const sunView = readFileSync(resolve(here, '../../systems/sun/view.ts'), 'utf8');
    expect(sunView).toMatch(/from '\.\.\/\.\.\/parts\/mouse\/optical-view'/);
    expect(sunView).toMatch(/from '\.\.\/\.\.\/parts\/keyboard\/view'/);
  });

  it('pat’s Sun is I5’s workstation, with the mouse part’s optical mouse (not a copy, not another station’s mouse)', () => {
    const b = mountHeadless(station, { message: 'x', params: { script: false } });
    expect(b.model.sun).toBeInstanceOf(SunWorkstation);
    expect(b.model.sun.mouse.mouse.variant).toBe(MOUSE_SUN_OPTICAL);
    expect(b.model.sunNode).toBe(b.model.sun.node);
    b.dispose();
  });
});

describe('Z · pat’s Sun: windows, a mouse and mail', () => {
  it('pat logs in at its console with its keyboard; SunView opens pat’s windows; pat’s mail tool sends to the VAX (its mailhost) by SMTP', () => {
    const b = mountHeadless(station, { message: 'x', params: { script: false } });
    const sun = b.model.sun;
    b.sim.runUntilTrue(() => sun.consoleText().includes('login:'), { within: sec(30) });
    expect(sun.consoleText()).toContain('login:');
    const typed = sun.login('pat');
    b.sim.runUntilTrue(() => b.sim.now > typed && !!b.model.sunMailTool() && sun.ws.desk.windows.length >= 3 && !sun.queue.busy, { within: sec(60) });
    expect(sun.sessionUser).toBe('pat');
    expect(sun.ws.desk.windows.map((w) => w.title)).toEqual(expect.arrayContaining(['shell: pat', 'editor: ed notes', 'mailtool: pat@sun']));
    // the screen's bits are the windows' (every change a rasterop)
    expect(sun.screen.equals(sun.ws.desk.composed())).toBe(true);
    // Write, a letter to ann typed on the Sun's keyboard into the mail tool (the keyboard follows the pointer), Send
    const mail = b.model.sunMailTool()!;
    mail.click('write');
    b.sim.runUntilTrue(() => mail.view.mode === 'write', { within: sec(5) });
    const t = mail.textAt();
    sun.pointTo(t.x + 100, t.y + 40);
    b.sim.runFor(ms(300));
    const done = sun.type('ann\rLunch at noon?\r');
    b.sim.runUntilTrue(() => b.sim.now > done, { within: sec(30) });
    mail.click('send');
    b.sim.runUntilTrue(() => /^(Sent|Not sent)/.test(mail.view.status), { within: sec(20) });
    expect(mail.view.status).toMatch(/^Sent to ann/);
    expect(b.model.unix.fs.readFile('/usr/spool/mail/ann')).toMatch(/^From pat@sun Tue Oct 14 09:\d\d:\d\d 1986\n(.*\n)*Lunch at noon\?\n/);
    b.dispose();
  });
});

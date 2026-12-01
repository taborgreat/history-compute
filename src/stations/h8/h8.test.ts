/**
 * H8's Done-when list, headless:
 *  - a lookup walks root → top level → organization and returns the right address
 *  - a second lookup comes from the cache
 *  - moving a host changes only its own server, and new lookups follow it (after the TTL,
 *    or at once if the cache has nothing)
 * plus: the stub asks once with RD and the lab's named does the walk; the Wire lens shows each
 * question and answer down the tree, the Paper lens the lookup as rows; the mail goes by name
 * over SMTP; a stale cached address keeps the letter in sendmail's queue until its TTL runs out;
 * the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, sec } from '../../core/time';
import { TYPE } from '../../systems/net/dns';
import { ipText } from '../../systems/net/tcpip';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT, walkedTheTree } from './missions';
import type { H8Model, Letter, Lookup } from './model';
import { ORG } from './world';

function mount(message = 'Meet me at noon.', seed = 1) {
  const b = mountHeadless(station, { message, seed });
  return { b, m: b.model as H8Model };
}

const lookupDone = (l: Lookup) => () => l.t1 !== null;
const delivered = (l: Letter) => () => l.deliveredAt !== null;

describe('H8 · a lookup walks root → top level → organization and returns the right address', () => {
  it('the stub asks the lab’s named once, with RD; named asks the root, then EXAMPLE., then HOST.EXAMPLE', () => {
    const { b, m } = mount();
    const l = m.lookUp('HOST.EXAMPLE');
    expect(b.sim.runUntilTrue(lookupDone(l), { maxTime: sec(30) })).toBe(true);
    expect(ipText(l.addr!)).toBe('203.0.113.10');
    expect(l.fromCache).toBe(false);
    expect(walkedTheTree(l)).toBe(true);
    const steps = l.walk!.steps;
    expect(steps.map((s) => [s.server, ipText(s.addr), s.zone, s.outcome])).toEqual([
      ['SRI-NIC.ARPA', '10.0.0.51', '', 'referral'],
      ['NS.NIC.EXAMPLE', '198.51.100.53', 'EXAMPLE', 'referral'],
      ['NS.HOST.EXAMPLE', '203.0.113.53', 'HOST.EXAMPLE', 'answer'],
    ]);
    // each referral names the next zone's server and carries its address (glue)
    expect(steps[0].records.map((r) => `${r.name} ${r.type === TYPE.NS ? 'NS' : 'A'}`)).toEqual(['EXAMPLE NS', 'NS.NIC.EXAMPLE A']);
    expect(steps[1].records.map((r) => `${r.name} ${r.type === TYPE.NS ? 'NS' : 'A'}`)).toEqual(['HOST.EXAMPLE NS', 'NS.HOST.EXAMPLE A']);
    expect(steps[2].reply!.aa).toBe(true);
    expect(m.stub.counts.sent).toBe(1);
    // the Wire lens: each question and answer, step by step down the tree
    const dns = b.wire.sequences.find((s) => s.def.id === 'dns')!;
    expect(dns.msgs.map((x) => `${x.from.split(' ')[0]} ${x.from.includes('root') ? 'root' : ''}> ${x.label}`)).toEqual([
      'Your > HOST.EXAMPLE A? RD',
      'The > HOST.EXAMPLE A?',
      'The root> go to EXAMPLE.: NS.NIC.EXAMPLE (198.51.100.53)',
      'The > HOST.EXAMPLE A?',
      'EXAMPLE.: > go to HOST.EXAMPLE.: NS.HOST.EXAMPLE (203.0.113.53)',
      'The > HOST.EXAMPLE A?',
      'HOST.EXAMPLE: > HOST.EXAMPLE A 203.0.113.10 AA',
      'The > HOST.EXAMPLE A 203.0.113.10 RA',
    ]);
    // the Paper lens: asked whom, asked what, got what, cached for how long
    const rows = b.paper.rows.map((r) => r.cells);
    expect(rows.map((r) => r.whom.split(' ')[0])).toEqual(['VAX.LAB.EXAMPLE', 'SRI-NIC.ARPA', 'NS.NIC.EXAMPLE', 'NS.HOST.EXAMPLE', 'your']);
    expect(rows[1].got).toBe('go to EXAMPLE.: NS.NIC.EXAMPLE. = 198.51.100.53');
    expect(rows[1].ttl).toBe('1 d');
    expect(rows[3].got).toBe('HOST.EXAMPLE A 203.0.113.10 (AA)');
    expect(rows[3].ttl).toBe('1 h');
  });
});

describe('H8 · a second lookup comes from the cache', () => {
  it('named answers at once from its cache, its TTL counted down, and asks nobody', () => {
    const { b, m } = mount();
    const first = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(first), { maxTime: sec(30) });
    const asked = m.named.resolver!.counts.questions;
    b.sim.runFor(minutes(20));
    const second = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(second), { maxTime: b.sim.now + sec(30) });
    expect(second.fromCache).toBe(true);
    expect(ipText(second.addr!)).toBe('203.0.113.10');
    expect(m.named.resolver!.counts.questions).toBe(asked);
    expect(second.ttl).toBeGreaterThan(2390);
    expect(second.ttl).toBeLessThanOrEqual(2400);
    // only the stub's question and named's reply crossed the lab's Ethernet
    expect(second.t1! - second.t0).toBeLessThan(sec(0.01));
    const cacheRow = b.paper.rows.map((r) => r.cells).find((r) => r.whom === 'its own cache')!;
    expect(cacheRow.ttl).toMatch(/^(39|40) min( \d\d s)? left$/);
    expect(m.cacheSays()!.addr).toBe('203.0.113.10');
  });
});

describe('H8 · moving a host changes only its own server, and new lookups follow it', () => {
  it('only NS.HOST.EXAMPLE’s zone changes; the cache keeps the old address for the rest of its hour, then follows', () => {
    const { b, m } = mount();
    const first = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(first), { maxTime: sec(30) });
    const before = { root: m.zoneText('root'), example: m.zoneText('example'), serial: m.zone('host').serial };
    b.sim.runFor(minutes(10));
    expect(m.moveHost()).toBe(true);
    expect(m.zoneText('root')).toBe(before.root);
    expect(m.zoneText('example')).toBe(before.example);
    expect(m.zone('host').serial).toBeGreaterThan(before.serial);
    expect(m.zone('host').find('HOST.EXAMPLE', TYPE.A).map((r) => ipText(r.data.kind === 'A' ? r.data.address : 0))).toEqual([ORG.host.new]);
    // HOSTS.TXT didn't hear about it
    expect(m.hostsSays()).toBe(ORG.host.old);
    // honestly: the lab's cache still has the old address, with 50 minutes left
    const stale = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(stale), { maxTime: b.sim.now + sec(30) });
    expect(stale.fromCache).toBe(true);
    expect(ipText(stale.addr!)).toBe(ORG.host.old);
    expect(stale.ttl).toBeLessThanOrEqual(3000);
    // once the hour is up, named asks again, below the root: its EXAMPLE. NS records last a day
    b.sim.runFor(minutes(51));
    const after = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(after), { maxTime: b.sim.now + sec(30) });
    expect(after.fromCache).toBe(false);
    expect(ipText(after.addr!)).toBe(ORG.host.new);
    expect(after.walk!.steps.map((s) => s.server)).toEqual(['NS.NIC.EXAMPLE', 'NS.HOST.EXAMPLE']);
  });

  it('with nothing in the cache (named restarted), the next lookup follows at once, from the root', () => {
    const { b, m } = mount();
    const first = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(first), { maxTime: sec(30) });
    m.moveHost();
    m.restartNamed();
    expect(m.cacheRows()).toEqual([]);
    const l = m.lookUp('HOST.EXAMPLE');
    b.sim.runUntilTrue(lookupDone(l), { maxTime: b.sim.now + sec(30) });
    expect(ipText(l.addr!)).toBe(ORG.host.new);
    expect(walkedTheTree(l)).toBe(true);
  });
});

describe('H8 · the message, addressed to a name', () => {
  it('goes by SMTP to the address the lookup returned, and arrives', () => {
    const { b, m } = mount('Meet me at noon.');
    const letter = m.sendMessage()!;
    expect(b.sim.runUntilTrue(delivered(letter), { maxTime: minutes(2) })).toBe(true);
    b.sim.runFor(sec(30));
    expect(b.message.received).toBe('Meet me at noon.');
    expect(ipText(letter.deliveredTo!)).toBe(ORG.host.old);
    expect(m.mailbox[0].rcpt).toBe('friend@HOST.EXAMPLE');
    const smtp = b.wire.byteLogs.find((x) => x.def.id === 'smtp')!;
    const text = String.fromCharCode(...smtp.events.map((e) => e.byte));
    expect(text).toContain('220 HOST.EXAMPLE Sendmail 5.52 ready at Tue, 1 Sep 87 14:00:0');
    expect(text).toContain('HELO WS.LAB.EXAMPLE\r\n');
    expect(text).toContain('250 HOST.EXAMPLE Hello WS.LAB.EXAMPLE, pleased to meet you\r\n');
    expect(text).toContain('RCPT TO:<friend@HOST.EXAMPLE>\r\n');
    expect(text).toContain('354 Enter mail, end with "." on a line by itself\r\n');
    expect(text).toContain('Meet me at noon.\r\n.\r\n250 Ok\r\n');
    const trail = b.message.trail.filter((t) => t.station === 'h8');
    expect(trail.map((t) => t.step)).toEqual(expect.arrayContaining(['encode', 'route', 'send', 'carry', 'hold', 'deliver', 'decode', 'understand']));
    expect(trail.find((t) => t.step === 'route')!.form).toContain('asked SRI-NIC.ARPA → NS.NIC.EXAMPLE → NS.HOST.EXAMPLE');
  });

  it('after the move, a letter sent while the cache is stale waits in the queue and follows the name once the TTL runs out', () => {
    const { b, m } = mount('First.');
    const one = m.sendMessage()!;
    b.sim.runUntilTrue(delivered(one), { maxTime: minutes(2) });
    m.moveHost();
    const two = m.sendMessage()!; // the message has all gone: a follow-up to the same name
    expect(b.message.text).toContain('Writing again');
    expect(two.afterMove).toBe(true);
    expect(b.sim.runUntilTrue(delivered(two), { maxTime: hours(3) })).toBe(true);
    expect(ipText(two.deliveredTo!)).toBe(ORG.host.new);
    // the first try went to the old address and timed out; sendmail tried again on its half-hour queue runs
    expect(ipText(two.attempts[0].addr!)).toBe(ORG.host.old);
    expect(two.attempts[0].outcome).toBe('deferred');
    expect(two.attempts[0].why).toBe('Connection timed out');
    const last = two.attempts[two.attempts.length - 1];
    expect(ipText(last.addr!)).toBe(ORG.host.new);
    expect(last.t0 % minutes(30)).toBe(0);
    expect(last.lookup!.fromCache).toBe(false);
    expect(two.deliveredAt! - two.queuedAt).toBeLessThan(hours(1.5));
  });
});

describe('H8 · the shared message', () => {
  it('the adapter encodes ASCII and decodes it back; the steps are honest', () => {
    const { m } = mount();
    expect(m.adapter.decode(m.adapter.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    expect(m.adapter.does.route).toBe('machine');
    expect(m.adapter.does.understand).toBe('person');
    expect(m.adapter.does.reply).toBe('none');
  });

  it('auto-carry mails the message, and picks up mid-message on a second visit', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runUntilTrue(() => thread.current!.received.length === 8, { maxTime: minutes(5) });
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('Arrived ');
    one.dispose();
    const two = mountHeadless(station, { thread });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    two.sim.runUntilTrue(() => thread.current!.received.length === 32, { maxTime: minutes(5) });
    expect(thread.current!.received).toBe('Arrived safely. Write back soon.');
  });

  it('the mission: by name, the move, and the next letter still arrives; the wall asks for something put up once', () => {
    const b = mountHeadless(station, { mission: 'by-name' });
    const run = b.mission('by-name');
    const m = b.model as H8Model;
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.letters.length > 0 && m.letters[0].deliveredAt !== null, { maxTime: minutes(5) });
    expect(b.message.received).toBe(MISSION_TEXT);
    run.check();
    expect(run.state.goals).toEqual([true, false, false]);
    b.sim.runFor(minutes(5));
    m.moveHost();
    run.check();
    expect(run.state.goals[1]).toBe(true);
    const next = m.sendMessage()!;
    b.sim.runUntilTrue(() => next.deliveredAt !== null, { maxTime: b.sim.now + hours(3) });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/took 3 questions down the tree \(SRI-NIC\.ARPA → NS\.NIC\.EXAMPLE → NS\.HOST\.EXAMPLE\)/);
    expect(wall).toMatch(/203\.0\.113\.140/);
    expect(wall).toMatch(/HOSTS\.TXT still says 203\.0\.113\.10/);
    expect(wall).toMatch(/for anyone to read\?$/);
  });
});

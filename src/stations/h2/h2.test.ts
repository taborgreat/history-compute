/**
 * H2's Done-when list, headless:
 *  - typed characters travel host → IMP → IMP → host and echo back
 *  - the Then panel tells the "LO" story (and the crash replays: L and O come back, G crashes SRI)
 * plus: every packet is acknowledged; the IMPs route round a cut line; mail
 * with @ lands in the mailbox at SRI; the adapter round-trips through ASCII;
 * auto-carry picks up mid-message; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import type { HopRecord } from '../../systems/net';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT } from './missions';
import type { H2Model } from './model';
import { THEN } from './then';

function mount(params: Record<string, unknown> = {}, message = 'Hello from UCLA') {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as H2Model };
}

/** What the Model 33 at UCLA has printed, its lines joined by single spaces. */
function paper(m: H2Model): string {
  return m.tty.paperText().replace(/\s+/g, ' ').trim();
}

/** The hops of the message carrying `label` (not its RFNM), in order, as 'FROM>TO'. */
function pathOf(hops: HopRecord[], purpose: string, label: string): string[] {
  return hops
    .filter((r) => {
      if (r.packet.kind !== 'host-msg' && r.packet.kind !== 'packet') return false;
      const p = r.packet.payload as { kind?: string; purpose?: string; label?: string; msg?: { kind: string; purpose: string; label: string } };
      const msg = p.msg ?? p;
      return msg.kind === 'message' && msg.purpose === purpose && msg.label === label;
    })
    .map((r) => `${r.from}>${r.to}`);
}

describe('H2 · typed characters travel host → IMP → IMP → host and echo back', () => {
  it('L, O, G typed at UCLA cross to SRI, come back, and print; SRI types the rest of LOGIN', () => {
    const b = mount({ era: 'after-fix' });
    const hops: HopRecord[] = [];
    b.m.net.hopArrived.on((r) => hops.push(r));
    b.m.typist.type('LOG');
    b.sim.runFor(sec(4));
    expect(paper(b.m)).toBe('LOGIN');
    // the L went Sigma 7 → IMP 1 → IMP 2 → SDS 940, and its echo came back the other way
    expect(pathOf(hops, 'char', 'L')).toEqual(['SIGMA7>IMP1', 'IMP1>IMP2', 'IMP2>SDS940']);
    expect(pathOf(hops, 'echo', 'L')).toEqual(['SDS940>IMP2', 'IMP2>IMP1', 'IMP1>SIGMA7']);
    expect(b.m.exec.state).toBe('name');
    const s = b.m.stats();
    expect(s.echoed).toBe(3);
    // most of the round trip is the Model 33's 110-baud line: 100 ms each way
    expect(s.meanRoundTrip!).toBeGreaterThan(ms(200));
    expect(s.meanRoundTrip!).toBeLessThan(ms(300));
  });

  it('every packet on a line is acknowledged by the next IMP, and a RFNM comes back for every message', () => {
    const b = mount({ era: 'after-fix' });
    let packets = 0;
    let acks = 0;
    let rfnms = 0;
    b.m.net.hopArrived.on((r) => {
      if (!r.from.startsWith('IMP') || !r.to.startsWith('IMP')) return;
      if (r.packet.kind === 'packet') packets++;
      if (r.packet.kind === 'ack') acks++;
    });
    for (const host of b.m.hosts.values()) host.answered.on(({ msg }) => msg.kind === 'rfnm' && rfnms++);
    b.m.typist.type('LOG');
    b.sim.runFor(sec(4));
    expect(packets).toBe(7); // L, O and G to SRI; their three echoes and "IN " back
    expect(acks).toBeGreaterThanOrEqual(packets + 7); // the packets, and the seven RFNMs, all acknowledged hop by hop
    expect(rfnms).toBe(7);
  });

  it('the log-in goes through: a name, PASSWORD- with no echo, OK', () => {
    const b = mount({ era: 'after-fix' });
    b.m.logIn();
    b.sim.runFor(sec(14));
    expect(b.m.loggedIn).toBe(true);
    const printed = paper(b.m);
    expect(printed).toMatch(/^LOGIN KLINE\. PASSWORD- OK 29 OCT 69 22:3\d$/);
    expect(printed).not.toMatch(/CSK/); // the password was not echoed
  });
});

describe('H2 · the "LO" story', () => {
  it('the first try: L and O come back, G crashes SRI, and IMP 2 answers "host dead"', () => {
    const b = mount();
    expect(b.m.era).toBe('first-try');
    const talk: string[] = [];
    b.m.talk.on((t) => talk.push(`${t.who}: ${t.text}`));
    const dead: string[] = [];
    b.m.hosts.get('UCLA')!.answered.on(({ msg }) => msg.kind === 'dead' && dead.push(msg.label));
    b.m.replay();
    b.sim.runFor(sec(10));
    expect(paper(b.m)).toBe('LO');
    expect(b.m.crashed).toBe(true);
    // the G itself reached the 940 (its RFNM came back) before the crash; anything typed now gets "host dead"
    expect(dead).toEqual([]);
    expect(talk).toEqual(['kline: Did you get the L?', 'duvall: Got the L.', 'kline: Did you get the O?', 'duvall: Got the O.', 'kline: Did you get the G?', 'duvall: Got the G.', 'duvall: It crashed.']);
    b.m.typist.type('I');
    b.sim.runFor(sec(2));
    expect(dead).toEqual(['I']);
    expect(paper(b.m)).toBe('LO');
    expect(b.sim.timeOfDay()!).toBeGreaterThan(21);
  });

  it('the Then panel tells it, with the log entry and the hour the accounts give', () => {
    const text = THEN.notes!.join(' ');
    expect(text).toMatch(/29 October 1969/);
    expect(text).toMatch(/"LO"/);
    expect(text).toMatch(/22:30 Talked to SRI Host to Host/);
    expect(text).toMatch(/Charley Kline/);
    expect(text).toMatch(/Bill Duvall/);
    expect(THEN.sources.length).toBeGreaterThan(5);
  });
});

describe('H2 · the network', () => {
  it('cut the UCLA–SRI line: the IMPs find it silent, declare it dead, and route through UCSB', () => {
    const b = mount({ era: 'after-fix' });
    const hops: HopRecord[] = [];
    b.m.net.hopArrived.on((r) => hops.push(r));
    const direct = b.m.lines.findIndex((l) => l.a === 'UCLA' && l.b === 'SRI');
    b.m.cut(direct);
    b.sim.runFor(sec(4)); // more than 2.5 s without routing messages: dead
    b.m.typist.type('L');
    b.sim.runFor(sec(2));
    expect(paper(b.m)).toBe('L');
    expect(pathOf(hops, 'char', 'L')).toEqual(['SIGMA7>IMP1', 'IMP1>IMP3', 'IMP3>IMP2', 'IMP2>SDS940']);
  });

  it('a packet lost on a line that has just been cut is sent again, and gets there', () => {
    const b = mount({ era: 'after-fix' });
    b.m.typist.type('L');
    const direct = b.m.lines.findIndex((l) => l.a === 'UCLA' && l.b === 'SRI');
    // cut it while the L is on its way across
    b.sim.runUntilTrue(() => b.m.lines[direct].link.flights.some((f) => f.record.packet.kind === 'packet'), { maxTime: sec(2) });
    b.m.cut(direct);
    b.sim.runFor(sec(8));
    expect(b.m.stats().retransmits).toBeGreaterThan(0);
    expect(paper(b.m)).toBe('L');
  });
});

describe('H2 · mail between machines (1971) and the shared message', () => {
  it('the message is typed into the mail program and lands in the mailbox at SRI', () => {
    const b = mount({}, 'Meet me at noon.');
    b.m.adapter.carry!();
    b.sim.runFor(sec(12));
    expect(b.m.mode).toBe('mail');
    expect(b.m.mailbox.get('FRIEND')).toEqual(['MEET ME AT NOON.']);
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(paper(b.m)).toBe('MAIL TO FRIEND@SRI MEET ME AT NOON. SENT TO FRIEND@SRI');
    expect(b.message.trail.some((t) => t.station === 'h2' && t.step === 'deliver')).toBe(true);
  });

  it('the adapter encodes in ASCII as the Model 33 types it (capitals) and decodes back', () => {
    const b = mount();
    const a = b.m.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(a.does.route).toBe('machine');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runFor(sec(8));
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('ARRIVED ');
    const two = mountHeadless(station, { thread });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    two.sim.runFor(sec(15));
    expect(thread.current!.received.replace(/\s+/g, ' ')).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
  });

  it('the mission: log in to SRI at 22:30, then mail your message with an @', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('login-and-mail');
    const m = b.model as H2Model;
    expect(m.era).toBe('after-fix');
    m.logIn();
    b.sim.runFor(sec(14));
    run.check();
    expect(run.state.goals.slice(0, 2)).toEqual([true, true]);
    m.adapter.carry!();
    b.sim.runFor(sec(40));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(b.message.received).toBe(MISSION_TEXT.toUpperCase());
    const wall = run.wallText('');
    expect(wall).toMatch(/crossed from UCLA to SRI/);
    expect(wall).toMatch(/One network, one protocol/);
  });
});

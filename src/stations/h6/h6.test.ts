/**
 * H6's Done-when list, headless:
 *  - a bang-path letter hops through two machines over two nights and arrives
 * plus: each hop is a real UUCP call over Bell 103 modems (login, Shere, g);
 * the calls happen at night by L.sys; reordering the calls gets it there by
 * morning (the mission); a wrong path bounces; a Usenet post spreads to every
 * machine; mail with @ in 1971; the adapter; auto-carry mid-message.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT, TOMORROW_8AM } from './missions';
import type { H6Model } from './model';

function mount(message = 'Hello from alder, by way of birch and cedar.', params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { message, params });
  return { b, m: b.model as H6Model };
}

describe('H6 · a bang-path letter hops through two machines over two nights and arrives', () => {
  it('Monday 9 pm to Wednesday 2 am: alder → birch (night 1), birch → cedar (night 2), cedar → dogwood', () => {
    const { b, m } = mount();
    m.adapter.carry!();
    b.sim.runFor(hours(32));
    const box = m.friendMail;
    expect(box.length).toBe(1);
    const l = box[0];
    expect(l.body).toBe('Hello from alder, by way of birch and cedar.');
    expect(l.route).toEqual(['alder', 'birch', 'cedar', 'dogwood']);
    expect(l.from).toBe('cedar!birch!alder!you');
    // it left on Monday evening and arrived on Wednesday in the small hours: two nights
    const day = (t: number) => b.sim.dayNumber(t);
    expect(day(l.sentAt)).toBe(0);
    expect(day(l.arrivedAt)).toBe(2);
    expect(b.sim.dateLabel(l.arrivedAt)).toBe('21 November 1979');
    const hour = ((21 + l.arrivedAt / 3.6e9) % 24 + 24) % 24;
    expect(hour).toBeGreaterThanOrEqual(2);
    expect(hour).toBeLessThan(3);
    // every hop was a real call: dialled, answered, logged in, g protocol, files copied
    const hops = m.calls.filter((c) => c.ok && c.out > 0).map((c) => `${c.from}>${c.to}`);
    expect(hops).toEqual(['alder>birch', 'birch>cedar', 'cedar>dogwood']);
    expect(b.message.received).toBe('Hello from alder, by way of birch and cedar.');
  });

  it('the letter waits a whole day in birch’s spool, because birch called cedar before alder called birch', () => {
    const { b, m } = mount();
    m.adapter.carry!();
    b.sim.runFor(hours(4)); // to 01:00 Tuesday
    expect(m.machine('birch').sys.spool.map((j) => j.summary)).toEqual(['letter for dogwood!friend']);
    const birchFirst = m.calls.find((c) => c.from === 'birch')!;
    const alderFirst = m.calls.find((c) => c.from === 'alder')!;
    expect(birchFirst.startedAt).toBeLessThan(alderFirst.startedAt);
    expect(birchFirst.out).toBe(0);
    // the rows of the Paper lens follow the spools
    const forwarded = b.paper.rows.find((r) => r.cells.what === 'forwarded')!;
    expect(forwarded.cells.where).toBe('birch');
    expect(forwarded.cells.birch).toBe('1');
  });

  it('every call is at night, by the hours in L.sys, and billed at the night or evening rate', () => {
    const { b, m } = mount();
    b.sim.runFor(hours(30)); // Monday 9 pm to Wednesday 3 am: two nights of three calls
    expect(m.calls.length).toBe(6);
    for (const c of m.calls) expect(c.rate).not.toBe('day rate');
    // a call with nothing to pass still logs in and says H, HY
    const said: string[] = [];
    const { m: m2, b: b2 } = mount();
    b2.sim.runUntilTrue(() => m2.calls.length > 0, { maxTime: hours(2) });
    m2.calls[0].call.said.on((x) => said.push(`${x.who}: ${x.text}`));
    b2.sim.runFor(minutes(3));
    expect(said).toEqual(expect.arrayContaining(['cedar: login:', 'birch: uucp↵', 'cedar: ^PShere', 'birch: ^PUg', 'birch: H', 'cedar: HY']));
  });
});

describe('H6 · paths, news and @', () => {
  it('a wrong name in the path bounces', () => {
    const { m } = mount();
    expect(m.writeLetter('birch!elm!dogwood!friend', 'Lost?')).toBe('queued');
    expect(m.writeLetter('oak!dogwood!friend', 'Lost.')).toBe('bounced');
    expect(m.machine('alder').sys.bounced[0].why).toMatch(/no line to "oak"/);
  });

  it('a Usenet post spreads machine to machine on the same calls, each keeping its history', () => {
    const { b, m } = mount();
    m.post('Hello, net', 'First post from alder.');
    b.sim.runFor(hours(56));
    expect(m.stats().newsAt).toEqual({ alder: 1, birch: 1, cedar: 1, dogwood: 1 });
    expect(m.machine('dogwood').sys.news[0].path).toBe('dogwood!cedar!birch!alder!you');
  });

  it('1971: mail with @, from YOU@BBN-TENEXA to FRIEND@BBN-TENEXB, through the IMP', () => {
    const { b, m } = mount();
    m.arpanet.send('QWERTYUIOP');
    b.sim.runFor(minutes(1));
    expect(m.arpanet.mailbox.map((x) => [x.from, x.text])).toEqual([['YOU@BBN-TENEXA', 'QWERTYUIOP']]);
  });
});

describe('H6 · the shared message', () => {
  it('the adapter encodes in ASCII and decodes back', () => {
    const { m } = mount();
    expect(m.adapter.decode(m.adapter.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    expect(m.adapter.does.route).toBe('person');
    expect(m.adapter.does.hold).toBe('machine');
  });

  it('auto-carry picks up mid-message: the first part and the rest go as two letters', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runFor(hours(1));
    expect(thread.current!.sent).toBe(8);
    const two = mountHeadless(station, { thread });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    two.sim.runFor(hours(1));
    expect(thread.current!.sent).toBe(32);
  });

  it('the mission: with the default hours the letter misses the morning; with birch calling cedar after midnight it arrives in time', () => {
    // as it stands: the wall (it waits a day at birch)
    const late = mountHeadless(station, { mission: 'by-morning' });
    const runLate = late.mission('by-morning');
    const ml = late.model as H6Model;
    ml.adapter.carry!();
    late.sim.runFor(TOMORROW_8AM + minutes(5));
    runLate.check();
    expect(runLate.state.goals[2]).toBe(false);
    expect(runLate.state.wallHit).toBe(true);
    // birch calls cedar at 00:30, after alder has called birch at 23:30
    const b = mountHeadless(station, { mission: 'by-morning' });
    const run = b.mission('by-morning');
    const m = b.model as H6Model;
    m.setCallHour('birch', 'cedar', 0.5);
    m.adapter.carry!();
    b.sim.runFor(TOMORROW_8AM);
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(m.friendMail[0].body).toBe(MISSION_TEXT);
    const wall = run.wallText('');
    expect(wall).toMatch(/alder → birch → cedar → dogwood/);
    expect(wall).toMatch(/It needs @ and names/);
  });
});

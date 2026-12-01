/**
 * H3's Done-when list, headless:
 *  - two stations sending at once collide, back off and both get through
 *  - throughput falls as load rises, on a live graph (the graph draws model.points())
 * plus: signals cross the cable at 0.77 c; carrier sense; every station hears
 * every frame and keeps only its own; the adapter round-trips through ASCII;
 * auto-carry picks up mid-message; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import { ms } from '../../core/time';
import { frameBits, frameTime } from '../../systems/net';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT } from './missions';
import { FRIEND, STATIONS, YOU, type H3Model } from './model';

function mount(version: 'v1' | 'v2', message = 'Hello from the Ether', params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { version, message, params });
  return { ...b, m: b.model as H3Model };
}

for (const version of ['v1', 'v2'] as const) {
  describe(`H3 ${version} · two stations sending at once collide, back off and both get through`, () => {
    it('both hear the collision, jam, wait a random number of slots, and both frames arrive whole', () => {
      const b = mount(version);
      const [i, j] = [2, 6];
      const si = b.m.stations[i];
      const sj = b.m.stations[j];
      const backoffs: { who: number; slots: number; range: number }[] = [];
      for (const k of [i, j]) b.m.stations[k].port.collided.on((c) => backoffs.push({ who: k, slots: c.slots, range: c.range }));
      const got: string[] = [];
      for (const s of b.m.stations) s.port.frameReceived.on(({ packet }) => got.push(`${packet.src}→${s.address}`));
      b.m.twoAtOnce(i, j);
      b.sim.runFor(ms(20));
      expect(si.port.stats.collisions).toBeGreaterThanOrEqual(1);
      expect(sj.port.stats.collisions).toBeGreaterThanOrEqual(1);
      for (const x of backoffs) {
        expect(x.slots).toBeGreaterThanOrEqual(0);
        expect(x.slots).toBeLessThan(x.range);
      }
      expect(backoffs.filter((x) => x.who === i)[0].range).toBe(2); // the first collision: wait 0 or 1 slot
      expect(si.port.stats.sent).toBe(1);
      expect(sj.port.stats.sent).toBe(1);
      expect(got).toEqual(expect.arrayContaining([`${si.address}→${b.m.stations[(i + 4) % STATIONS].address}`, `${sj.address}→${b.m.stations[(j + 4) % STATIONS].address}`]));
      // the Paper lens has a row for every collision and every success
      expect(b.paper.rows.filter((r) => r.cells.result === 'collided').length).toBe(si.port.stats.collisions + sj.port.stats.collisions);
      // the Wire lens shows the collided attempts crossed
      expect(b.wire.sequences[0].msgs.some((m) => m.lost)).toBe(true);
    });
  });
}

describe('H3 · throughput falls as load rises, on a live graph', () => {
  function sweep(version: 'v1' | 'v2', params: Record<string, unknown> = {}) {
    const b = mount(version, 'x', params);
    // add one busy station every 12 ms: the graph fills in live, one point per load
    for (let k = 1; k < STATIONS; k++) {
      b.m.setBusy(k, true);
      b.sim.runFor(ms(12));
    }
    b.sim.runFor(ms(4));
    return b.m.points();
  }

  it('1980, short frames: the cable carries what is offered, up to its limit, then less as more stations send', () => {
    const pts = sweep('v2');
    expect(pts.map((p) => p.q)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // below capacity everything offered gets through (20% a station, plus each frame's preamble)
    expect(pts[0].throughput).toBeGreaterThan(0.18);
    expect(pts[1].throughput).toBeGreaterThan(pts[0].throughput + 0.15);
    const peak = Math.max(...pts.map((p) => p.throughput));
    expect(peak).toBeGreaterThan(0.75);
    const last = pts[pts.length - 1];
    expect(last.load).toBeCloseTo(1.8, 6);
    expect(last.throughput).toBeLessThan(peak - 0.02);
    expect(last.collided).toBeGreaterThan(pts[0].collided);
  });

  it('1973, short packets: the same shape', () => {
    const pts = sweep('v1', { trafficBytes: 6 });
    const peak = Math.max(...pts.map((p) => p.throughput));
    expect(pts[pts.length - 1].throughput).toBeLessThan(peak - 0.02);
  });

  it('long frames lose far less to collisions than short ones', () => {
    const short = sweep('v2');
    const long = sweep('v2', { trafficBytes: 1500 });
    const at = (pts: ReturnType<typeof sweep>) => pts[pts.length - 1].collided;
    expect(at(long)).toBeLessThan(at(short));
    expect(long[long.length - 1].throughput).toBeGreaterThan(short[short.length - 1].throughput);
  });
});

describe('H3 · the cable', () => {
  it('a frame from one end reaches the other at 0.77 c, and only the station it is addressed to keeps it', () => {
    const b = mount('v2', 'Hi');
    const you = b.m.stations[YOU];
    const friend = b.m.stations[FRIEND];
    let at = -1;
    friend.port.frameReceived.on(({ t }) => (at = t));
    b.m.sendMessage();
    b.sim.runFor(ms(1));
    const bits = frameBits(b.m.spec, 2);
    const dist = friend.x - you.x;
    expect(at).toBeCloseTo(frameTime(b.m.spec, bits) + (dist / (0.77 * 299.792458)), 6);
    for (const s of b.m.stations) if (s !== you && s !== friend) expect(s.port.stats.ignored).toBe(1);
    expect(b.message.received).toBe('Hi');
  });

  it('a station that wants to send while another frame passes its tap waits for quiet and the gap', () => {
    const b = mount('v2');
    const a = b.m.stations[0];
    const c = b.m.stations[5];
    const starts: { who: string; t: number }[] = [];
    for (const s of [a, c]) s.port.stateChanged.on(({ state, t }) => state === 'transmit' && starts.push({ who: s.name, t }));
    a.port.send(a.port.frame(b.m.stations[9].address, null, { dataBytes: 46 }));
    b.sim.runFor(10); // by now station 6's tap hears station 1
    c.port.send(c.port.frame(b.m.stations[9].address, null, { dataBytes: 46 }));
    b.sim.runFor(ms(1));
    expect(starts.map((s) => s.who)).toEqual([a.name, c.name]);
    expect(c.port.stats.collisions).toBe(0);
  });
});

describe('H3 · the shared message', () => {
  it('the adapter encodes in ASCII and decodes back', () => {
    const b = mount('v2');
    const a = b.m.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    expect(a.does.route).toBe('none');
    expect(a.does.carry).toBe('machine');
  });

  it('auto-carry picks up mid-message, on either Ethernet', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread, version: 'v1' });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runFor(ms(5));
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('Arrived ');
    const two = mountHeadless(station, { thread, version: 'v2' });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    two.sim.runFor(ms(5));
    expect(thread.current!.received).toBe('Arrived safely. Write back soon.');
    expect(thread.current!.trail.filter((t) => t.station === 'h3' && t.step === 'deliver').length).toBe(2);
  });

  it('the mission: everyone else sends, your message still gets through, and the wall has the numbers', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('busy-ether');
    const m = b.model as H3Model;
    expect(m.load).toBe(STATIONS - 1);
    b.sim.runFor(ms(8));
    m.sendMessage();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: b.sim.now + ms(500) });
    b.sim.runFor(ms(10));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(b.message.received).toBe(decodeAscii(encodeAscii(MISSION_TEXT, { version: 1967 }), { version: 1967 }));
    const wall = run.wallText('');
    expect(wall).toMatch(/other stations sending/);
    expect(wall).toMatch(/51\.2 µs/);
  });
});

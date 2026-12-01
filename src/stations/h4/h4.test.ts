/**
 * H4's Done-when list, headless:
 *  - a file crosses a link with 20% loss and arrives byte-identical
 *  - the sequence diagram shows each lost segment being resent
 * plus: the handshake (1983) and the one-way SYN (1974); IP forwarding across
 * both networks (TTL, ARP); the window limits what is in flight; the Paper
 * lens carries each side's numbers; the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { sec } from '../../core/time';
import type { SequenceMsg } from '../../core/wire';
import type { IpDatagram } from '../../systems/net/tcpip';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { MISSION_TEXT } from './missions';
import { sampleFile, type H4Model } from './model';

function mount(version: 'v1' | 'v2' | 'v3' = 'v3', params: Record<string, unknown> = {}, seed = 1, message = 'Meet me at noon.') {
  const b = mountHeadless(station, { version, params, seed, message });
  return { b, m: b.model as H4Model };
}

const done = (m: H4Model) => () => !!m.current && m.current.doneAt !== null && !m.busy;

describe('H4 · a file crosses a link with 20% loss and arrives byte-identical', () => {
  for (const v of ['v1', 'v2', 'v3'] as const) {
    for (const seed of [1, 7]) {
      it(`${v}, seed ${seed}: the 4 KB file arrives exact, with segments lost and sent again`, () => {
        const { b, m } = mount(v, { loss: 0.2 }, seed);
        expect(m.loss).toBe(0.2);
        const t = m.sendFile();
        const ok = b.sim.runUntilTrue(done(m), { maxTime: sec(300) });
        expect(ok).toBe(true);
        expect(t.identical).toBe(true);
        expect(t.received.length).toBe(sampleFile().length);
        expect(String.fromCharCode(...t.received)).toBe(sampleFile());
        expect(m.line.counts.lost).toBeGreaterThan(0);
        expect(t.lost).toBeGreaterThan(0);
        // every data segment the line lost was sent again (a lost ACK needs nothing: the next one covers it)
        const lostData = b.wire.sequences[0].msgs.filter((x) => x.lost && /^(SYN )?seq=\d+ (len|CT)=\d+/.test(x.label)).length;
        expect(t.resent).toBeGreaterThanOrEqual(lostData);
      });
    }
  }
});

describe('H4 · the sequence diagram shows each lost segment being resent', () => {
  it('every data segment lost on the line is drawn crossed, and later drawn again marked "again" on the same hop', () => {
    const { b, m } = mount('v3', { loss: 0.2 }, 3);
    m.sendFile();
    b.sim.runUntilTrue(done(m), { maxTime: sec(300) });
    const seq = b.wire.sequences.find((s) => s.def.id === 'segments')!;
    const msgs = seq.msgs;
    const lostData = msgs.filter((x) => x.lost && /^seq=\d+ len=\d+/.test(x.label));
    expect(lostData.length).toBeGreaterThan(0);
    for (const lost of lostData) {
      const s = /seq=(\d+)/.exec(lost.label)![1];
      const again = msgs.find((x: SequenceMsg) => !x.lost && x.t0 > lost.t0 && x.from === lost.from && x.to === lost.to && x.label.includes(`seq=${s}`) && x.label.endsWith('again'));
      expect(again, `segment seq=${s} lost at ${lost.t0} was not resent`).toBeDefined();
      expect(again!.color).toBe('#ffb347');
    }
    // lost acknowledgments are drawn crossed too, going the other way
    expect(msgs.some((x) => x.lost && x.from.startsWith('Your friend'))).toBe(m.line.counts.lost > lostData.length);
  });
});

describe('H4 · the protocols of each version', () => {
  it('1983: the three-way handshake agrees both starting numbers, and the connection ends FIN by FIN', () => {
    const { b, m } = mount('v3', { loss: 0 });
    m.sendMessage();
    b.sim.runUntilTrue(() => m.current?.client?.state === 'TIME-WAIT', { maxTime: sec(30) });
    // the last ACK is still on its way to your friend's computer, which waits in LAST-ACK for it
    expect(m.current!.server!.state).toBe('LAST-ACK');
    b.sim.runFor(sec(1));
    const labels = b.wire.sequences[0].msgs.filter((x) => x.from.startsWith('Your computer') || x.from.startsWith('Your friend')).map((x) => x.label);
    const t = m.current!;
    const c = t.client!;
    const s = t.server!;
    expect(labels[0]).toBe('ARP who has 192.5.48.1? tell 192.5.48.5 (to all)');
    // the gateway answers from its own lane
    expect(b.wire.sequences[0].msgs.map((x) => x.label)).toContain('ARP 192.5.48.1 is at 08-00-2B-02-11-01');
    expect(labels).toContain(`SYN seq=${c.iss}`);
    expect(labels).toContain(`SYN ACK seq=${s.iss} ack=${c.iss + 1}`);
    expect(labels.some((l) => l.startsWith(`seq=${c.iss + 1} len=16`))).toBe(true);
    expect(labels.some((l) => l.startsWith('FIN seq='))).toBe(true);
    expect(c.state).toBe('TIME-WAIT');
    expect(s.state).toBe('CLOSED');
    expect(t.identical).toBe(true);
  });

  it('1974: no handshake; the first packet carries SYN and sequence number 0; REL each way to end', () => {
    const { b, m } = mount('v1', { loss: 0 });
    m.sendMessage();
    b.sim.runUntilTrue(done(m), { maxTime: sec(30) });
    const labels = b.wire.sequences[0].msgs.filter((x) => x.from.startsWith('Your computer') || x.from.startsWith('Your friend')).map((x) => x.label);
    expect(labels[0]).toBe('SYN seq=0 CT=16 EM');
    expect(labels).toContain('ack=16 win=2048');
    expect(labels.some((l) => l.startsWith('REL'))).toBe(true);
    expect(labels.some((l) => l.startsWith('SYN ACK'))).toBe(false);
    expect(m.current!.identical).toBe(true);
    expect(m.shown('B')).toBe('net 2 · TCP 9');
  });

  it('IP forwarding: the gateway takes the datagram off the Ethernet and puts it on the line, one less to live', () => {
    const { b, m } = mount('v3', { loss: 0 });
    const ttl: { from: string; to: string; ttl: number }[] = [];
    m.net.hopArrived.on((r) => {
      const dg = r.packet.kind === 'ip' ? (r.packet.payload as IpDatagram) : r.packet.kind === 'frame' ? ((r.packet.payload as { data: unknown }).data as IpDatagram) : null;
      if (dg && 'ttl' in dg && dg.protocol === 6) ttl.push({ from: r.from, to: r.to, ttl: dg.ttl });
    });
    m.sendMessage();
    b.sim.runUntilTrue(done(m), { maxTime: sec(30) });
    expect(ttl.find((x) => x.from === 'A')!.ttl).toBe(60);
    expect(ttl.find((x) => x.from === 'GW' && x.to === 'B')!.ttl).toBe(59);
    expect(m.gateway.counts.forwarded).toBeGreaterThan(4);
    expect(m.gateway.routeRows().map((r) => `${r.network}/${r.iface}`)).toEqual(['192.5.48.0/ether0', '192.5.49.0/line0']);
  });

  it('the window holds back what may be in flight; a slow reader shuts it and opens it again', () => {
    const { b, m } = mount('v3', { loss: 0, window: 1072, readRate: 2000 });
    let most = 0;
    m.sendFile();
    b.sim.onEvent(() => (most = Math.max(most, m.current?.client?.inFlight ?? 0)));
    b.sim.runUntilTrue(done(m), { maxTime: sec(120) });
    expect(m.current!.identical).toBe(true);
    expect(most).toBeLessThanOrEqual(1072 + 1);
    expect(b.paper.rows.some((r) => r.cells.bWnd === '0')).toBe(true);
  });
});

describe('H4 · the Paper lens: each side’s numbers, step by step', () => {
  it('every segment sent, received or lost is a row with both sides’ sequence numbers, acks and windows', () => {
    const { b, m } = mount('v3', { loss: 0 });
    m.sendMessage();
    b.sim.runUntilTrue(done(m), { maxTime: sec(30) });
    const rows = b.paper.rows;
    const c = m.current!.client!;
    const synRow = rows.find((r) => r.cells.step === 'A sends' && r.cells.seg.startsWith('SYN'))!;
    expect(synRow.cells.aUna).toBe(String(c.iss));
    expect(synRow.cells.aNxt).toBe(String(c.iss + 1));
    expect(synRow.cells.aState).toBe('SYN-SENT');
    const dataGot = rows.find((r) => r.cells.step === 'B gets' && r.cells.seg.startsWith(`seq=${c.iss + 1}`))!;
    // after the 16 bytes, your friend's computer expects the byte after them, in your computer's numbering
    expect(dataGot.cells.bNxt).toBe(String(c.iss + 1 + 16));
    expect(dataGot.cells.bState).toBe('ESTABLISHED');
    expect(rows.length).toBeGreaterThan(8);
  });
});

describe('H4 · the shared message', () => {
  it('the adapter encodes ASCII bytes and decodes them back', () => {
    const { m } = mount();
    expect(m.adapter.decode(m.adapter.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    expect(m.adapter.does.route).toBe('machine');
    expect(m.adapter.does.understand).toBe('person');
  });

  it('auto-carry sends the message as a file, and picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread, version: 'v3', params: { loss: 0.2 } });
    one.model.adapter.carry!({ maxChars: 8 });
    one.sim.runUntilTrue(() => thread.current!.received.length === 8, { maxTime: sec(60) });
    expect(thread.current!.sent).toBe(8);
    expect(thread.current!.received).toBe('Arrived ');
    const two = mountHeadless(station, { thread, version: 'v3', params: { loss: 0.2 } });
    expect(two.courier.peek()).toBe('s');
    two.model.adapter.carry!();
    two.sim.runUntilTrue(() => thread.current!.received.length === 32, { maxTime: sec(60) });
    expect(thread.current!.received).toBe('Arrived safely. Write back soon.');
    expect(thread.current!.trail.some((e) => e.station === 'h4' && e.step === 'route')).toBe(true);
  });

  it('the mission: deliver the message over a line that loses one packet in five; the wall needs names', () => {
    let finished = false;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const b = mountHeadless(station, { mission: 'noisy-line', seed });
      const run = b.mission('noisy-line');
      const m = b.model as H4Model;
      expect(m.loss).toBe(0.2);
      m.adapter.carry!();
      b.sim.runUntilTrue(() => !!m.current && m.current.doneAt !== null, { maxTime: sec(120) });
      run.check();
      expect(run.state.goals[0]).toBe(true);
      expect(run.state.goals[2]).toBe(true);
      expect(b.message.received).toBe(MISSION_TEXT);
      if (run.state.complete) {
        finished = true;
        const wall = run.wallText('');
        expect(wall).toMatch(/192\.5\.49\.2/);
        expect(wall).toMatch(/needs names/);
        expect(wall).toMatch(/lost [1-9]/);
        break;
      }
    }
    expect(finished).toBe(true);
  });
});

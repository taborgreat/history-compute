/**
 * H1's Done-when list, headless:
 *  - a message arrives whole even after two links are cut mid-send
 * plus: blocks take different paths and arrive out of order; the hot-potato
 * rule (next best when the best is busy); the carbon copies; the mesh
 * survives any two cuts; the adapter round-trips through ASCII; auto-carry
 * picks up mid-message; the mission completes and its wall has the numbers.
 */
import { describe, expect, it } from 'vitest';
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import { ms } from '../../core/time';
import { shortestPaths } from '../../systems/net';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { LINKS } from './mesh';
import { MISSION_TEXT } from './missions';
import { DEST, SOURCE, type H1Model } from './model';

const asReceived = (t: string) => decodeAscii(encodeAscii(t, { version: 1963 }), { version: 1963 });

function mount(message = MISSION_TEXT, params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as H1Model };
}

/** The two links with the most blocks on them right now (the ones to cut mid-send). */
function busiest(m: H1Model): number[] {
  return [...m.links]
    .map((l) => ({ i: l.index, n: l.link.flights.filter((f) => f.record.packet.kind === 'block').length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map((x) => x.i);
}

describe('H1 · a message arrives whole even after two links are cut mid-send', () => {
  it('two links cut while blocks are on them: the carbon copies go round, and H puts the message back in order', () => {
    const b = mount();
    b.m.send();
    b.sim.runFor(ms(1.2)); // the first blocks are on the links
    const [x, y] = busiest(b.m);
    const onThem = [x, y].reduce((s, i) => s + b.m.links[i].link.flights.filter((f) => f.record.packet.kind === 'block').length, 0);
    expect(onThem).toBeGreaterThan(0);
    b.m.cut(x);
    b.sim.runFor(ms(1.5));
    b.m.cut(y);
    expect(b.m.stats().inNetwork).toBeGreaterThan(0); // both cuts were mid-send
    b.sim.runFor(ms(200));
    const s = b.m.stats();
    expect(s.cutsMidSend).toBe(2);
    expect(s.resent).toBeGreaterThan(0); // blocks on the cut links went round from their carbon copies
    expect(b.message.received).toBe(asReceived(MISSION_TEXT));
    expect(b.m.delivered).toBe(asReceived(MISSION_TEXT));
    expect(s.inNetwork).toBe(0);
  });

  it('whichever two links are cut, at whatever moment, the message still arrives whole', () => {
    for (let i = 0; i < LINKS.length; i++) {
      for (let j = i + 1; j < LINKS.length; j += 3) {
        const b = mount();
        b.m.send();
        b.sim.runFor(ms(0.4 + (i % 4) * 0.7));
        b.m.cut(i);
        b.sim.runFor(ms(0.3 + (j % 3) * 0.9));
        b.m.cut(j);
        b.sim.runFor(ms(300));
        expect(b.message.received, `cut ${LINKS[i].join('–')} and ${LINKS[j].join('–')}`).toBe(asReceived(MISSION_TEXT));
      }
    }
  });

  it('the mesh survives any two cuts: every node still reaches every other', () => {
    for (let i = 0; i < LINKS.length; i++)
      for (let j = i + 1; j < LINKS.length; j++) {
        const b = mount();
        b.m.cut(i);
        b.m.cut(j);
        expect(shortestPaths(b.m.net, SOURCE).size, `cut ${i}, ${j}`).toBe(8);
      }
  });
});

describe('H1 · how the blocks travel', () => {
  it('blocks take different paths and arrive out of order, and are put back in order by number', () => {
    const b = mount();
    b.m.send();
    b.sim.runFor(ms(100));
    const paths = new Set<string>();
    for (const [, list] of b.m.paths) for (const p of list) paths.add(p.join(''));
    expect(paths.size).toBeGreaterThan(1);
    expect(b.m.reassembly.outOfOrder).toBe(true);
    expect(b.message.received).toBe(asReceived(MISSION_TEXT));
    // every path starts at A and ends at H
    for (const p of paths) expect(p[0] + p[p.length - 1]).toBe(SOURCE + DEST);
  });

  it('hot potato: when the best link is busy, the block goes on the next best that is free', () => {
    const b = mount();
    b.m.send();
    b.sim.runFor(ms(50));
    const atA = b.m.decisions.filter((d) => d.node === SOURCE);
    expect(atA[0].rank).toBe(0);
    expect(atA.some((d) => d.rank > 0)).toBe(true);
    const next = atA.find((d) => d.rank > 0)!;
    expect(next.why).toMatch(/busy: next best free/);
    // the paper sheet has a row for every choice
    expect(b.paper.rows.length).toBeGreaterThanOrEqual(b.m.decisions.length);
  });

  it('handover numbers go up by one at every node after A, and the tables learn from them', () => {
    const b = mount();
    const learned: number[] = [];
    for (const n of b.m.nodes.values()) n.table.learned.on((e) => learned.push(e.handover));
    b.m.send();
    b.sim.runFor(ms(50));
    for (const d of b.m.decisions) if (d.node === SOURCE && d.from.includes('station')) expect(d.handover).toBe(0);
    expect(Math.max(...b.m.decisions.map((d) => d.handover))).toBeGreaterThan(0);
    expect(learned.length).toBeGreaterThan(0);
  });

  it('a block that has been passed on past the handover limit is dropped', () => {
    const b = mount('LOOP', { maxHandover: 1 });
    const drops: string[] = [];
    b.m.net.dropped.on((d) => drops.push(d.why));
    b.m.send();
    b.sim.runFor(ms(50));
    expect(drops.some((w) => /handover/.test(w))).toBe(true);
  });

  it('records each hop on the Wire lens, lost ones crossed', () => {
    const b = mount();
    b.m.send();
    b.sim.runFor(ms(1.2));
    const [x] = busiest(b.m);
    b.m.cut(x);
    b.sim.runFor(ms(100));
    const seq = b.wire.sequences[0];
    expect(seq.msgs.length).toBeGreaterThan(10);
    expect(seq.msgs.some((m) => m.lost)).toBe(true);
    expect(seq.msgs.every((m) => m.from.startsWith('Node '))).toBe(true);
  });
});

describe('H1 · the shared message', () => {
  it('the adapter encodes in 1963 ASCII (capitals) and decodes back', () => {
    const b = mount();
    const a = b.m.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(a.does.route).toBe('machine');
    expect(a.does.understand).toBe('person');
  });

  it('auto-carry picks up mid-message on a fresh bench', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const one = mountHeadless(station, { thread });
    one.model.adapter.carry!({ maxChars: 9 });
    one.sim.runFor(ms(100));
    expect(thread.current!.sent).toBe(9);
    expect(thread.current!.received).toBe('ARRIVED S');
    const two = mountHeadless(station, { thread });
    expect(two.courier.peek()).toBe('a');
    two.model.adapter.carry!();
    two.sim.runFor(ms(100));
    expect(thread.current!.received).toBe('ARRIVED SAFELY. WRITE BACK SOON.');
    expect(thread.current!.trail.some((t) => t.station === 'h1' && t.step === 'deliver')).toBe(true);
  });

  it('the mission completes, and its wall has the numbers from the run', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('survive');
    const m = b.model as H1Model;
    m.send();
    b.sim.runFor(ms(1.2));
    const [x, y] = busiest(m);
    m.cut(x);
    b.sim.runFor(ms(1.5));
    m.cut(y);
    b.sim.runFor(ms(300));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/blocks of 1024 bits/);
    expect(wall).toMatch(/2 links were cut/);
  });
});

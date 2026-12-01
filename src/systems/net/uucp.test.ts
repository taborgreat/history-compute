/**
 * UUCP on the network system (built at H6), headless: the 'g' protocol's
 * packets and checksum, a nightly call between two machines over two Bell
 * 103 modems (login, Shere, the g protocol, S/SY/CY, H/HY), a letter that
 * hops two machines, news that floods with a history file, and noise that
 * the g protocol catches and sends again.
 */
import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../core/serial';
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { LINE_NOISE } from '../../parts/modem';
import { TerminalLine } from '../terminal';
import { encodeGPacket, gChecksum, GLink, gDataField, gShortData, UucpCall, UucpSystem, type UucpMachine } from './uucp';

function machine(sim: Sim, name: string, users: string[], phone: string): UucpMachine {
  const line = new TerminalLine(sim, FORMATS.bell103, `${name}'s modem line`);
  return { sys: new UucpSystem(sim, name, users), port: line.port, td: line.toTerminal, rd: line.toHost, phone };
}

function world(seed = 1) {
  const sim = new Sim({ seed, clockStart: 23, calendar: { year: 1979, month: 11, day: 19 } });
  const alder = machine(sim, 'alder', ['you'], '5551000');
  const birch = machine(sim, 'birch', ['ann'], '5551001');
  const cedar = machine(sim, 'cedar', ['friend'], '5551002');
  alder.sys.addNeighbor({ name: 'birch', phone: birch.phone, callAt: 23 });
  birch.sys.addNeighbor({ name: 'alder', phone: alder.phone, callAt: null });
  birch.sys.addNeighbor({ name: 'cedar', phone: cedar.phone, callAt: 1 });
  cedar.sys.addNeighbor({ name: 'birch', phone: birch.phone, callAt: null });
  return { sim, alder, birch, cedar };
}

function call(sim: Sim, from: UucpMachine, to: UucpMachine, noise = LINE_NOISE.quiet) {
  const c = new UucpCall(sim, from, to, { noise });
  const said: string[] = [];
  c.said.on((x) => said.push(`${x.who}: ${x.text}`));
  let result: { ok: boolean; why: string } | null = null;
  c.done.on((r) => (result = r));
  sim.runUntilTrue(() => result !== null, { maxTime: sim.now + sec(900) });
  return { c, said, result: result as { ok: boolean; why: string } | null };
}

describe('the g protocol', () => {
  it('packs a packet: DLE, k, the checksum low then high, the control byte, their XOR', () => {
    const data = gDataField(Array.from('S D.alder0001', (ch) => ch.charCodeAt(0)), 64);
    expect(data.short).toBe(true);
    expect(data.field.length).toBe(64);
    expect(String.fromCharCode(...gShortData(Uint8Array.from(data.field)))).toBe('S D.alder0001');
    const c = (3 << 6) | (1 << 3) | 0; // a short data packet, number 1, acknowledging 0
    const p = encodeGPacket(c, data.field, 2);
    expect(p[0]).toBe(0x10);
    expect(p[1]).toBe(2);
    expect(p[4]).toBe(c);
    expect(p[5]).toBe(p[1] ^ p[2] ^ p[3] ^ p[4]);
    expect(p[2] | (p[3] << 8)).toBe((0xaaaa - (gChecksum(data.field) ^ c)) & 0xffff);
    expect(p.length).toBe(70);
    // a control packet: RR 3
    const rr = encodeGPacket((4 << 3) | 3, null);
    expect(rr.length).toBe(6);
    expect(rr[1]).toBe(9);
  });

  it('two ends start (INITA, INITB, INITC) and carry data in order over a line that drops bytes', () => {
    const sim = new Sim({ seed: 3 });
    let aToB: (b: number[]) => void = () => {};
    let bToA: (b: number[]) => void = () => {};
    const a = new GLink(sim, (bytes) => aToB(bytes));
    const b = new GLink(sim, (bytes) => bToA(bytes));
    let dropped = 0;
    // a line each way: 30 bytes a second, one after another, and now and then a byte garbled
    const wire = (to: GLink) => {
      let free = 0;
      return (bytes: number[]) => {
        for (const x of bytes) {
          free = Math.max(free, sim.now) + sec(1 / 30);
          sim.at(free, () => {
            const bad = sim.rng.chance(0.01);
            if (bad) dropped++;
            to.feed(bad ? x ^ 0x24 : x);
          });
        }
      };
    };
    aToB = wire(b);
    bToA = wire(a);
    const got: number[] = [];
    b.data.on((d) => got.push(...d));
    a.start();
    const text = 'Every packet checked; anything spoiled is sent again. '.repeat(8);
    a.ready.on(() => a.sendBytes(Array.from(text, (c) => c.charCodeAt(0))));
    sim.runFor(sec(400));
    expect(a.started && b.started).toBe(true);
    expect(String.fromCharCode(...got)).toBe(text);
    expect(dropped).toBeGreaterThan(0);
    expect(b.stats.bad + a.stats.bad + a.stats.timeouts + a.stats.resent).toBeGreaterThan(0);
  });
});

describe('a UUCP call', () => {
  it('alder calls birch: login, Shere, g; the letter’s two files are copied and rmail delivers it', () => {
    const { sim, alder, birch } = world();
    expect(alder.sys.mail('you', 'birch!ann', 'Hello from alder.')).toBe('queued');
    expect(alder.sys.spool.length).toBe(1);
    const { said, result } = call(sim, alder, birch);
    expect(result).toEqual(expect.objectContaining({ ok: true }));
    expect(said).toEqual(
      expect.arrayContaining(['birch: login:', 'alder: uucp↵', 'birch: Password:', 'birch: ^PShere', 'alder: ^PSalder', 'birch: ^PROK', 'birch: ^PPg', 'alder: ^PUg', 'alder: H', 'birch: HY']),
    );
    expect(said.some((l) => /^alder: S D\.alder0001 /.test(l))).toBe(true);
    expect(said.filter((l) => l === 'birch: CY').length).toBe(2);
    expect(alder.sys.spool.length).toBe(0);
    sim.runFor(sec(10)); // uuxqt
    const box = birch.sys.mailboxes.get('ann')!;
    expect(box.length).toBe(1);
    expect(box[0].from).toBe('alder!you');
    expect(box[0].body).toBe('Hello from alder.');
  });

  it('a bang-path letter hops through birch to cedar on the next call, and its return path grows', () => {
    const { sim, alder, birch, cedar } = world();
    alder.sys.mail('you', 'birch!cedar!friend', 'Two hops.');
    call(sim, alder, birch);
    sim.runFor(sec(10));
    expect(birch.sys.jobsFor('cedar').length).toBe(1);
    expect(birch.sys.jobsFor('cedar')[0].exec.body).toMatch(/^C rmail friend$/m);
    call(sim, birch, cedar);
    sim.runFor(sec(10));
    const box = cedar.sys.mailboxes.get('friend')!;
    expect(box.map((l) => [l.from, l.body, l.route.join('>')])).toEqual([['birch!alder!you', 'Two hops.', 'alder>birch>cedar']]);
  });

  it('the called machine has work for the caller: HN, and it becomes master', () => {
    const { sim, alder, birch } = world();
    birch.sys.mail('ann', 'alder!you', 'Waiting for your call.');
    alder.sys.mail('you', 'birch!ann', 'Calling.');
    const { said } = call(sim, alder, birch);
    expect(said).toContain('birch: HN');
    sim.runFor(sec(10));
    expect(alder.sys.mailboxes.get('you')![0].body).toBe('Waiting for your call.');
    expect(birch.sys.mailboxes.get('ann')![0].body).toBe('Calling.');
  });

  it('an unknown machine in the path bounces', () => {
    const { alder } = world();
    expect(alder.sys.mail('you', 'nowhere!friend', 'x')).toBe('bounced');
    expect(alder.sys.bounced[0].why).toMatch(/no line to "nowhere"/);
  });

  it('news floods: an article goes to every neighbour but the one it came from, and a repeat is thrown away', () => {
    const { sim, alder, birch, cedar } = world();
    const a = alder.sys.post('net.general', 'First post', 'Hello, net.', 'you');
    call(sim, alder, birch);
    sim.runFor(sec(10));
    expect(birch.sys.news.map((x) => x.id)).toEqual([a.id]);
    expect(birch.sys.news[0].path).toBe('birch!alder!you');
    // birch passes it to cedar, not back to alder
    expect(birch.sys.jobsFor('cedar').length).toBe(1);
    expect(birch.sys.jobsFor('alder').length).toBe(0);
    call(sim, birch, cedar);
    sim.runFor(sec(10));
    expect(cedar.sys.news[0].path).toBe('cedar!birch!alder!you');
    // the same article again: the history file says no
    birch.sys.rnews(`A${a.id}\nnet.general\nalder!you\nMon\nFirst post\nHello, net.\n`, 'alder');
    expect(birch.sys.news.length).toBe(1);
  });

  it('on a noisy line the g protocol rejects garbled packets and sends them again; the letter still arrives exact', () => {
    let rejects = 0;
    let arrived = 0;
    for (const seed of [1, 2, 3]) {
      const { sim, alder, birch } = world(seed);
      const body = 'A longer letter, to give the noise something to hit. '.repeat(6).trim();
      alder.sys.mail('you', 'birch!ann', body);
      const { c, result } = call(sim, alder, birch, LINE_NOISE.crackly);
      if (result?.ok) {
        sim.runFor(sec(10));
        if (birch.sys.mailboxes.get('ann')?.[0]?.body === body) arrived++;
      }
      rejects += (c.caller?.link.stats.bad ?? 0) + (c.called?.link.stats.bad ?? 0) + (c.caller?.link.stats.resent ?? 0) + (c.called?.link.stats.resent ?? 0);
    }
    expect(arrived).toBeGreaterThan(0);
    expect(rejects).toBeGreaterThan(0);
  });
});

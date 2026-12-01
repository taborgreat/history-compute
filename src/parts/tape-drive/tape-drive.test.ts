/** The tape drive: blocks on magnetic recording, read in order, written forward, rewound; the UNIVAC code. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { TapeBlock, TapeDrive, TapeReel, UNISERVO_I, UNIVAC_TAPE_CODE, type TapeOp } from './model';
import { decodeUnivac, encodeUnivac, univacForm, UNIVAC_CODE } from './univac-code';

describe('tape drive · the UNIVAC code', () => {
  it('excess-three with zones and an odd check pulse, as the manuals write them', () => {
    expect(univacForm(UNIVAC_CODE.A)).toBe('1 01 0100');
    expect(univacForm(UNIVAC_CODE.C)).toBe('0 01 0110');
    expect(univacForm(UNIVAC_CODE['6'])).toBe('1 00 1001');
    expect(univacForm(UNIVAC_CODE['0'])).toBe('1 00 0011');
    expect(univacForm(UNIVAC_CODE['-'])).toBe('0 00 0010');
    expect(univacForm(UNIVAC_CODE[' '])).toBe('0 00 0001');
    expect(univacForm(UNIVAC_CODE.S)).toBe('1 11 0101');
    expect(decodeUnivac(encodeUnivac('Meet me at noon, 14-3.'))).toBe('MEET ME AT NOON 14-3');
  });

  it('a block is magnetized cells: written and read back from the tracks, each pulse two flux changes', () => {
    const b = TapeBlock.of('HELLO 1951', 720);
    expect(b.text().trimEnd()).toBe('HELLO 1951');
    expect(UNIVAC_TAPE_CODE.char(b.readLine(0))).toBe('H');
    // the sprocket channel has a pulse in every line: a change into it and back out
    expect(b.tracks[0].fluxChange(2)).toBe(1);
    expect(b.tracks[0].fluxChange(3)).toBe(-1);
  });
});

describe('tape drive · the UNISERVO', () => {
  function drive(blocks: number) {
    const sim = new Sim();
    const reel = TapeReel.of('archive', Array.from({ length: blocks }, (_, i) => `BLOCK ${i}`));
    const d = new TapeDrive(sim, { name: 'Uniservo 1', reel });
    return { sim, d, reel };
  }

  it('reads blocks one after another, 100 ms a block (7,200 characters a second), the first after the leader', () => {
    const { sim, d } = drive(10);
    const got: TapeOp[] = [];
    d.readForward((op) => got.push(op));
    sim.runToIdle();
    expect(got[0].text.trimEnd()).toBe('BLOCK 0');
    expect(got[0].doneAt).toBeGreaterThan(sec(1.5));
    expect(got[0].doneAt).toBeLessThan(sec(1.7));
    const t0 = sim.now;
    for (let i = 1; i < 10; i++) d.readForward((op) => got.push(op));
    sim.runToIdle();
    expect(got.map((o) => o.text.trimEnd())).toEqual(Array.from({ length: 10 }, (_, i) => `BLOCK ${i}`));
    const per = (sim.now - t0) / 9;
    expect(per).toBeCloseTo(d.blockTime(), 3);
    expect(per).toBeGreaterThan(ms(99));
    expect(per).toBeLessThan(ms(101));
    expect((720 / per) * 1e6).toBeGreaterThan(7000);
    // the tape stops in the gap after each block
    expect(d.speed()).toBe(0);
    // past the end: nothing more
    let end: TapeOp | null = null;
    d.readForward((op) => (end = op));
    sim.runToIdle();
    expect(end!.end).toBe(true);
  });

  it('reads backward, after turning round (0.6 s)', () => {
    const { sim, d } = drive(5);
    for (let i = 0; i < 3; i++) d.readForward();
    sim.runToIdle();
    const t0 = sim.now;
    let op: TapeOp | null = null;
    d.readBackward((o) => (op = o));
    sim.runToIdle();
    expect(op!.block).toBe(2);
    expect(op!.text.trimEnd()).toBe('BLOCK 2');
    expect(sim.now - t0).toBeGreaterThan(ms(600));
  });

  it('writing in the middle erases everything after it; rewinding runs at 100 in/s', () => {
    const { sim, d, reel } = drive(8);
    for (let i = 0; i < 3; i++) d.readForward();
    d.write('CHANGED');
    sim.runToIdle();
    expect(reel.blocks.length).toBe(4);
    expect(reel.blocks[3].text().trimEnd()).toBe('CHANGED');
    const pos = d.position();
    const t0 = sim.now;
    d.rewind();
    sim.runToIdle();
    expect(d.atStart).toBe(true);
    expect((sim.now - t0) / 1e6).toBeCloseTo((pos + UNISERVO_I.leaderInches) / 100, 3);
    // a full 1,500-ft reel would take three minutes
    expect((1500 * 12) / UNISERVO_I.rewindIps).toBe(180);
  });
});

/** The disk file: the arm's seeks against IBM's curves, the record coming round, the update in place; the 305's code. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { DiskFile, fmtAddress, IBM_350, parseAddress, type DiskOp } from './model';
import { decodeRamac, encodeRamac, ramacForm, ramacSpots } from './ramac-code';

describe('disk file · the 305 RAMAC code', () => {
  it('the card code magnetized, with an odd check: J is X, 1 and the check; T is 0, 1 and 2', () => {
    expect(ramacForm(ramacSpots('J')!)).toBe('-X 1--- C');
    expect(ramacForm(ramacSpots('T')!)).toBe('0- 12-- -');
    expect(decodeRamac(encodeRamac('Meet me at noon, 14 March.'))).toBe('MEET ME AT NOON, 14 MARCH.');
  });
});

describe('disk file · the IBM 350', () => {
  it('five million characters: 50 disks × 100 tracks × 10 records × 100', () => {
    const f = new DiskFile(new Sim());
    expect(f.capacity).toBe(5_000_000);
    expect(parseAddress(12345)).toEqual({ disk: 12, track: 34, record: 5 });
    expect(fmtAddress(905)).toBe('00905');
  });

  it('the arm’s seeks fit IBM’s curves: tracks on one disk in a fifth of a second, other disks in half a second or more', () => {
    const f = new DiskFile(new Sim());
    const at = (d: number, t: number) => ({ disk: d, track: t });
    const t25 = f.seekTime(at(5, 0), at(5, 25));
    const t50 = f.seekTime(at(5, 0), at(5, 50));
    expect(t25).toBeGreaterThan(ms(170));
    expect(t25).toBeLessThan(ms(225));
    expect(t50).toBeGreaterThan(ms(195));
    expect(t50).toBeLessThan(ms(250));
    const d1 = f.seekTime(at(5, 0), at(6, 0));
    const d25 = f.seekTime(at(5, 0), at(30, 0));
    const d37 = f.seekTime(at(5, 0), at(42, 0));
    expect(d1).toBeGreaterThan(ms(350));
    expect(d1).toBeLessThan(ms(420));
    expect(d25 / 1000).toBeCloseTo(600, -2);
    expect(d37 / 1000).toBeCloseTo(650, -2);
    const worst = f.seekTime(at(0, 99), at(49, 99));
    expect(worst).toBeGreaterThan(ms(780));
    expect(worst).toBeLessThan(ms(880));
  });

  it('a read: one seek, then the record comes round (under one 50 ms turn), then 10 ms to read it', () => {
    const sim = new Sim();
    const f = new DiskFile(sim);
    f.fill([[30314, 'THE MESSAGE OF 14 MARCH']]);
    let op: DiskOp | null = null;
    f.read(30314, (o) => (op = o));
    sim.runToIdle();
    expect(op!.text.trimEnd()).toBe('THE MESSAGE OF 14 MARCH');
    expect(op!.disksMoved).toBe(30);
    expect(op!.seek).toBe(f.seekTime({ disk: 0, track: 0 }, { disk: 30, track: 31 }));
    expect(op!.latency).toBeLessThan(ms(50));
    expect(op!.doneAt - op!.requestedAt).toBeCloseTo(op!.seek + op!.latency + ms(10), 6);
    expect(f.arm.disk).toBe(30);
    expect(f.arm.track).toBe(31);
  });

  it('an update rewrites one record in place, one turn after reading it; nothing else changes', () => {
    const sim = new Sim();
    const f = new DiskFile(sim);
    f.fill([
      [10314, 'OLD TEXT'],
      [10315, 'NEIGHBOUR'],
    ]);
    let op: DiskOp | null = null;
    f.update(10314, (old) => old.replace('OLD', 'NEW'), (o) => (op = o));
    sim.runToIdle();
    expect(op!.before!.trimEnd()).toBe('OLD TEXT');
    expect(f.peek(10314).trimEnd()).toBe('NEW TEXT');
    expect(f.peek(10315).trimEnd()).toBe('NEIGHBOUR');
    expect(op!.doneAt - op!.requestedAt).toBeCloseTo(op!.seek + op!.latency + ms(50) + ms(10), 6);
  });
});

describe('disk file · a comb of heads (for later disk packs)', () => {
  it('with a head on every face, a seek is only the arm’s move in or out', () => {
    const one = new DiskFile(new Sim());
    const comb = new DiskFile(new Sim(), { spec: { ...IBM_350, access: 'comb' } });
    const from = { disk: 3, track: 10 };
    const to = { disk: 40, track: 35 };
    expect(comb.seekTime(from, to)).toBe(one.seekTime({ disk: 3, track: 10 }, { disk: 3, track: 35 }));
    expect(comb.seekTime(from, to)).toBeLessThan(one.seekTime(from, to));
  });
});

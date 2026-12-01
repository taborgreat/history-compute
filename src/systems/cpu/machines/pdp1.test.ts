/** The PDP-1: ones' complement arithmetic, the groups, multiply and divide, the display, the typewriter and the sequence break. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { ms } from '../../../core/time';
import { CpuRunner } from '../runner';
import { assemblePdp1 } from './pdp1-asm';
import { Pdp1, displayCoord, onesValue, onesWord } from './pdp1';

function load(src: string, opts: ConstructorParameters<typeof Pdp1>[1] = {}) {
  const sim = new Sim();
  const pdp1 = new Pdp1(sim, opts);
  const a = assemblePdp1(src);
  expect(a.errors).toEqual([]);
  for (const { addr, value } of a.image) pdp1.core.write(addr, value, 'load');
  pdp1.start(a.start ?? 0o100);
  const runner = new CpuRunner(sim, pdp1);
  runner.trace = false;
  return { sim, pdp1, runner, a, sym: (n: string) => pdp1.core.read(a.symbols.get(n)!) };
}

describe('PDP-1', () => {
  it('adds and subtracts in ones complement, turning minus zero into plus zero, and sets overflow', () => {
    const { sim, runner, sym } = load(`100/
go,  lac a
     add b
     dac s1          / 5 + -5
     lac c
     sub c
     dac s2          / 7 - 7
     lac m0
     sub p0
     dac s3          / -0 - +0 stays -0
     lac big
     add big
     dac s4          / overflow
     hlt
a,   5
b,   -5
c,   7
m0,  -0
p0,  0
big, 300000
s1,  0
s2,  0
s3,  0
s4,  0
     start go`);
    runner.run();
    sim.runToIdle();
    expect(sym('s1')).toBe(0);
    expect(sym('s2')).toBe(0);
    expect(sym('s3')).toBe(0o777777);
    expect(runner.machine.OV).toBe(1);
    expect(onesValue(onesWord(-5))).toBe(-5);
  });

  it('multiplies into AC and IO (sign in AC bit 0 and IO bit 17) and divides back, skipping on success', () => {
    const { sim, runner, sym, pdp1 } = load(`100/
go,  lac a
     mul b           / 3 x -5
     dac hi
     dio lo
     div b           / back to 3
     hlt             / (only on overflow)
     dac q
     dio r
     hlt
a,   3
b,   -5
hi,  0
lo,  0
q,   0
r,   0
     start go`);
    runner.run();
    sim.runToIdle();
    // -15 as a 36-bit ones' complement product: AC all ones, IO = ~(15 << 1)
    expect(sym('hi')).toBe(0o777777);
    expect(sym('lo')).toBe(~(15 << 1) & 0o777777);
    expect(onesValue(sym('q'))).toBe(3);
    expect(onesValue(sym('r'))).toBe(0);
    expect(pdp1.halted).toBe(true);
  });

  it('times instructions in memory cycles: a loop of isp and jmp, 15 µs a turn', () => {
    const { sim, runner, sym } = load(`100/
go,  law i 12        / ten turns
     dac n
l,   isp n
     jmp l
     hlt
n,   0
     start go`);
    runner.run();
    sim.runToIdle();
    expect(sym('n')).toBe(0);
    // law 5 + dac 10 + 10 x isp 10 + 9 x jmp 5 + hlt 5
    expect(sim.now).toBe(5 + 10 + 10 * 10 + 9 * 5 + 5);
  });

  it('shifts keep the sign and fill with it; rotates are rings', () => {
    const { sim, runner, sym } = load(`100/
go,  lac m6
     sar 1s
     dac a
     lac m6
     sal 1s
     dac b
     lac one
     rar 1s
     dac c
     hlt
m6,  -6
one, 1
a,   0
b,   0
c,   0
     start go`);
    runner.run();
    sim.runToIdle();
    expect(onesValue(sym('a'))).toBe(-3);
    expect(onesValue(sym('b'))).toBe(-12);
    expect(sym('c')).toBe(0o400000);
  });

  it('plots a point on the Type 30 every 50 µs: 20,000 points a second', () => {
    const pts: { x: number; y: number; t: number }[] = [];
    const sim0 = { pts };
    const { sim, runner } = load(
      `100/
go,  lac x
     lio y
l,   dpy
     jmp l
x,   144000
y,   -144000
     start go`,
      { display: (x, y) => sim0.pts.push({ x, y, t: 0 }) },
    );
    runner.run();
    sim.runFor(ms(10));
    expect(pts[0]).toMatchObject({ x: 200, y: -200 });
    // dpy 50 + jmp 5 a point
    expect(pts.length).toBe(Math.floor((ms(10) - 70) / 55) + 1);
    expect(displayCoord(0o144000)).toBe(200);
  });

  it('a key struck interrupts through the sequence break, and jmp i 1 returns with AC and IO restored', () => {
    const { sim, runner, sym, pdp1 } = load(`3/
     jmp brk
100/
go,  esm
     lac k
l,   jmp l
brk, clf 1
     tyi
     dio got
     lac 0
     lio 2
     jmp i 1
k,   1234
got, 0
     start go`);
    runner.run();
    sim.runFor(100);
    pdp1.strike(0o61);
    sim.runFor(100);
    expect(sym('got')).toBe(0o61);
    expect(pdp1.flag(1)).toBe(false);
    expect(pdp1.AC).toBe(0o1234);
    expect(pdp1.PC).toBe(pdp1.core.read(0o1) & 0o7777);
  });
});

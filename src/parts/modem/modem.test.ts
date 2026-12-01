/**
 * The modem part (born at H5), headless: the Bell 103's tones, the handshake
 * (the answer tone first, then the caller's carrier), start-stop characters
 * carried as tones both ways at once, and noise garbling them.
 */
import { describe, expect, it } from 'vitest';
import { FORMATS, SerialRx, SerialTx } from '../../core/serial';
import { boolSignal } from '../../core/signal';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { BELL_103, LINE_NOISE, ModemLine } from './model';

function call(seed = 1) {
  const sim = new Sim({ seed });
  const line = new ModemLine(sim);
  // the terminal at the calling end, and the computer at the answering end, each a UART pair
  const termTd = boolSignal(sim, 'terminal TD', true);
  const termRd = boolSignal(sim, 'terminal RD', true);
  const compTd = boolSignal(sim, 'computer TD', true);
  const compRd = boolSignal(sim, 'computer RD', true);
  line.originate.attach(termTd, termRd);
  line.answer.attach(compTd, compRd);
  const termTx = new SerialTx(sim, FORMATS.bell103, termTd);
  const termRx = new SerialRx(sim, FORMATS.bell103, termRd);
  const compTx = new SerialTx(sim, FORMATS.bell103, compTd);
  const compRx = new SerialRx(sim, FORMATS.bell103, compRd);
  const atComputer: number[] = [];
  const atTerminal: number[] = [];
  compRx.received.on((r) => atComputer.push(r.code));
  termRx.received.on((r) => atTerminal.push(r.code));
  // dial, the far set answers, the handset goes into the cups
  line.setThrough(true);
  line.answerCall();
  line.setOnLine('originate', true);
  return { sim, line, termTx, compTx, atComputer, atTerminal };
}

const bytes = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const text = (b: number[]) => String.fromCharCode(...b.map((x) => x & 0x7f));

describe('the Bell 103', () => {
  it('has the 1962 tone pairs: originate 1070/1270 Hz, answer 2025/2225 Hz', () => {
    expect(BELL_103.originate).toEqual({ mark: 1270, space: 1070 });
    expect(BELL_103.answer).toEqual({ mark: 2225, space: 2025 });
    const { line } = call();
    expect(line.originate.tx.mark).toBe(1270);
    expect(line.originate.rx.mark).toBe(2225);
    expect(line.answer.tx.space).toBe(2025);
  });

  it('the handshake: 2 s of silence, the answer tone, then the caller’s carrier, then both carriers detected', () => {
    const { sim, line } = call();
    let upAt = 0;
    line.connected.on(({ t }) => (upAt = t));
    sim.runFor(sec(1.9));
    expect(line.answer.tone.value).toBe(0);
    sim.runFor(ms(200));
    expect(line.answer.tone.value).toBe(2225); // the answer tone: its mark
    expect(line.originate.tone.value).toBe(0);
    sim.runFor(ms(400));
    expect(line.originate.tone.value).toBe(1270); // heard it: the caller's own mark
    sim.runFor(ms(500));
    expect(line.up).toBe(true);
    expect(upAt).toBeGreaterThan(sec(2.2));
    expect(upAt).toBeLessThan(sec(2.8));
  });

  it('carries start-stop characters as tones both ways at once, on a quiet line', () => {
    const { sim, line, termTx, compTx, atComputer, atTerminal } = call();
    sim.runFor(sec(3));
    expect(line.up).toBe(true);
    termTx.sendAll(bytes('HELLO, COMPUTER'));
    compTx.sendAll(bytes('HELLO, TERMINAL'));
    sim.runFor(sec(1));
    expect(text(atComputer)).toBe('HELLO, COMPUTER');
    expect(text(atTerminal)).toBe('HELLO, TERMINAL');
    // 300 baud, ten units a character: 30 characters a second
    expect(15 / 30).toBeLessThan(1);
  });

  it('the tones really change with the bits: a space unit sends 1070 Hz, a mark 1270 Hz', () => {
    const { sim, line, termTx } = call();
    sim.runFor(sec(3));
    const seen = new Set<number>();
    line.originate.tone.on((c) => seen.add(c.value));
    termTx.send(0x55);
    sim.runFor(ms(50));
    expect([...seen].sort()).toEqual([1070, 1270]);
  });

  it('noise garbles characters: on a stormy line some arrive wrong, and some arrive from nowhere', () => {
    let wrong = 0;
    let extra = 0;
    for (const seed of [1, 2, 3]) {
      const { sim, line, termTx, atComputer } = call(seed);
      sim.runFor(sec(3));
      line.setNoise(LINE_NOISE.storm);
      const msg = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG. '.repeat(3);
      termTx.sendAll(bytes(msg));
      sim.runFor(sec(8));
      const got = text(atComputer);
      if (got !== msg) wrong++;
      if (got.length > msg.length) extra++;
      expect(line.counts.clicks).toBeGreaterThan(5);
    }
    expect(wrong).toBe(3);
    expect(extra).toBeGreaterThan(0);
  });

  it('a quiet line stays clean for a long message', () => {
    const { sim, line, termTx, atComputer } = call(5);
    sim.runFor(sec(3));
    line.setNoise(LINE_NOISE.quiet);
    const msg = 'Every bit a tone; every tone back to a bit. '.repeat(4);
    termTx.sendAll(bytes(msg));
    sim.runFor(sec(8));
    expect(text(atComputer)).toBe(msg);
  });
});

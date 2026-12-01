/**
 * J1's board and programs, headless: each chip's adding machine adds from the
 * keys to the display, and each message printer prints on the Teletype (the
 * 4004's and 8008's timing every unit of the line themselves).
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { createBoard, type Board } from './board';
import { KEY_CLEAR, KEY_EQUALS, KEY_PLUS, programFor, type Chip } from './programs';
import { I4004 } from '../../systems/cpu/machines/i4004';

const CODE: Record<string, number> = { '+': KEY_PLUS, '=': KEY_EQUALS, C: KEY_CLEAR };

function press(sim: Sim, b: Board, keys: string): void {
  let t = sim.now + ms(50);
  for (const k of keys) {
    const code = CODE[k] ?? Number(k);
    sim.at(t, () => b.keypad.press(code, true));
    sim.at(t + ms(120), () => b.keypad.press(code, false));
    t += ms(300);
  }
}

function calculator(chip: Chip) {
  const sim = new Sim();
  const b = createBoard(sim, chip);
  const asm = b.load(programFor(chip, 'calculator'));
  expect(asm.errors).toEqual([]);
  b.reset();
  b.runner.run();
  return { sim, b, asm };
}

describe('J1 board: the adding machines', () => {
  for (const chip of ['4004', '8008', '8080'] as Chip[]) {
    it(`${chip}: 1234 + 5678 = 6912, and a carry through every digit`, () => {
      const { sim, b } = calculator(chip);
      sim.runFor(ms(200));
      expect(b.display.text().trim()).toBe('0');
      press(sim, b, '1234');
      sim.runFor(sec(1.5));
      expect(b.display.text().trim()).toBe('1234');
      press(sim, b, '+5678=');
      sim.runFor(sec(2.5));
      expect(b.display.value()).toBe(6912);
      press(sim, b, '99999999+1=');
      sim.runFor(sec(4));
      expect(b.display.text()).toBe('       0'); // eight digits: the carry out of the top is lost
      press(sim, b, '1971+1974+55=');
      sim.runFor(sec(5));
      expect(b.display.value()).toBe(4000);
      press(sim, b, '12C');
      sim.runFor(sec(1.5));
      expect(b.display.value()).toBe(0);
    });
  }
});

describe('J1 board: the message printers', () => {
  const put = (b: Board, text: string) => {
    const p = b.program!;
    const codes = [...text].map((c) => c.charCodeAt(0));
    if (b.chip === '4004') {
      const cpu = b.cpu as I4004;
      codes.forEach((c, i) => {
        cpu.ram.write(p.messageAt! + i * 2, c >> 4);
        cpu.ram.write(p.messageAt! + i * 2 + 1, c & 15);
      });
    } else {
      const mem = (b.cpu as { memory: { write(a: number, v: number): void } }).memory;
      codes.forEach((c, i) => mem.write(p.messageAt! + i, c));
      mem.write(p.messageAt! + codes.length, 0);
    }
  };
  for (const chip of ['4004', '8008', '8080'] as Chip[]) {
    it(`${chip}: prints HELLO WORLD on the Teletype`, () => {
      const sim = new Sim();
      const b = createBoard(sim, chip);
      expect(b.load(programFor(chip, 'message')).errors).toEqual([]);
      put(b, 'HELLO WORLD');
      b.reset();
      b.runner.run();
      sim.runFor(sec(2.5));
      expect(b.tty.paperText().trim()).toBe('HELLO WORLD');
      b.dispose();
    });
  }
  it('the 4004 times each unit of the line within 1% of 110 baud', () => {
    const sim = new Sim();
    const b = createBoard(sim, '4004');
    b.load(programFor('4004', 'message'));
    put(b, 'U');
    const edges: number[] = [];
    b.tty.line.toTerminal.on((c) => edges.push(c.t));
    b.reset();
    b.runner.run();
    sim.runFor(sec(0.6));
    // 'U' (55H): 1010101 0 low bit first, so the line changes every unit through the character
    const unit = 1e6 / 110;
    const gaps = edges.slice(1).map((t, i) => t - edges[i]);
    const inU = gaps.filter((g) => g < unit * 1.5);
    expect(inU.length).toBeGreaterThan(6);
    for (const g of inU) expect(Math.abs(g - unit) / unit).toBeLessThan(0.01);
  });
});

/**
 * A3b's Done-when list, headless:
 *  - typing fills a page left to right, line by line, with return doing both motions
 *  - the keyboard on A5, A7 and I1 is this same part (see also src/stations/a5/a5.test.ts)
 * plus: two typebars struck close together tangle (neighbours in the basket
 * more easily than bars across it); capitals only; the adapter round-trips;
 * auto-carry picks up mid-message; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { minutes, ms, sec } from '../../core/time';
import { Keyboard, layout } from '../../parts/keyboard';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { TELEGRAM } from './missions';
import { asTyped, type TypewriterModel } from './model';

const mount = (message: string, params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as TypewriterModel };
};

describe('A3b · typing fills a page left to right, line by line, with return doing both motions', () => {
  it('the typist fills lines left to right and the treadle starts each new line', () => {
    const text = 'Four score and seven years ago our fathers brought forth on this continent a new nation, conceived in liberty, and dedicated to the proposition that all men are created equal.';
    const b = mount(text);
    const strikes: { line: number; column: number; t: number }[] = [];
    b.m.carriage.events.on((e) => {
      if (e.kind === 'strike') strikes.push({ line: e.line, column: e.column, t: e.t });
    });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
    // left to right along each line, and line after line down the page
    for (let i = 1; i < strikes.length; i++) {
      const a = strikes[i - 1];
      const c = strikes[i];
      if (c.line === a.line) expect(c.column, `strike ${i}`).toBeGreaterThan(a.column);
      else {
        expect(c.line).toBe(a.line + 1);
        expect(c.column).toBeLessThan(a.column);
      }
    }
    const typed = b.m.carriage.lines().filter(Boolean);
    expect(typed.length).toBeGreaterThanOrEqual(3);
    for (const line of typed) expect(line.length).toBeLessThanOrEqual(b.m.carriage.spec.columns);
    expect(typed.join(' ')).toBe(asTyped(text));
  });

  it('the return is two motions: the platen turns a line first, then the carriage comes back', () => {
    const b = mount('ABC');
    for (const ch of 'ABC') {
      b.m.typeChar(ch);
      b.sim.runFor(ms(300));
    }
    const kinds: { kind: string; t: number; column: number; line: number }[] = [];
    b.m.carriage.events.on((e) => kinds.push({ kind: e.kind, t: e.t, column: e.column, line: e.line }));
    const before = { line: b.m.carriage.line, x: b.m.carriage.position() };
    b.m.pressTreadle();
    // first only the paper moves
    b.sim.runFor(ms(100));
    expect(b.m.carriage.feed.at()).toBeGreaterThan(before.line);
    expect(b.m.carriage.position()).toBeCloseTo(before.x);
    b.sim.runFor(sec(1));
    expect(kinds.map((k) => k.kind)).toEqual(['feed', 'return']);
    expect(kinds[1].t - kinds[0].t).toBe(b.m.carriage.spec.feedUs);
    expect(b.m.carriage.line).toBe(1);
    expect(b.m.carriage.position()).toBeCloseTo(0);
    b.m.typeChar('D');
    b.sim.runFor(ms(300));
    expect(b.m.carriage.lines()).toEqual(['ABC', 'D']);
  });

  it('the bell rings near the end of the line', () => {
    const b = mount('X'.repeat(70));
    let bells = 0;
    b.m.carriage.events.on((e) => {
      if (e.kind === 'bell') bells++;
    });
    for (let i = 0; i < 60; i++) {
      b.m.typeChar('X');
      b.sim.runFor(ms(250));
    }
    expect(bells).toBe(1);
  });
});

describe('A3b · the keyboard is the carried part', () => {
  it('the typewriter’s keyboard is the library part, in the 1874 arrangement', () => {
    const b = mount('HELLO');
    expect(b.m.keyboard).toBeInstanceOf(Keyboard);
    expect(b.m.keyboard.partId).toBe('keyboard-qwerty');
    expect(b.m.keyboard.layout).toBe(layout('sholes-glidden-1874'));
  });

  it('the same part holds the Model 33’s and the VT100’s arrangements, QWERTY in each', () => {
    for (const id of ['model-33', 'vt100'] as const) {
      const l = layout(id);
      const letters = l.keys
        .filter((k) => /^[A-Z]$/.test(k.label))
        .map((k) => k.label)
        .join('');
      expect(letters.startsWith('QWERTYUIOP'), id).toBe(true);
    }
  });
});

describe('A3b · two typebars struck close together can tangle', () => {
  const strikePair = (a: string, c: string, gapMs: number, holdMs = 70) => {
    const b = mount('');
    b.m.keyboard.tap(a, ms(holdMs), 'hand');
    b.sim.runFor(ms(gapMs));
    b.m.keyboard.tap(c, ms(70), 'hand');
    b.sim.runFor(sec(1));
    return b;
  };

  it('neighbours in the basket (3 and 4) tangle at 40 ms; opposite bars (T and H) do not', () => {
    const near = strikePair('3', '4', 40);
    expect(near.m.basket.isJammed).toBe(true);
    const far = strikePair('T', 'H', 40, 30);
    expect(far.m.basket.isJammed).toBe(false);
    expect(far.m.carriage.lines()).toEqual(['TH']);
  });

  it('a letter struck before the last key has come up prints over it: the carriage steps as the key rises', () => {
    const rolled = strikePair('T', 'H', 40, 70); // T still held when H strikes
    expect(rolled.m.basket.isJammed).toBe(false);
    expect(rolled.m.carriage.lines()).toEqual(['H']);
  });

  it('a tangle prints nothing for the second key, but the carriage still steps; freeing the bars lets typing go on', () => {
    const b = strikePair('E', 'R', 10); // E and R: two bars apart
    expect(b.m.basket.isJammed).toBe(true);
    expect(b.m.carriage.column).toBe(2);
    expect(b.m.carriage.lines()[0].trim()).toBe('E');
    b.m.keyboard.tap('S', ms(70), 'hand');
    b.sim.runFor(sec(1));
    expect(b.m.carriage.lines()[0].trim()).toBe('E'); // nothing more prints until the bars are freed
    expect(b.m.clearJam()).toBe(true);
    b.sim.runFor(sec(1));
    b.m.keyboard.tap('T', ms(70), 'hand');
    b.sim.runFor(sec(1));
    expect(b.m.carriage.lines()[0]).toMatch(/^E {2}T$/);
  });
});

describe('A3b · capitals only, and the message', () => {
  it('types capitals, I for 1 and O for 0, and leaves out signs it has no key for', () => {
    expect(asTyped('Meet me at 10 o’clock, room 21!')).toBe('MEET ME AT IO OCLOCK, ROOM 2I');
    const b = mount('Meet me at 10.');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.m.carriage.lines(0).join(' ')).toBe('MEET ME AT IO.');
  });

  it('the adapter round-trips text through the keys', () => {
    const b = mount('x');
    const a = b.model.adapter;
    expect(a.decode(a.encode('What hath God wrought?'))).toBe('WHAT HATH GOD WROUGHT?');
    expect(a.does.write).toBe('machine');
    expect(a.does.carry).toBe('person');
  });

  it('auto-carry types the message, and a messenger boy delivers the page', () => {
    const b = mount('SEE YOU MONDAY');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.sent).toBe(14);
    expect(b.m.page.fate).toBe('delivered');
    expect(b.message.received).toBe('SEE YOU MONDAY');
    expect(b.message.trail.some((t) => t.station === 'a3b' && t.step === 'write' && t.by === 'machine')).toBe(true);
    expect(b.message.trail.some((t) => t.station === 'a3b' && t.step === 'deliver' && t.by === 'person')).toBe(true);
  });

  it('auto-carry picks up mid-message on a shared thread', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = mountHeadless(station, { thread });
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => (thread.current?.sent ?? 0) >= 5, { maxTime: minutes(2) });
    expect(thread.current!.sent).toBe(5);
    first.dispose();
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe('H');
    second.model.adapter.carry!();
    second.sim.runToIdle();
    expect(thread.current!.sent).toBe(21);
    expect((second.model as TypewriterModel).carriage.lines(0).join(' ')).toBe('HATH GOD WROUGHT');
  });

  it('a typing mistake spoils the copy; a fresh sheet starts it over', () => {
    const b = mount('ON MONDAY');
    for (const ch of 'ON MX') {
      b.m.typeChar(ch);
      b.sim.runFor(ms(300));
    }
    expect(b.m.copy().errors).toBe(1);
    b.m.newSheet();
    for (const ch of 'ON MONDAY') {
      b.m.typeChar(ch);
      b.sim.runFor(ms(300));
    }
    expect(b.m.pageIsClean()).toBe(true);
  });
});

describe('A3b · the mission', () => {
  it('can be finished with the machine as it was, and the wall shows numbers from the run', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('clean-copy');
    const m = b.model as TypewriterModel;
    expect(b.message.text).toBe(TELEGRAM);
    m.typeAll();
    b.sim.runUntilTrue(() => (run.check(), run.state.goals[1]), { maxTime: minutes(5) });
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: minutes(10) });
    expect(run.state.complete).toBe(true);
    b.sim.runToIdle();
    const wall = run.wallText('');
    expect(wall).toContain(`You typed ${TELEGRAM.split(' ').length} words in`);
    expect(wall).toMatch(/words a minute/);
    expect(wall).toMatch(/telegraph office/);
  });
});

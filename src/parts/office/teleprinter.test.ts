/** The office teleprinter, headless: a typist's keys as start-stop ITA2 characters on a line, printed at the far end. */
import { describe, expect, it } from 'vitest';
import { encodeIta2 } from '../../codes';
import { charTime, FORMATS } from '../../core/serial';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { WireRecorder } from '../../core/wire';
import { ThreadStore } from '../../thread/store';
import { TeleprinterLine, type TeleprinterLineOptions } from './index';

const WORDS: TeleprinterLineOptions = {
  typist: { perKey: ms(200), settle: sec(1.5) },
  operator: 'the far operator',
  pronoun: 'his',
  sender: 'the far office’s teleprinter',
  printer: 'the teleprinter at the desk',
};

function circuit(text: string, opts: Partial<TeleprinterLineOptions> = {}) {
  const sim = new Sim();
  const thread = new ThreadStore(null);
  thread.write(text);
  const courier = thread.courier('d5', null, () => sim.now);
  const tp = new TeleprinterLine(sim, courier, { ...WORDS, ...opts });
  return { sim, thread, courier, tp };
}

describe('the office teleprinter line', () => {
  it('types a key every 0.2 s after settling, each a start-stop character at 45.45 baud; the far end prints it in capitals', () => {
    const { sim, thread, courier, tp } = circuit('Hi there');
    const starts: number[] = [];
    tp.tx.started.on((c) => starts.push(c.t));
    const printed: string[] = [];
    tp.printed.on((ch) => printed.push(ch));
    let doneAt = -1;
    tp.done.on(() => (doneAt = sim.now));
    tp.send();
    expect(tp.typing).toBe(true);
    sim.runToIdle();
    expect(tp.text).toBe('HI THERE');
    expect(printed.join('')).toBe('HI THERE');
    expect(thread.current!.received).toBe('HI THERE');
    expect(courier.allSent).toBe(true);
    // the letters shift and H go together on the first key; then a key every 0.2 s, each character as soon as the line is free
    const ct = charTime(FORMATS.teleprinter60wpm);
    expect(ct).toBeLessThan(ms(200));
    expect(starts).toHaveLength(encodeIta2('Hi there').length);
    expect(starts[0]).toBe(sec(1.5));
    expect(starts[1]).toBeCloseTo(sec(1.5) + ct, 3);
    // the line takes 163 ms a character, the typist 200 ms a key: the queue drains, and the last goes as it is struck
    expect(starts[starts.length - 1]).toBe(sec(1.5) + 7 * ms(200));
    expect(doneAt).toBe(sec(1.5) + 8 * ms(200));
    expect(tp.typing).toBe(false);
    expect(tp.busy).toBe(false);
  });

  it('records the station’s own words on the trail, and a deliver entry when the printing is the delivery', () => {
    const { sim, thread, tp } = circuit('OK', { deliver: 'printed on the roll at the desk', carried: (n) => `${n} combinations on the line`, lineName: 'the leased line' });
    tp.send();
    sim.runToIdle();
    const trail = Object.fromEntries(thread.current!.trail.map((t) => [t.step, `${t.who} | ${t.form}`]));
    expect(trail.encode).toBe(`the far office’s teleprinter, from its keys | ${encodeIta2('OK').map((u) => u.code).join(' ')}`);
    expect(trail.send).toBe('the far office’s teleprinter | start-stop characters at 45.45 baud');
    expect(trail.carry).toBe('the leased line | 3 combinations on the line');
    expect(trail.decode).toBe('the teleprinter at the desk | OK');
    expect(trail.deliver).toBe('the teleprinter at the desk | printed on the roll at the desk');
    expect(tp.line.name).toBe('the leased line');
  });

  it('a character ITA2 has no combination for sends nothing and goes out with the one before it', () => {
    const { sim, thread, tp } = circuit('A;B');
    const sentAt: number[] = [];
    let sent = 0;
    sim.onEvent((e) => {
      if (thread.current!.sent !== sent) {
        for (let k = sent; k < thread.current!.sent; k++) sentAt.push(e.t);
        sent = thread.current!.sent;
      }
    });
    tp.send();
    sim.runToIdle();
    expect(tp.form).toBe('11111 11000 (nothing) 10011');
    expect(sentAt[0]).toBe(sentAt[1]); // 'A' and ';' went out together
    expect(sentAt[2]).toBeGreaterThan(sentAt[1]);
    expect(tp.text).toBe('AB');
  });

  it('the next n characters only, and the rest on the next send', () => {
    const { sim, courier, tp } = circuit('ABCDE');
    tp.send(2);
    sim.runToIdle();
    expect(tp.text).toBe('AB');
    expect(courier.peek()).toBe('C');
    tp.send();
    sim.runToIdle();
    expect(tp.text).toBe('ABCDE');
  });

  it('with quietUs, a start unit after a quiet line is a telegram coming in; without it, nothing is watched', () => {
    const { sim, tp } = circuit('ONE TWO', { quietUs: sec(1) });
    const incoming: number[] = [];
    tp.incoming.on((t) => incoming.push(t));
    tp.send(3);
    sim.runToIdle();
    sim.runFor(sec(2));
    tp.send();
    sim.runToIdle();
    expect(tp.calls).toBe(2);
    expect(incoming).toHaveLength(2);
    expect(incoming[0]).toBe(sec(1.5));
    expect(incoming[1] - incoming[0]).toBeGreaterThan(sec(3));
    const quiet = circuit('ONE', {});
    quiet.tp.send();
    quiet.sim.runToIdle();
    expect(quiet.tp.calls).toBe(0);
  });

  it('puts the line on the Wire lens, each printed character marked under it unless the station says not', () => {
    const marked = circuit('HI', { wire: { label: 'Teleprinter line' } });
    const w = new WireRecorder(marked.sim);
    marked.tp.bindWire(w);
    marked.tp.send();
    marked.sim.runToIdle();
    expect(w.tracks[0].def.label).toBe('Teleprinter line');
    expect(w.tracks[0].marks.filter((m) => m.layer === 1).map((m) => m.text)).toEqual(['LTRS', 'H', 'I']);
    const plain = circuit('HI', { wire: { label: 'Teleprinter line (your telegram going on)', letters: false } });
    const w2 = new WireRecorder(plain.sim);
    plain.tp.bindWire(w2);
    plain.tp.send();
    plain.sim.runToIdle();
    expect(w2.tracks[0].def.label).toBe('Teleprinter line (your telegram going on)');
    expect(w2.tracks[0].marks).toHaveLength(0);
  });

  it('stop(): the operator stops typing; what is already on the line still prints', () => {
    const { sim, tp } = circuit('ABCDEFGH');
    tp.send();
    sim.runFor(sec(1.5) + ms(250));
    tp.stop();
    expect(tp.typing).toBe(false);
    sim.runToIdle();
    expect(tp.text).toBe('AB');
  });

  it('the US Teletype variant through the code options', () => {
    const { sim, tp } = circuit('A"B', { code: { variant: 'us-tty' } });
    tp.send();
    sim.runToIdle();
    expect(tp.text).toBe('A"B');
  });
});

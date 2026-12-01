/**
 * The teleprinter line's trail in the station's own words (K-7, for D7's
 * Teletype from Aberdeen): `carrier` names the line on the carry entry when
 * its signal has another name; `encoded` and `decoded` shape the encode and
 * decode forms. Left out, each is as before.
 */
import { describe, expect, it } from 'vitest';
import { encodeIta2 } from '../../codes';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { ThreadStore } from '../../thread/store';
import { TeleprinterLine, type TeleprinterLineOptions } from './index';

const WORDS: TeleprinterLineOptions = {
  typist: { perKey: ms(200), settle: sec(1.5) },
  operator: 'the operator at Aberdeen',
  pronoun: 'his',
  sender: 'the Teletype at Aberdeen',
  printer: 'the Teletype at the Moore School',
};

function run(text: string, opts: Partial<TeleprinterLineOptions> = {}) {
  const sim = new Sim();
  const thread = new ThreadStore(null);
  thread.write(text);
  const courier = thread.courier('d7', null, () => sim.now);
  const tp = new TeleprinterLine(sim, courier, { ...WORDS, ...opts });
  tp.send();
  sim.runToIdle();
  const trail = Object.fromEntries(thread.current!.trail.map((t) => [t.step, `${t.who} | ${t.form}`]));
  return { tp, trail };
}

describe('the teleprinter line’s trail, in the station’s words', () => {
  it('carrier: the carry entry names the line its own way, while the signal keeps its name', () => {
    const { tp, trail } = run('OK', {
      lineName: 'the Teletype line from Aberdeen',
      carrier: 'the Teletype line, Aberdeen to Philadelphia',
      carried: () => 'five-unit combinations on the line',
    });
    expect(tp.line.name).toBe('the Teletype line from Aberdeen');
    expect(trail.carry).toBe('the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line');
    // without it, the carry entry is the line's name, as before
    expect(run('OK', { lineName: 'the leased line' }).trail.carry).toBe('the leased line | 3 five-unit combinations');
    expect(run('OK').trail.carry).toBe('the teleprinter line | 3 five-unit combinations');
  });

  it('encoded and decoded: the forms are shaped from all the combinations sent and all the text printed', () => {
    const last = (n: number) => (s: string) => (s.length > n ? `…${s.slice(-n)}` : s);
    const text = 'WHAT HATH GOD WROUGHT';
    const { tp, trail } = run(text, { encoded: last(20), decoded: last(8) });
    const form = encodeIta2(text)
      .map((u) => u.code)
      .join(' ');
    expect(tp.form).toBe(form);
    expect(trail.encode).toBe(`the Teletype at Aberdeen, from its keys | …${form.slice(-20)}`);
    expect(tp.text).toBe(text);
    expect(trail.decode).toBe(`the Teletype at the Moore School | …${text.slice(-8)}`);
    // without them, the whole form and the whole text
    const plain = run(text).trail;
    expect(plain.encode).toBe(`the Teletype at Aberdeen, from its keys | ${form}`);
    expect(plain.decode).toBe(`the Teletype at the Moore School | ${text}`);
  });
});

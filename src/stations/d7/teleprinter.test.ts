/**
 * D7's Teletype line from Aberdeen, timed: the operator at the Ballistic
 * Research Laboratory types the question, each key's start-stop character
 * (the US Teletype variant of ITA2, 45.45 baud) goes down the line, the
 * Teletype at the Moore School prints it, a messenger brings the sheet and the
 * programmers read it. Pinned to the exact microseconds of the station's own
 * TeletypeLine before it moved onto the shared teleprinter line in
 * src/parts/office (K-7): the same line edges, the same steps of the message,
 * the same typist's and station's events, the same trail (its long forms cut
 * to their last characters, as the station cut them), at the same times. (The
 * fingerprints are FNV-1a over every edge, every step of the message and every
 * event.)
 */
import { describe, expect, it } from 'vitest';
import { minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D7Model } from './model';

/** FNV-1a, 32 bits: a short fingerprint of a long trace. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function trace(b: ReturnType<typeof mountHeadless>, maxChars?: number) {
  const m = b.model as D7Model;
  const edges: string[] = [];
  m.teletype.line.on((c) => edges.push(`${c.t}:${c.value ? 1 : 0}`));
  const progress: string[] = [];
  const events: string[] = [];
  let sent = b.message.sent;
  let got = b.message.received;
  b.sim.onEvent((e) => {
    if (b.message.sent !== sent) progress.push(`${e.t}:sent ${(sent = b.message.sent)}`);
    if (b.message.received !== got) progress.push(`${e.t}:got ${(got = b.message.received)}`);
    if (e.label && /operator|Teletype|characters print|messenger|programmers read/.test(e.label)) events.push(`${e.t}:${e.label}`);
  });
  b.model.adapter.carry!(maxChars ? { maxChars } : undefined);
  // the question typed and printed, the messenger's walk and the programmers' reading
  b.sim.runFor(minutes(12));
  const trail = b.message.trail
    .filter((t) => t.station === 'd7' && ['encode', 'send', 'carry', 'decode', 'deliver', 'understand'].includes(t.step))
    .map((t) => `${t.step} | ${t.who} | ${t.form}`);
  return {
    edges: edges.length,
    firstEdges: edges.slice(0, 3),
    lastEdge: edges[edges.length - 1],
    edgesHash: fnv(edges.join(',')),
    progress: progress.length,
    lastProgress: progress[progress.length - 1],
    progressHash: fnv(progress.join(',')),
    events: events.length,
    firstEvents: events.slice(0, 2),
    lastEvent: events[events.length - 1],
    eventsHash: fnv(events.join(',')),
    text: m.teletype.text,
    typing: m.teletype.typing,
    busy: m.teletype.busy,
    trail,
  };
}

describe('D7 · the Teletype line from Aberdeen keeps its timing', () => {
  it('a whole question, with a figures shift and a sign the Teletype lacks', () => {
    const b = mountHeadless(station, { message: 'Arriving Thursday 4.15 PM; meet me' });
    expect(trace(b)).toEqual({
      edges: 146,
      firstEdges: ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'],
      lastEdge: '8354345.434543488:1',
      edgesHash: 'cb854f2a',
      progress: 68,
      lastProgress: '8385588.558855919:sent 34',
      progressHash: '34a739f3',
      events: 38,
      firstEvents: ['1500000:the operator at Aberdeen types A', '1700000:the operator at Aberdeen types r'],
      lastEvent: '488800000:the programmers read the question',
      eventsHash: 'edfe395b',
      text: 'ARRIVING THURSDAY 4.15 PM; MEET ME',
      typing: false,
      busy: false,
      trail: [
        'decode | the Teletype at the Moore School | ARRIVING THURSDAY 4.15 PM; MEET ME',
        'encode | the Teletype at Aberdeen, from its keys | … 11011 01010 00111 11101 00001 00100 11111 01101 00111 11011 01111 00100 11111 00111 10000 10000 00001 00100 00111 10000',
        'send | the Teletype at Aberdeen | start-stop characters at 45.45 baud',
        'carry | the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line',
        'deliver | a messenger from the Teletype room | the Teletype sheet, to the ENIAC room',
        'understand | the programmers | ARRIVING THURSDAY 4.15 PM; MEET ME',
      ],
    });
  });

  it('a question longer than the trail shows: the forms keep their last characters', () => {
    const b = mountHeadless(station, {
      message: 'A new firing table is needed: the squares of the whole numbers from 1 to 100, for shell type 7, by Friday.',
    });
    expect(trace(b)).toEqual({
      edges: 472,
      firstEdges: ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'],
      lastEdge: '22729262.92629263:1',
      edgesHash: '7b8cd335',
      progress: 212,
      lastProgress: '22826512.65126513:sent 106',
      progressHash: '237e4f23',
      events: 110,
      firstEvents: ['1500000:the operator at Aberdeen types A', '1700000:the operator at Aberdeen types a space'],
      lastEvent: '503200000:the programmers read the question',
      eventsHash: 'fd96f1d2',
      text: 'A NEW FIRING TABLE IS NEEDED: THE SQUARES OF THE WHOLE NUMBERS FROM 1 TO 100, FOR SHELL TYPE 7, BY FRIDAY.',
      typing: false,
      busy: false,
      trail: [
        'decode | the Teletype at the Moore School | …ED: THE SQUARES OF THE WHOLE NUMBERS FROM 1 TO 100, FOR SHELL TYPE 7, BY FRIDAY.',
        'encode | the Teletype at Aberdeen, from its keys | … 10101 01101 10000 00100 11011 11100 00110 00100 11111 10011 10101 00100 10110 01010 01100 10010 11000 10101 11011 00111',
        'send | the Teletype at Aberdeen | start-stop characters at 45.45 baud',
        'carry | the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line',
        'deliver | a messenger from the Teletype room | the Teletype sheet, to the ENIAC room',
        'understand | the programmers | A NEW FIRING TABLE IS NEEDED: THE SQUARES OF THE WHOLE NUMBERS FROM 1 TO 100, FOR SHELL TYPE 7, BY FRIDAY.',
      ],
    });
  });

  it('half the question on one visit, the rest on a second', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    expect(trace(mountHeadless(station, { thread }), 7)).toEqual({
      edges: 28,
      firstEdges: ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'],
      lastEdge: '2832013.2013201313:1',
      edgesHash: '266d9332',
      progress: 14,
      lastProgress: '2863256.3256325624:sent 7',
      progressHash: '075f0107',
      events: 8,
      firstEvents: ['1500000:the operator at Aberdeen types W', '1700000:the operator at Aberdeen types h'],
      lastEvent: '2900000:the operator at Aberdeen lifts his hands',
      eventsHash: 'd43c418f',
      text: 'WHAT HA',
      typing: false,
      busy: false,
      trail: [
        'decode | the Teletype at the Moore School | WHAT HA',
        'encode | the Teletype at Aberdeen, from its keys | 11111 11001 00101 11000 00001 00100 00101 11000',
        'send | the Teletype at Aberdeen | start-stop characters at 45.45 baud',
        'carry | the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line',
      ],
    });
    expect(trace(mountHeadless(station, { thread }))).toEqual({
      edges: 54,
      firstEdges: ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'],
      lastEdge: '4210011.00110011:1',
      edgesHash: 'dca9bd0b',
      progress: 28,
      lastProgress: '4263256.325632564:sent 21',
      progressHash: '1f9b275c',
      events: 17,
      firstEvents: ['1500000:the operator at Aberdeen types t', '1700000:the operator at Aberdeen types h'],
      lastEvent: '484300000:the programmers read the question',
      eventsHash: '6a6a7e99',
      text: 'TH GOD WROUGHT',
      typing: false,
      busy: false,
      trail: [
        'decode | the Teletype at the Moore School | WHAT HA',
        'encode | the Teletype at Aberdeen, from its keys | 11111 11001 00101 11000 00001 00100 00101 11000',
        'send | the Teletype at Aberdeen | start-stop characters at 45.45 baud',
        'carry | the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line',
        'decode | the Teletype at the Moore School | TH GOD WROUGHT',
        'encode | the Teletype at Aberdeen, from its keys | 11111 00001 00101 00100 01011 00011 10010 00100 11001 01010 00011 11100 01011 00101 00001',
        'send | the Teletype at Aberdeen | start-stop characters at 45.45 baud',
        'carry | the Teletype line, Aberdeen to Philadelphia | five-unit combinations on the line',
        'deliver | a messenger from the Teletype room | the Teletype sheet, to the ENIAC room',
        'understand | the programmers | TH GOD WROUGHT',
      ],
    });
  });
});

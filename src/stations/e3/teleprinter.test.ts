/**
 * E3's teleprinter line, timed: the far office's operator types the
 * telegram, each key's start-stop character goes down the line, the
 * teleprinter at your friend's desk prints it, and the line watcher pulses
 * once for the telegram (the flags it is wired to come on). Pinned to the
 * exact microseconds of the station's own TelegramLine before it moved onto
 * the shared teleprinter line in src/parts/office (K-7): the same line edges,
 * the same steps of the message, the same typist's and station's events, the
 * same trail, at the same times. (The fingerprints are FNV-1a over every edge,
 * every step of the message and every event.)
 */
import { describe, expect, it } from 'vitest';
import { minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { E3Model } from './model';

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
  const m = b.model as E3Model;
  const edges: string[] = [];
  m.line.line.on((c) => edges.push(`${c.t}:${c.value ? 1 : 0}`));
  const progress: string[] = [];
  const events: string[] = [];
  let sent = b.message.sent;
  let got = b.message.received;
  b.sim.onEvent((e) => {
    if (b.message.sent !== sent) progress.push(`${e.t}:sent ${(sent = b.message.sent)}`);
    if (b.message.received !== got) progress.push(`${e.t}:got ${(got = b.message.received)}`);
    if (e.label && /operator|teleprinter|telegram|characters print|friend/.test(e.label)) events.push(`${e.t}:${e.label}`);
  });
  const incoming: number[] = [];
  m.line.incoming.on((t) => incoming.push(t));
  b.model.adapter.carry!(maxChars ? { maxChars } : undefined);
  // the telegram, then your friend's half hour away and the reading
  b.sim.runFor(minutes(40));
  const trail = b.message.trail
    .filter((t) => t.station === 'e3' && ['encode', 'send', 'carry', 'decode', 'deliver', 'hold', 'understand'].includes(t.step))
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
    incoming,
    calls: m.line.calls,
    text: m.line.text,
    form: m.line.form,
    trail,
  };
}

describe('E3 · the teleprinter line keeps its timing', () => {
  it('a whole telegram, with a figures shift and a sign the teleprinter lacks', () => {
    const b = mountHeadless(station, { message: 'Arriving Thursday 4.15 PM; meet me' });
    expect(trace(b)).toEqual({
      edges: 138,
      firstEdges: ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'],
      lastEdge: '8232013.201320134:1',
      edgesHash: '172ef39c',
      progress: 66,
      lastProgress: '8263256.325632566:sent 34',
      progressHash: '12de8428',
      events: 38,
      firstEvents: ['1500000:the far operator types A', '1550000:the lamps, as the telegram comes in'],
      lastEvent: '1813500000:your friend has read the telegram and presses READ',
      eventsHash: '56f657b9',
      incoming: [1500000],
      calls: 1,
      text: 'ARRIVING THURSDAY 4.15 PM MEET ME',
      form: '11111 11000 01010 01010 01100 01111 01100 00110 01011 00100 00001 00101 11100 01010 10100 10010 11000 10101 00100 11011 01010 00111 11101 00001 00100 11111 01101 00111 (nothing) 00100 00111 10000 10000 00001 00100 00111 10000',
      trail: [
        'decode | the teleprinter at your friend’s desk | ARRIVING THURSDAY 4.15 PM MEET ME',
        'deliver | the teleprinter at your friend’s desk | printed on the roll at your friend’s desk',
        'encode | the far office’s teleprinter, from its keys | 11111 11000 01010 01010 01100 01111 01100 00110 01011 00100 00001 00101 11100 01010 10100 10010 11000 10101 00100 11011 01010 00111 11101 00001 00100 11111 01101 00111 (nothing) 00100 00111 10000 10000 00001 00100 00111 10000',
        'send | the far office’s teleprinter | start-stop characters at 45.45 baud',
        'carry | the teleprinter line | 37 five-unit combinations on the line',
        'hold | three flip-flops: a relay, two triodes, two transistors | 1 bit, “a telegram is waiting”, held in relays, tubes, transistors (the text waits on the roll)',
        'understand | your friend | ARRIVING THURSDAY 4.15 PM MEET ME',
      ],
    });
  });

  it('half a telegram here, the rest on a second visit (the line quiet in between)', () => {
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
      events: 9,
      firstEvents: ['1500000:the far operator types W', '1550000:the lamps, as the telegram comes in'],
      lastEvent: '2900000:the far operator lifts her hands',
      eventsHash: '18997b27',
      incoming: [1500000],
      calls: 1,
      text: 'WHAT HA',
      form: '11111 11001 00101 11000 00001 00100 00101 11000',
      trail: [
        'decode | the teleprinter at your friend’s desk | WHAT HA',
        'deliver | the teleprinter at your friend’s desk | printed on the roll at your friend’s desk',
        'encode | the far office’s teleprinter, from its keys | 11111 11001 00101 11000 00001 00100 00101 11000',
        'send | the far office’s teleprinter | start-stop characters at 45.45 baud',
        'carry | the teleprinter line | 8 five-unit combinations on the line',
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
      events: 18,
      firstEvents: ['1500000:the far operator types t', '1550000:the lamps, as the telegram comes in'],
      lastEvent: '1808233333.3333333:your friend has read the telegram and presses READ',
      eventsHash: 'a9879f56',
      incoming: [1500000],
      calls: 1,
      text: 'TH GOD WROUGHT',
      form: '11111 00001 00101 00100 01011 00011 10010 00100 11001 01010 00011 11100 01011 00101 00001',
      trail: [
        'decode | the teleprinter at your friend’s desk | WHAT HA',
        'deliver | the teleprinter at your friend’s desk | printed on the roll at your friend’s desk',
        'encode | the far office’s teleprinter, from its keys | 11111 11001 00101 11000 00001 00100 00101 11000',
        'send | the far office’s teleprinter | start-stop characters at 45.45 baud',
        'carry | the teleprinter line | 8 five-unit combinations on the line',
        'decode | the teleprinter at your friend’s desk | TH GOD WROUGHT',
        'deliver | the teleprinter at your friend’s desk | printed on the roll at your friend’s desk',
        'encode | the far office’s teleprinter, from its keys | 11111 00001 00101 00100 01011 00011 10010 00100 11001 01010 00011 11100 01011 00101 00001',
        'send | the far office’s teleprinter | start-stop characters at 45.45 baud',
        'carry | the teleprinter line | 15 five-unit combinations on the line',
        'hold | three flip-flops: a relay, two triodes, two transistors | 1 bit, “a telegram is waiting”, held in relays, tubes, transistors (the text waits on the roll)',
        'understand | your friend | TH GOD WROUGHT',
      ],
    });
  });
});

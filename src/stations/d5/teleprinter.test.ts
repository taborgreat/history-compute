/**
 * D5's teleprinter line, timed: the far office's operator types, each key's
 * start-stop character goes down the line, the teleprinter at your friend's
 * desk prints it, and the line watcher pulses once for the telegram. Pinned to
 * the exact microseconds of the station's own TeleprinterLine before it moved
 * onto the shared one in src/parts/office (K-3): the same line edges, the same
 * events, the same trail, at the same times. (The fingerprints are FNV-1a over
 * every edge, every step of the message and every typist's event.)
 */
import { describe, expect, it } from 'vitest';
import { minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D5Model } from './model';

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
  const m = b.model as D5Model;
  const edges: string[] = [];
  m.line.line.on((c) => edges.push(`${c.t}:${c.value ? 1 : 0}`));
  const progress: string[] = [];
  const events: string[] = [];
  let sent = b.message.sent;
  let got = b.message.received;
  b.sim.onEvent((e) => {
    if (b.message.sent !== sent) progress.push(`${e.t}:sent ${(sent = b.message.sent)}`);
    if (b.message.received !== got) progress.push(`${e.t}:got ${(got = b.message.received)}`);
    if (e.label && /operator|teleprinter/.test(e.label)) events.push(`${e.t}:${e.label}`);
  });
  const incoming: number[] = [];
  m.line.incoming.on((t) => incoming.push(t));
  b.model.adapter.carry!(maxChars ? { maxChars } : undefined);
  b.sim.runFor(minutes(3));
  const trail = b.message.trail.filter((t) => t.station === 'd5' && ['encode', 'send', 'carry', 'decode', 'deliver'].includes(t.step)).map((t) => `${t.step} | ${t.who} | ${t.form}`);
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

const FAR = 'the far office’s teleprinter';
const DESK = 'the teleprinter at your friend’s desk';
const FIRST_EDGES = ['1500000:0', '1522002.200220022:1', '1663256.3256325626:0'];

describe('D5 · the teleprinter line keeps its timing', () => {
  it('a whole telegram, with a figures shift and a sign the teleprinter lacks', () => {
    const b = mountHeadless(station, { message: 'Arriving Thursday 4.15 PM; meet me' });
    const form =
      '11111 11000 01010 01010 01100 01111 01100 00110 01011 00100 00001 00101 11100 01010 10100 10010 11000 10101 00100 11011 01010 00111 11101 00001 00100 11111 01101 00111 (nothing) 00100 00111 10000 10000 00001 00100 00111 10000';
    expect(trace(b)).toEqual({
      edges: 138,
      firstEdges: FIRST_EDGES,
      lastEdge: '8232013.201320134:1',
      edgesHash: '172ef39c',
      progress: 66,
      lastProgress: '8263256.325632566:sent 34',
      progressHash: '12de8428',
      events: 35,
      firstEvents: ['1500000:the far operator types A', '1700000:the far operator types r'],
      lastEvent: '8300000:the far operator lifts his hands',
      eventsHash: 'b753f50a',
      incoming: [1500000],
      calls: 1,
      text: 'ARRIVING THURSDAY 4.15 PM MEET ME',
      form,
      trail: [
        `decode | ${DESK} | ARRIVING THURSDAY 4.15 PM MEET ME`,
        `deliver | ${DESK} | printed on the roll at your friend’s desk`,
        `encode | ${FAR}, from its keys | ${form}`,
        `send | ${FAR} | start-stop characters at 45.45 baud`,
        'carry | the teleprinter line | 37 five-unit combinations on the line',
      ],
    });
  });

  it('half a telegram here, the rest on a second visit (the line quiet in between)', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const a = trace(mountHeadless(station, { thread }), 7);
    const formA = '11111 11001 00101 11000 00001 00100 00101 11000';
    const firstTrail = [
      `decode | ${DESK} | WHAT HA`,
      `deliver | ${DESK} | printed on the roll at your friend’s desk`,
      `encode | ${FAR}, from its keys | ${formA}`,
      `send | ${FAR} | start-stop characters at 45.45 baud`,
      'carry | the teleprinter line | 8 five-unit combinations on the line',
    ];
    expect(a).toEqual({
      edges: 28,
      firstEdges: FIRST_EDGES,
      lastEdge: '2832013.2013201313:1',
      edgesHash: '266d9332',
      progress: 14,
      lastProgress: '2863256.3256325624:sent 7',
      progressHash: '075f0107',
      events: 8,
      firstEvents: ['1500000:the far operator types W', '1700000:the far operator types h'],
      lastEvent: '2900000:the far operator lifts his hands',
      eventsHash: '35ee1107',
      incoming: [1500000],
      calls: 1,
      text: 'WHAT HA',
      form: formA,
      trail: firstTrail,
    });
    const b = trace(mountHeadless(station, { thread }));
    const formB = '11111 00001 00101 00100 01011 00011 10010 00100 11001 01010 00011 11100 01011 00101 00001';
    expect(b).toEqual({
      edges: 54,
      firstEdges: FIRST_EDGES,
      lastEdge: '4210011.00110011:1',
      edgesHash: 'dca9bd0b',
      progress: 28,
      lastProgress: '4263256.325632564:sent 21',
      progressHash: '1f9b275c',
      events: 15,
      firstEvents: ['1500000:the far operator types t', '1700000:the far operator types h'],
      lastEvent: '4300000:the far operator lifts his hands',
      eventsHash: '97a034e0',
      incoming: [1500000],
      calls: 1,
      text: 'TH GOD WROUGHT',
      form: formB,
      trail: [
        ...firstTrail,
        `decode | ${DESK} | TH GOD WROUGHT`,
        `deliver | ${DESK} | printed on the roll at your friend’s desk`,
        `encode | ${FAR}, from its keys | ${formB}`,
        `send | ${FAR} | start-stop characters at 45.45 baud`,
        'carry | the teleprinter line | 15 five-unit combinations on the line',
      ],
    });
  });
});

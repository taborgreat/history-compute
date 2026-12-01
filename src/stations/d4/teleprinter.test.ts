/**
 * D4's office teleprinter, timed: once the day is tallied the teleprinter
 * operator types your telegram, each key's start-stop character goes down the
 * line and the far office's teleprinter prints it. Pinned to the exact
 * microseconds of the station's own TeleprinterSender before it moved onto the
 * shared teleprinter line in src/parts/office (K-3): the same line edges, the
 * same events, the same trail, at the same times. (The fingerprints are FNV-1a
 * over every edge, every step of the message and every typist's event.)
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D4Model } from './model';

/** FNV-1a, 32 bits: a short fingerprint of a long trace. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Tally the day first (the office sends only after it), then trace the teleprinter from the moment it is asked to send. */
function trace(b: ReturnType<typeof mountHeadless>, maxChars?: number) {
  const m = b.model as D4Model;
  if (m.office.phase !== 'tallied' && m.office.phase !== 'sent') {
    m.runTally();
    b.sim.runUntilTrue(() => m.office.phase === 'tallied', { maxTime: hours(2), maxEvents: 3_000_000 });
  }
  const t0 = b.sim.now;
  const edges: string[] = [];
  m.sender.line.on((c) => edges.push(`${c.t - t0}:${c.value ? 1 : 0}`));
  const progress: string[] = [];
  const events: string[] = [];
  let sent = b.message.sent;
  let got = b.message.received;
  b.sim.onEvent((e) => {
    if (b.message.sent !== sent) progress.push(`${e.t - t0}:sent ${(sent = b.message.sent)}`);
    if (b.message.received !== got) progress.push(`${e.t - t0}:got ${(got = b.message.received)}`);
    if (e.label && /teleprinter/.test(e.label)) events.push(`${e.t - t0}:${e.label}`);
  });
  b.model.adapter.carry!(maxChars ? { maxChars } : undefined);
  b.sim.runFor(minutes(3));
  const trail = b.message.trail.filter((t) => t.station === 'd4' && ['encode', 'send', 'carry', 'decode'].includes(t.step)).map((t) => `${t.step} | ${t.who} | ${t.form}`);
  return {
    phase: m.office.phase,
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
    form: m.sender.form,
    trail,
  };
}

const OFFICE = 'the office teleprinter';
const FAR = 'the far office’s teleprinter';
const FIRST_EDGES = ['2000000:0', '2022002.2002200186:1', '2163256.3256325424:0'];

describe('D4 · the office teleprinter keeps its timing', () => {
  it('a whole telegram, with a figures shift and a sign the teleprinter lacks', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'Arriving Thursday 4.15 PM; meet me' });
    const form =
      '11111 11000 01010 01010 01100 01111 01100 00110 01011 00100 00001 00101 11100 01010 10100 10010 11000 10101 00100 11011 01010 00111 11101 00001 00100 11111 01101 00111 (nothing) 00100 00111 10000 10000 00001 00100 00111 10000';
    expect(trace(b)).toEqual({
      phase: 'sent',
      edges: 138,
      firstEdges: FIRST_EDGES,
      lastEdge: '8732013.201320112:1',
      edgesHash: '8950b87c',
      progress: 66,
      lastProgress: '8763256.325632542:sent 34',
      progressHash: '14999497',
      events: 35,
      firstEvents: ['2000000:the teleprinter operator types A', '2200000:the teleprinter operator types r'],
      lastEvent: '8800000:the teleprinter operator lifts her hands',
      eventsHash: '0e0ad7b8',
      form,
      trail: [
        `decode | ${FAR} | ARRIVING THURSDAY 4.15 PM MEET ME`,
        `encode | ${OFFICE}, from its keys | ${form}`,
        `send | ${OFFICE} | start-stop characters at 45.45 baud`,
        'carry | the teleprinter line | 37 five-unit combinations',
      ],
    });
  });

  it('half a telegram on one visit, the rest on a second', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const a = trace(mountHeadless(station, { thread, version: 'v3' }), 7);
    const formA = '11111 11001 00101 11000 00001 00100 00101 11000';
    const firstTrail = [
      `decode | ${FAR} | WHAT HA`,
      `encode | ${OFFICE}, from its keys | ${formA}`,
      `send | ${OFFICE} | start-stop characters at 45.45 baud`,
      'carry | the teleprinter line | 8 five-unit combinations',
    ];
    expect(a).toEqual({
      phase: 'sent',
      edges: 28,
      firstEdges: FIRST_EDGES,
      lastEdge: '3332013.2013201118:1',
      edgesHash: '8e5f4f23',
      progress: 14,
      lastProgress: '3363256.3256325424:sent 7',
      progressHash: 'a051c04d',
      events: 8,
      firstEvents: ['2000000:the teleprinter operator types W', '2200000:the teleprinter operator types h'],
      lastEvent: '3400000:the teleprinter operator lifts her hands',
      eventsHash: 'a6d7488c',
      form: formA,
      trail: firstTrail,
    });
    const b = trace(mountHeadless(station, { thread, version: 'v3' }));
    const formB = '11111 00001 00101 00100 01011 00011 10010 00100 11001 01010 00011 11100 01011 00101 00001';
    expect(b).toEqual({
      phase: 'sent',
      edges: 54,
      firstEdges: FIRST_EDGES,
      lastEdge: '4710011.001100093:1',
      edgesHash: 'ddb29a85',
      progress: 28,
      lastProgress: '4763256.325632542:sent 21',
      progressHash: 'e69f0b90',
      events: 15,
      firstEvents: ['2000000:the teleprinter operator types t', '2200000:the teleprinter operator types h'],
      lastEvent: '4800000:the teleprinter operator lifts her hands',
      eventsHash: 'f5198732',
      form: formB,
      trail: [
        ...firstTrail,
        `decode | ${FAR} | TH GOD WROUGHT`,
        `encode | ${OFFICE}, from its keys | ${formB}`,
        `send | ${OFFICE} | start-stop characters at 45.45 baud`,
        'carry | the teleprinter line | 15 five-unit combinations',
      ],
    });
  });
});

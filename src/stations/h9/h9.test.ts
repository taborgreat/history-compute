/**
 * H9's Done-when list, headless, at both versions:
 *  - following a link does DNS, TCP and GET, and the raw text shows every CR LF
 *  - an edited page is fetched fresh by the other browser
 * and the message published and fetched, auto-carry from mid-message, and the mission.
 */
import { describe, expect, it } from 'vitest';
import { minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { H9Model } from './model';
import { FRIEND_PATH, FRIEND_URL, YOUR_PATH, YOUR_URL, messagePage } from './pages';

type B = ReturnType<typeof mountHeadless<H9Model>>;

/** The bench at rest: your friend's browser showing their own page. */
function ready(b: B) {
  b.sim.runUntilTrue(() => b.model.showing.url === FRIEND_URL && !b.model.busy, { within: minutes(2) });
  b.sim.runFor(sec(2));
}

/** Wait for your friend's browser to show a page and settle. */
function until(b: B, url: string, contains = '') {
  b.sim.runUntilTrue(() => b.model.showing.url === url && b.model.showing.text.includes(contains) && !b.model.busy, { within: minutes(2) });
}

const httpBytes = (b: B) => {
  const t = b.wire.byteLogs.find((x) => x.def.id === 'http')!;
  return t.events;
};

describe.each(['v1', 'v2'] as const)('H9 · the Web at %s: done when', (version) => {
  it('following a link does DNS, TCP and GET, and the raw text shows every CR LF', () => {
    const b = mountHeadless(station, { version });
    ready(b);
    const before = { dns: b.model.ws.inet.stub!.counts.queries, fetches: b.model.fetches.length, bytes: httpBytes(b).length, t: b.sim.now };
    // friend.html has one link: back to the server's first page
    b.model.follow(1);
    until(b, 'http://info.cern.ch/Welcome.html', 'World Wide Web');
    // DNS: the resolver asked the site's name server again (it keeps no cache of its own)
    expect(b.model.ws.inet.stub!.counts.queries).toBeGreaterThan(before.dns);
    const f = b.model.fetches.find((x, i) => i >= before.fetches && x.path === '/Welcome.html')!;
    expect(f.looked).toBe(true);
    // TCP: a handshake with port 80 (the Wire lens's segments start with SYN, SYN-ACK)
    const seq = b.wire.sequences.find((s) => s.def.id === 'http-segments')!;
    const after = seq.msgs.filter((m) => m.t0 >= before.t);
    expect(after[0].label).toBe('SYN');
    expect(after[1].label).toBe('SYN ACK');
    // GET, and every line of the request ends CR LF
    if (version === 'v1') expect(f.request).toBe('GET /Welcome.html\r\n');
    else {
      expect(f.request.startsWith('GET /Welcome.html HTTP/1.0\r\n')).toBe(true);
      expect(f.request.endsWith('\r\n\r\n')).toBe(true);
      for (const line of f.request.split('\n').slice(0, -1)) expect(line.endsWith('\r'), JSON.stringify(line)).toBe(true);
      // the answer: a status line and headers, each ending CR LF, an empty line, then the page
      const head = f.response.slice(0, f.response.indexOf('\r\n\r\n') + 4);
      expect(head.startsWith('HTTP/1.0 200 OK\r\n')).toBe(true);
      for (const line of head.split('\n').slice(0, -1)) expect(line.endsWith('\r'), JSON.stringify(line)).toBe(true);
    }
    // the Wire lens's raw text has those very bytes, CR (13) then LF (10)
    const tx = httpBytes(b)
      .slice(before.bytes)
      .filter((e) => e.dir === 'tx')
      .map((e) => e.byte);
    const crlfs = tx.reduce((n, x, i) => n + (x === 13 && tx[i + 1] === 10 ? 1 : 0), 0);
    expect(crlfs).toBe(version === 'v1' ? 1 : 6);
    // and the segments carry it as text, CR LF shown
    expect(after.some((m) => m.label.includes(version === 'v1' ? 'GET /Welcome.html␍␊' : 'GET /Welcome.html HTTP/1.0␍␊'))).toBe(true);
    b.dispose();
  });

  it('an edited page is fetched fresh by the other browser', () => {
    const b = mountHeadless(station, { version });
    ready(b);
    b.model.editPage(YOUR_PATH, messagePage('The first version.', false));
    b.model.open(YOUR_URL);
    until(b, YOUR_URL, 'The first version.');
    // you change your page on the server; your friend's browser asks again and gets the new one
    b.model.editPage(YOUR_PATH, messagePage('The second version, edited.', false));
    const n = b.model.fetches.length;
    b.model.reload();
    until(b, YOUR_URL, 'The second version, edited.');
    expect(b.model.showing.text).not.toContain('The first version.');
    expect(b.model.fetches.length).toBeGreaterThan(n);
    expect(b.model.fetches[b.model.fetches.length - (version === 'v1' ? 1 : 1)].response).toContain('The second version, edited.');
    b.dispose();
  });
});

describe('H9 · the message', () => {
  it.each(['v1', 'v2'] as const)('%s: auto-carry publishes the message as a page; your friend fetches it by its URL and reads it', (version) => {
    const b = mountHeadless(station, { version, message: 'Meet me at noon & bring the map.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.station === 'h9' && t.step === 'understand'), { within: minutes(5) });
    expect(b.message.sent).toBe(Array.from('Meet me at noon & bring the map.').length);
    expect(b.message.received).toBe('Meet me at noon & bring the map.');
    // on the server's disk it is HTML: the & written as &amp;
    expect(b.model.page(YOUR_PATH)).toContain('Meet me at noon &amp; bring the map.');
    expect(b.model.showing.url).toBe(YOUR_URL);
    const steps = new Set(b.message.trail.filter((t) => t.station === 'h9').map((t) => t.step));
    for (const s of ['write', 'encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps.has(s as never), s).toBe(true);
    b.dispose();
  });

  it('picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { thread, version: 'v2' });
    a.model.adapter.carry!({ maxChars: 4 });
    a.sim.runUntilTrue(() => a.message.received.length >= 4, { within: minutes(5) });
    expect(a.message.sent).toBe(4);
    a.dispose();
    const b = mountHeadless(station, { thread, version: 'v1' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.sent >= 21 && b.message.trail.filter((t) => t.step === 'decode').length >= 2, { within: minutes(5) });
    expect(b.message.received.replace(/\s+/g, ' ')).toBe('WHAT HATH GOD WROUGHT');
    b.dispose();
  });

  it('the mission: your page with the message and the link; your friend fetches it; the wall counts the requests', () => {
    const b = mountHeadless(station, { version: 'v2', mission: 'publish-message', message: 'See you at the lab.' });
    const run = b.mission('publish-message');
    ready(b);
    b.model.editPage(YOUR_PATH, '<TITLE>Mine</TITLE><H1>Hello</H1><P>See you at the lab.<P>See <A HREF="friend.html">my friend</A>.');
    b.model.open(YOUR_URL);
    until(b, YOUR_URL, 'See you at the lab.');
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: b.model });
    expect(wall).toMatch(/requests? by HTTP\/1\.0/);
    expect(b.model.page(FRIEND_PATH)).toContain('Your friend');
    b.dispose();
  });
});

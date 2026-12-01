/**
 * H9 · The Web (CERN 1989–1991; Mosaic 1993), headless.
 *
 *   your friend's site                       the Internet                 CERN, Geneva
 *   ws (a Unix workstation) ─┐                                       ┌─ info.cern.ch (the black cube: httpd)
 *   the site's name server ──┼─ gw ══ 56k ══ backbones ══ T1 ══ gw ──┼─ CERN's name server
 *                            │          │                   │
 *                            │   C.NYSER.NET (a root)   NS1.CH (CH.)
 *
 * You put your message up once, as a page on the cube's disk; the server
 * (httpd) gives it to whoever asks. Your friend's browser asks by its URL:
 * the name info.cern.ch is looked up by DNS (H8's resolver: the site's name
 * server asks a root, then CH.'s server, then CERN's), a TCP connection is
 * opened to port 80 (H4, H7), one GET goes out as lines of text ending CR
 * LF, and the page comes back and is drawn.
 *
 * v1 (1991): HTTP/0.9, text and links; your friend uses the line-mode
 * browser `www` on a VT100. v2 (1993): HTTP/1.0 with status lines and
 * headers, pictures in the page, a graphical browser on the workstation's
 * screen.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { Network } from '../../systems/net';
import { describeDns, NameServer, parseHints, parseMasterFile, traceDns, type StubEvent } from '../../systems/net/dns';
import { ipText, Udp, type TcpConnection, type TcpEvent } from '../../systems/net/tcpip';
import { GlassTerminal, GlassTypist, glassFormat } from '../../systems/terminal/glass';
import { TerminalLine } from '../../systems/terminal/line';
import { UnixSystem } from '../../systems/unix';
import { bsdEdition, Desk, decodeEntities, escapeHtml, parseHtml, parseUrl, UnixInet, urlText, webPackage, type SockEvent } from '../../systems/unix/net';
import { browserMain, installWindowCall } from './browser';
import { DOCROOT, emptyPage, FRIEND_PATH, FRIEND_URL, FRIEND_XBM, friendPage, LETTER_XBM, messagePage, welcomePage, YOUR_PATH, YOUR_URL } from './pages';
import { BrowserWindow } from './window';
import { buildWorld, CERN_ZONE, CH_ZONE, CUBE, ERAS, NAMED_CA, NAMES, RESOLV_CONF, ROOT_ZONE, SERVER_HOSTS, WORKSTATION, WS_HOSTS, type Era, type H9Version, type World } from './world';

export type { H9Version } from './world';

export interface WebHost {
  unix: UnixSystem;
  inet: UnixInet;
}

/** One request and its answer, as the lenses and missions see them. */
export interface Fetch {
  n: number;
  /** The path asked for. */
  path: string;
  request: string;
  response: string;
  t0: Time;
  t1: Time | null;
  /** The name server was asked for the address first. */
  looked: boolean;
}

export interface H9Model extends StationModel {
  readonly version: H9Version;
  readonly era: Era;
  readonly world: World;
  readonly server: WebHost;
  readonly ws: WebHost;
  /** v1: your friend's VT100 and the person at it. */
  readonly vt: GlassTerminal | null;
  readonly typist: GlassTypist | null;
  readonly desk: Desk | null;
  /** v2: the graphical browser's window. */
  readonly win: BrowserWindow | null;
  readonly named: NameServer;
  readonly nameServers: { root: NameServer; ch: NameServer; cern: NameServer };
  /** A page on the server, as it is on the disk now. */
  page(path: string): string;
  /** Write a page on the server (you, editing it): the next fetch gets it. */
  editPage(path: string, html: string): void;
  /** Your friend fetches a URL (types it), follows link n (1-based), goes back, or reloads. */
  open(url: string): void;
  follow(n: number): void;
  back(): void;
  reload(): void;
  /** What your friend's browser shows now: the page's address and its words. */
  readonly showing: { url: string; text: string };
  /** Every page your friend's browser has shown. */
  readonly seen: { url: string; text: string; t: Time }[];
  readonly fetches: Fetch[];
  /** Your friend's browser is fetching or drawing. */
  readonly busy: boolean;
  readonly changed: Emitter<void>;
}

const DOES: Record<Step, Doer> = {
  write: 'person', // you write your page
  encode: 'person', // you mark it up in HTML: <H1>, <P>, <A HREF>
  send: 'machine', // the server (httpd) sends the page to whoever asks
  carry: 'machine', // TCP segments in IP datagrams, across the Internet
  route: 'machine', // DNS turns the name into an address; gateways route the datagrams
  hold: 'machine', // the page waits on the server's disk
  deliver: 'machine', // the browser reads the page off its socket
  decode: 'machine', // the browser draws the HTML as a page
  understand: 'person', // your friend reads it
  reply: 'none',
};

/** What a browser shows for some HTML text: its entities read, its runs of spaces one space. */
export function shownText(html: string): string {
  return decodeEntities(html).replace(/\s+/g, ' ').trim();
}
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

export function createWeb(ctx: ModelContext): H9Model {
  const { sim, courier, wire, paper } = ctx;
  const version: H9Version = ctx.version === 'v1' ? 'v1' : 'v2';
  const era = ERAS[version];
  sim.calendar = era.calendar;
  sim.clockStart = era.clockStart;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
  };

  // ---- the internet and its name servers --------------------------------------------------------------------------------------------
  const net = new Network(sim, 'the Internet');
  const world = buildWorld(net);
  for (const n of world.nodes) n.describe = describeDns;
  const zone = (text: string, origin: string) => parseMasterFile(text, origin).zone;
  const rootUdp = new Udp(world.root);
  const chUdp = new Udp(world.ch);
  const cernUdp = new Udp(world.cern.ns);
  const siteUdp = new Udp(world.site.ns);
  const nameServers = {
    root: new NameServer(rootUdp, { name: NAMES.root.name, zones: [zone(ROOT_ZONE, '')], delay: ms(2) }),
    ch: new NameServer(chUdp, { name: NAMES.ch.name, zones: [zone(CH_ZONE, 'CH')], delay: ms(2) }),
    cern: new NameServer(cernUdp, { name: NAMES.cernNs.name, zones: [zone(CERN_ZONE, 'CERN.CH')], delay: ms(2) }),
  };
  const named = new NameServer(siteUdp, { name: NAMES.siteNs.name, recursive: true, hints: parseHints(NAMED_CA), delay: ms(2) });

  // ---- the two Unix machines --------------------------------------------------------------------------------------------------------
  // the bench keeps Geneva's time (Middle European Time, summer time in August and late April)
  const edition = bsdEdition(version === 'v1' ? 'Unix (4.3BSD-based), 1991' : 'Unix (4.3BSD-based), 1993', era.calendar.year, era.calendar, { tz: { std: 'MET', dst: 'MET DST', west: -1 } });
  const profile = 'PATH=:/usr/ucb:/bin:/usr/bin:/usr/local/bin\nPS1=\'ws$ \'\nTERM=vt100\nexport TERM\n';
  const cube = new UnixSystem(sim, {
    hostname: 'info',
    edition,
    machine: CUBE,
    users: [{ name: 'you', uid: 100 }],
    lines: 1,
    motd: '',
  });
  const serverInet = new UnixInet(cube, { node: world.cern.server, hosts: SERVER_HOSTS, sendspace: 4096, recvspace: 4096 });
  cube.install(webPackage());
  const fsS = cube.fs;
  fsS.writeFile(`${DOCROOT}/Welcome.html`, welcomePage(), { mode: 0o644, uid: 100 });
  fsS.writeFile(`${DOCROOT}${FRIEND_PATH}`, friendPage(era.images), { mode: 0o644, uid: 100 });
  fsS.writeFile(`${DOCROOT}${YOUR_PATH}`, emptyPage(), { mode: 0o644, uid: 100 });
  if (era.images) {
    fsS.writeFile(`${DOCROOT}/letter.xbm`, LETTER_XBM(), { mode: 0o644, uid: 100 });
    fsS.writeFile(`${DOCROOT}/friend.xbm`, FRIEND_XBM(), { mode: 0o644, uid: 100 });
  }
  serverInet.start([`httpd -v ${era.http}`]);
  const server: WebHost = { unix: cube, inet: serverInet };

  const wsUnix = new UnixSystem(sim, {
    hostname: 'ws',
    edition,
    machine: WORKSTATION,
    users: [
      { name: 'friend', uid: 101, files: { '.profile': profile } },
      { name: 'you', uid: 100, files: { '.profile': profile } },
    ],
    lines: 1,
    motd: '',
  });
  const wsInet = new UnixInet(wsUnix, { node: world.site.ws, hosts: WS_HOSTS, resolvConf: RESOLV_CONF, sendspace: 4096, recvspace: 4096 });
  wsUnix.install(webPackage());
  const ws: WebHost = { unix: wsUnix, inet: wsInet };

  let vt: GlassTerminal | null = null;
  let typist: GlassTypist | null = null;
  let desk: Desk | null = null;
  let win: BrowserWindow | null = null;
  if (version === 'v1') {
    // your friend's VT100, and the line-mode browser on it
    vt = new GlassTerminal(sim, { kind: 'vt100', name: 'ws tty00', line: new TerminalLine(sim, glassFormat(9600), 'ws tty00') });
    wsUnix.attach(0, vt.port);
    typist = new GlassTypist(sim, vt, { cps: 6 });
    desk = new Desk(sim, { unix: wsUnix, typist });
    desk.run([{ kind: 'line', text: 'friend' }, { kind: 'line', text: `www ${FRIEND_URL}` }]);
  } else {
    // the graphical browser on the workstation's own screen, already open on your friend's page
    win = new BrowserWindow();
    installWindowCall(wsUnix.kernel, win);
    const w = win;
    wsUnix.install({ programs: [{ name: 'browse', main: browserMain(w), text: 240_000, data: 40_000, bss: 60_000 }], placements: [{ path: '/usr/local/bin/browse', program: 'browse' }] });
    later(ms(300), () => wsUnix.kernel.spawn('/usr/local/bin/browse', ['browse', FRIEND_URL], { uid: 101, ppid: 1 }), 'your friend opens the browser');
  }

  // ---- what your friend sees -------------------------------------------------------------------------------------------------------------
  const seen: { url: string; text: string; t: Time }[] = [];
  let showing = { url: '', text: '' };
  let wwwOut = '';
  let wwwUrl = '';
  const shownNow = (url: string, text: string) => {
    showing = { url, text };
    seen.push({ url, text, t: sim.now });
    if (seen.length > 50) seen.splice(0, seen.length - 40);
    decoded(url, text);
    changed.emit();
  };
  if (win) offs.push(win.shown.on(({ url, text }) => shownNow(url, text)), win.changed.on(() => changed.emit()));
  else {
    // the line-mode browser writes the page to the terminal: what it printed after each fetch is the page as shown
    offs.push(
      wsUnix.tty(0).wrote.on(({ p, data }) => {
        if (p.name !== 'www') return;
        wwwOut += data;
        if (/(Back, Home, List, Go, Quit, or Help: )$/.test(wwwOut)) {
          const text = squash(wwwOut.replace(/(RETURN for more, )?(1(-\d+)?, )?Back, Home, List, Go, Quit, or Help: $/, '').replace(/\[\d+\]/g, ''));
          if (wwwUrl) shownNow(wwwUrl, text);
          wwwOut = '';
        }
      }),
    );
  }

  // ---- requests and answers: the Wire lens's raw text, the fetch records --------------------------------------------------------------
  const fetches: Fetch[] = [];
  let lookedSince = false;
  const browserProg = (e: SockEvent) => e.prog === 'www' || e.prog === 'browse';
  const httpBytes = wire.bytes({ id: 'http', label: 'HTTP: everything the browser wrote (tx) and read (rx), byte for byte: ␍␊ is CR LF' });
  offs.push(
    wsInet.events.on((e) => {
      if (!browserProg(e)) return;
      if (e.call === 'connect' && e.result === 'SYN sent: sleeping until the handshake is done') {
        fetches.push({ n: fetches.length + 1, path: '', request: '', response: '', t0: sim.now, t1: null, looked: lookedSince });
        lookedSince = false;
      }
      const f = fetches[fetches.length - 1];
      if (e.call === 'write' && e.data) {
        httpBytes.push(e.data, 'tx');
        if (f) {
          f.request += e.data;
          f.path = /^GET (\S+)/.exec(f.request)?.[1] ?? f.path;
          if (version === 'v1') wwwUrl = `http://${NAMES.server.host}${f.path}`;
        }
      }
      if (e.call === 'read' && e.data) {
        httpBytes.push(e.data, 'rx');
        if (f) f.response += e.data;
        deliveredBytes(e.data);
      }
      if (e.call === 'read' && e.result === '0 (end of file)' && f && f.t1 === null) f.t1 = sim.now;
      paperSock(e);
      changed.emit();
    }),
    serverInet.events.on((e) => {
      if (e.prog === 'httpd' && e.call === 'write' && e.data) sentBytes(e.data);
    }),
  );
  // name lookups by the workstation's resolver
  const stubEvents = (e: StubEvent) => {
    if (e.what === 'send') lookedSince = true;
    paperDns(e);
    if (e.what === 'reply' && carrying) courier.record('route', 'machine', 'DNS, then the gateways', `${NAMES.server.name}: asked ${ipText(e.ns)}, the site’s name server; the datagrams then go gateway to gateway to ${NAMES.server.addr}`);
  };
  if (wsInet.stub) offs.push(wsInet.stub.events.on(stubEvents));

  // ---- Wire lens: DNS end to end; HTTP inside TCP segments ----------------------------------------------------------------------------
  wire.span = sec(1.2);
  const dnsLanes = [`your friend’s workstation (${NAMES.ws.addr})`, `the site’s name server (${NAMES.siteNs.addr})`, `${NAMES.root.name} (a root)`, `${NAMES.ch.name} (CH.)`, `${NAMES.cernNs.name} (CERN.CH.)`];
  const laneOfDns = new Map<number, string>([
    [world.site.ws.addresses[0], dnsLanes[0]],
    [world.site.ns.addresses[0], dnsLanes[1]],
    [world.root.addresses[0], dnsLanes[2]],
    [world.ch.addresses[0], dnsLanes[3]],
    [world.cern.ns.addresses[0], dnsLanes[4]],
  ]);
  const dnsTrack = wire.sequence({ id: 'dns', label: 'DNS: the name info.cern.ch looked up, question by question', lanes: dnsLanes });
  offs.push(traceDns([wsInet.udp, siteUdp, rootUdp, chUdp, cernUdp], dnsTrack, { lane: (a) => laneOfDns.get(a) ?? null }));
  const httpLanes = [`your friend’s browser (${NAMES.ws.addr})`, `${NAMES.server.host} (${NAMES.server.addr})`];
  const segTrack = wire.sequence({ id: 'http-segments', label: 'HTTP inside TCP segments: each segment with the text it carries', lanes: httpLanes });
  const inFlight = new Map<string, { t0: Time; label: string; from: string; to: string; detail: string }>();
  const segKey = (c: TcpConnection, e: TcpEvent, sender: 'ws' | 'server') => {
    const s = e.seg!;
    const [sp, dp] = sender === 'ws' ? [c.local.port, c.remote.port] : [c.local.port, c.remote.port];
    return `${sp}>${dp}:${s.seq}:${s.ack}:${s.data.length}:${s.flags.syn ? 'S' : ''}${s.flags.fin ? 'F' : ''}`;
  };
  const visible = (bytes: Uint8Array) => {
    let t = '';
    for (const b of bytes.slice(0, 60)) t += b === 13 ? '␍' : b === 10 ? '␊' : b < 32 || b > 126 ? '·' : String.fromCharCode(b);
    return t + (bytes.length > 60 ? '…' : '');
  };
  const segLabel = (e: TcpEvent) => {
    const s = e.seg!;
    if (s.data.length) return `${s.data.length} bytes: ${visible(s.data)}`;
    const f = [s.flags.syn && 'SYN', s.flags.fin && 'FIN', s.flags.rst && 'RST'].filter(Boolean).join(' ');
    return f ? `${f}${s.flags.ack ? ' ACK' : ''}` : 'ACK';
  };
  const trackTcp = (side: 'ws' | 'server') => (e: TcpEvent) => {
    if (!e.seg || (e.conn.local.port !== 80 && e.conn.remote.port !== 80)) return;
    const from = side === 'ws' ? httpLanes[0] : httpLanes[1];
    const to = side === 'ws' ? httpLanes[1] : httpLanes[0];
    if (e.what === 'send') {
      const k = segKey(e.conn, e, side);
      inFlight.set(k, { t0: e.t, label: segLabel(e), from, to, detail: `seq ${e.seg.seq} ack ${e.seg.ack} window ${e.seg.window}${e.seg.data.length ? ` · ${e.seg.data.length} bytes of HTTP` : ''}` });
    } else if (e.what === 'receive') {
      // the other side's send, keyed as the sender keyed it
      const s = e.seg;
      const k = `${s.srcPort}>${s.dstPort}:${s.seq}:${s.ack}:${s.data.length}:${s.flags.syn ? 'S' : ''}${s.flags.fin ? 'F' : ''}`;
      const m = inFlight.get(k);
      if (!m) return;
      inFlight.delete(k);
      segTrack.send({ t0: m.t0, t1: e.t, from: m.from, to: m.to, label: m.label, detail: m.detail });
    }
  };
  offs.push(wsInet.tcp.events.on(trackTcp('ws')), serverInet.tcp.events.on(trackTcp('server')));

  // ---- Paper lens: a fetch, step by step ------------------------------------------------------------------------------------------------
  paper.define('Fetching a page, step by step', [
    { key: 'step', label: 'Step', predict: false },
    { key: 'who', label: 'Who' },
    { key: 'what', label: 'Asked or sent', hint: 'the question to a name server, or the call the browser made' },
    { key: 'got', label: 'Got', hint: 'the answer, the descriptor, or the bytes' },
    { key: 'tcp', label: 'TCP', hint: 'the browser’s connection to port 80: SYN-SENT, ESTABLISHED, FIN-WAIT…' },
  ]);
  function paperDns(e: StubEvent) {
    if (e.what === 'send') paper.row({ step: 'DNS question', who: 'the resolver (in the browser’s gethostbyname)', what: `${e.query.questions[0]?.name ?? ''} A? to ${ipText(e.ns)}`, got: '', tcp: '' });
    else if (e.what === 'reply') {
      const a = e.reply.answers.filter((r) => r.type === 1).map((r) => String(r.data ?? '')).join(', ');
      paper.row({ step: 'DNS answer', who: 'the site’s name server', what: e.query.questions[0]?.name ?? '', got: a || `answers: ${e.reply.answers.length}`, tcp: '' });
    } else if (e.what === 'timeout') paper.row({ step: 'DNS: no answer yet', who: 'the resolver', what: `asked ${ipText(e.ns)}`, got: 'ask again', tcp: '' });
  }
  function paperSock(e: SockEvent) {
    if (e.call === 'read' && !e.data && e.result !== '0 (end of file)') return;
    const what =
      e.call === 'write' ? `write: ${(e.data ?? '').split('\n')[0].replace(/\r$/, '␍')}␊…` : e.call === 'read' ? 'read' : `${e.call}(${e.args})`;
    const got = e.call === 'read' ? (e.data ? `${e.data.length} bytes: ${(e.data.split('\n')[0] ?? '').slice(0, 40)}` : 'end of file: the server has closed') : e.result;
    paper.row({ step: e.call, who: `${e.pid} ${e.prog}`, what, got, tcp: e.sock?.tcpState ?? '' });
  }

  // ---- the message: published, then fetched ------------------------------------------------------------------------------------------------
  /** The part of the message this visit is carrying, as written into the page and as a browser shows it. */
  let carrying: { chars: string[]; html: string; shown: string; sent: boolean; delivered: boolean; decoded: boolean } | null = null;
  const startCarry = (chars: string[]) => {
    const text = chars.join('');
    // the words as a reader takes them in: a space at either end of this part still parts it from the words before and after
    const words = squash(text);
    const shown = words ? `${/^\s/.test(text) ? ' ' : ''}${words}${/\s$/.test(text) ? ' ' : ''}` : text ? ' ' : '';
    carrying = { chars, html: escapeHtml(text), shown, sent: false, delivered: false, decoded: false };
  };
  /** The server sends bytes: if they carry the message, it has gone out. */
  function sentBytes(data: string) {
    const c = carrying ?? manualCarry(data);
    if (!c || c.sent || !c.html || !data.includes(c.html)) return;
    c.sent = true;
    courier.advance(c.chars.length);
    courier.record('send', 'machine', `httpd on ${NAMES.server.host}`, `${era.http === '1.0' ? 'HTTP/1.0 200 OK, headers, then ' : ''}the page: …${c.html.slice(0, 40)}…`);
    courier.record('carry', 'machine', 'TCP segments in IP datagrams, across the Internet', `${NAMES.server.addr}.80 → ${NAMES.ws.addr}: through CERN’s gateway, the backbones, your friend’s site’s gateway`);
  }
  function deliveredBytes(data: string) {
    const c = carrying;
    if (!c || !c.sent || c.delivered || !data.includes(c.html.slice(0, Math.min(12, c.html.length)))) return;
    c.delivered = true;
    courier.record('deliver', 'machine', `your friend’s browser, reading its socket`, `read(…): ${data.length} bytes of the page`);
  }
  function decoded(url: string, text: string) {
    const c = carrying;
    if (!c || !c.sent || c.decoded || url !== YOUR_URL || !squash(text).includes(squash(c.shown))) return;
    c.decoded = true;
    courier.receive(c.shown);
    courier.record('decode', 'machine', version === 'v1' ? 'the line-mode browser, printing the page on the VT100' : 'the browser, drawing the page with its fonts', c.shown);
    later(ms(600 + 50 * Math.min(200, c.shown.length)), () => courier.record('understand', 'person', 'your friend, reading the page', c.shown), 'your friend reads the page');
    carrying = null;
  }
  /** Without auto-carry: the message is out when a page the server sends holds what is left of it. */
  function manualCarry(data: string) {
    if (courier.allSent) return null;
    const rest = Array.from(courier.remaining());
    if (!rest.length || !data.includes(escapeHtml(rest.join('')))) return null;
    startCarry(rest);
    courier.record('write', 'person', 'you, writing your page', rest.join(''));
    courier.record('encode', 'person', 'you, marking it up in HTML', `<P>${escapeHtml(rest.join('')).slice(0, 40)}…`);
    courier.record('hold', 'machine', `the server’s disk: ${DOCROOT}${YOUR_PATH}`, 'until someone asks for it');
    return carrying;
  }

  // ---- your friend's hands ----------------------------------------------------------------------------------------------------------------
  const page = (path: string) => fsS.readFile(`${DOCROOT}${path}`) ?? '';
  const editPage = (path: string, html: string) => {
    fsS.writeFile(`${DOCROOT}${path}`, html, { mode: 0o644, uid: 100 });
    changed.emit();
  };
  const wwwRunning = () => wsUnix.kernel.live.some((p) => p.name === 'www');
  const open = (url: string) => {
    if (desk) {
      if (wwwRunning()) desk.run([{ kind: 'line', text: `go ${url}` }]);
      else desk.run([{ kind: 'line', text: `www ${url}` }]);
    } else if (win) {
      // your friend clicks the address field and types the address
      const w = win;
      w.key('\b');
      w.typing = '';
      const chars = Array.from(url);
      chars.forEach((ch, i) => later(ms(400 + i * 160), () => w.key(ch), 'your friend types the address'));
      later(ms(400 + chars.length * 160 + 300), () => w.key('\r'), 'your friend presses RETURN');
    }
  };
  const follow = (n: number) => {
    if (desk) desk.run([{ kind: 'line', text: String(n) }]);
    else win?.post({ kind: 'follow', link: n - 1 });
  };
  const back = () => (desk ? desk.run([{ kind: 'line', text: 'back' }]) : win?.post({ kind: 'back' }));
  const reload = () => (desk ? desk.run([{ kind: 'line', text: 'reload' }]) : win?.post({ kind: 'reload' }));

  // ---- auto-carry: you write the page; your friend fetches it by its URL --------------------------------------------------------------------
  const carry = (maxChars?: number) => {
    if (courier.allSent) return;
    const rest = Array.from(courier.remaining());
    const chars = rest.slice(0, Math.min(maxChars ?? Infinity, rest.length));
    startCarry(chars);
    const text = chars.join('');
    // you type the page: about five characters a second, and a few seconds to save it
    const typing = sec(4) + ms(200) * Math.min(400, text.length + 40);
    courier.record('write', 'person', 'you, at the cube’s keyboard', text);
    later(
      typing,
      () => {
        editPage(YOUR_PATH, messagePage(text, era.images));
        courier.record('encode', 'person', 'you, marking it up in HTML', `<H1>A message for my friend</H1> <P>${escapeHtml(text).slice(0, 30)}… <A HREF="friend.html">`);
        courier.record('hold', 'machine', `the server’s disk: ${DOCROOT}${YOUR_PATH}`, 'until someone asks for it');
        // you tell your friend the address; they fetch it
        later(sec(2), () => open(YOUR_URL), 'your friend fetches your page');
      },
      'you write your page',
    );
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: version === 'v1' ? 'HTML in ASCII, fetched with HTTP/0.9 over TCP/IP' : 'HTML in ISO Latin-1, fetched with HTTP/1.0 over TCP/IP',
    encode: (text) =>
      Array.from(escapeHtml(text), (ch): Unit => {
        const c = ch.charCodeAt(0) & 0xff;
        return { char: ch, code: `0x${c.toString(16).padStart(2, '0')}`, kind: 'char' };
      }),
    decode: (units) => shownText(units.map((u) => String.fromCharCode(parseInt(u.code, 16))).join('')),
    carry: (opts) => carry(opts?.maxChars),
  };

  const state = (): Record<string, unknown> => ({
    version: era.label,
    'your page': `${YOUR_URL}: ${squash(parseHtml(page(YOUR_PATH)).blocks.map((b) => b.inlines.map((r) => (r.kind === 'text' ? r.text : r.alt)).join('')).join(' ')).slice(0, 80)}`,
    'your friend’s browser shows': showing.url || '—',
    'pages fetched': fetches.length,
    'last request': (fetches[fetches.length - 1]?.request.split('\r\n')[0] ?? '—').slice(0, 60),
    'names the site’s server keeps': named.resolver?.cache.entries().length ?? 0,
  });

  return {
    adapter,
    version,
    era,
    world,
    server,
    ws,
    vt,
    typist,
    desk,
    win,
    named,
    nameServers,
    page,
    editPage,
    open,
    follow,
    back,
    reload,
    get showing() {
      return showing;
    },
    seen,
    fetches,
    get busy() {
      return win ? win.busy : !!desk?.busy || wsUnix.kernel.live.some((p) => p.name === 'www' && p.fds.some((f) => f?.kind === 'socket'));
    },
    changed,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      desk?.stop();
      typist?.stop();
      for (const n of [nameServers.root, nameServers.ch, nameServers.cern, named]) n.dispose?.();
      wsInet.dispose();
      serverInet.dispose();
      wsUnix.dispose();
      cube.dispose();
      net.dispose();
      changed.clear();
    },
  };
}

export { YOUR_URL, FRIEND_URL, urlText, parseUrl };

/**
 * The graphical browser (v2, 1993): a program on your friend's workstation's
 * Unix. For each page it looks the host up (DNS, through the site's name
 * server), opens a TCP connection to port 80, sends an HTTP/1.0 GET with its
 * Accept lines, reads to the end, draws the page, then fetches each picture
 * the page names with a request of its own, and draws it in its place. Then
 * it waits for a click on a link, a button, or an address typed in.
 *
 * It draws straight into the window's bitmap (window.ts), as a program drew
 * into a workstation's mapped frame buffer, and waits for the person's
 * clicks with one system call (`win-event`) that the bench's workstation
 * provides in place of a window system's event queue.
 */
import { compute } from '../../systems/unix';
import type { Exec, Kernel, Program } from '../../systems/unix';
import { kcpu, ksleep } from '../../systems/unix';
import { fetchUrl, header, parseHtml, parseUrl, urlText, type HtmlDoc, type Url } from '../../systems/unix/net';
import type { BrowserWindow, WinEvent } from './window';
import { decodeXbm } from './xbm';

/** What the browser says it takes, and who it is (one Accept line a type, as browsers of 1993 sent them). */
export const BROWSER_HEADERS: [string, string][] = [
  ['Accept', 'text/html'],
  ['Accept', 'text/plain'],
  ['Accept', 'image/x-xbitmap'],
  ['User-Agent', 'browse/1.0'],
];

/** The workstation's event call: the next click or key in the window, sleeping until there is one. */
export function installWindowCall(k: Kernel, win: BrowserWindow): void {
  win.wake = () => k.wakeup(win.chan);
  k.defineSyscall('win-event', function* (kk) {
    yield kcpu(120);
    for (;;) {
      const e = win.take();
      if (e) return e;
      yield ksleep(win.chan, kk.pri.PZERO + 1, 'waiting for a click');
    }
  });
}

export function browserMain(win: BrowserWindow): (x: Exec) => Program {
  return function* browse(x: Exec): Program {
    yield* compute(80_000);
    const home = parseUrl(x.argv[1] ?? '') ?? parseUrl('http://info.cern.ch/');
    if (!home) return 1;
    const history: Url[] = [];
    let current: Url | null = null;

    const load = function* (url: Url, remember: boolean): Generator<import('../../systems/unix').Sys, boolean, unknown> {
      win.loading(urlText(url));
      const r = yield* fetchUrl(url, { version: '1.0', headers: BROWSER_HEADERS, step: (s) => win.setStatus(s.text) });
      if (!r.response) {
        win.setStatus(`Can't get ${urlText(url)}: ${r.error ?? 'nothing came back'}`);
        win.done();
        return false;
      }
      const type = header(r.response, 'content-type') ?? 'text/html';
      // parsing and laying out the page: the program's own computing (an estimate)
      yield* compute(20_000 + r.response.body.length * 60);
      const doc: HtmlDoc = /html/i.test(type) ? parseHtml(r.response.body) : { title: urlText(url), blocks: [{ kind: 'pre', inlines: [{ kind: 'text', text: r.response.body, link: null, style: 'fixed' }], depth: 0, anchors: [] }], links: [], images: [], isindex: false };
      if (remember && current) history.push(current);
      current = url;
      win.show(urlText(url), doc);
      yield* compute(30_000 + doc.blocks.length * 4000);
      // each picture: a request of its own
      const done = new Set<string>();
      for (const img of doc.images) {
        if (done.has(img.src)) continue;
        done.add(img.src);
        const u = parseUrl(img.src, url);
        if (!u) continue;
        const ri = yield* fetchUrl(u, { version: '1.0', headers: BROWSER_HEADERS, step: (s) => win.setStatus(s.text) });
        const pic = ri.response && ri.response.status === 200 ? decodeXbm(ri.response.body) : null;
        yield* compute(10_000 + (ri.response?.body.length ?? 0) * 25);
        if (pic) win.setImage(img.src, pic);
      }
      win.setStatus(`Done: ${urlText(url)}`);
      win.done();
      return true;
    };

    yield* load(home, false);
    for (;;) {
      const e = (yield { sys: 'win-event' }) as WinEvent | number;
      if (typeof e === 'number') continue;
      if (e.kind === 'follow') {
        const l = win.doc?.links[e.link];
        const to = l && current ? parseUrl(l.href, current) : null;
        if (to) yield* load(to, true);
      } else if (e.kind === 'open') {
        const to = parseUrl(e.url, current);
        if (to) yield* load(to, true);
        else win.setStatus(`Not an address: ${e.url}`);
      } else if (e.kind === 'back') {
        const prev = history.pop();
        if (prev) yield* load(prev, false);
        else win.setStatus('This is the first page.');
      } else if (e.kind === 'home') {
        yield* load(home, true);
      } else if (e.kind === 'reload' && current) {
        yield* load(current, false);
      }
    }
  };
}

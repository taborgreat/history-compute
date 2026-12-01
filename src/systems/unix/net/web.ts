/**
 * The Web's two programs on a Unix machine (1990–93), written here in
 * TypeScript:
 *
 *   /usr/local/etc/httpd   a server: one process per request (as CERN's httpd forked), the
 *                          document from a directory of files, answered the 0.9 way or 1.0's
 *       httpd [-v 0.9|1.0] [-r /usr/local/www] [-p 80]
 *       -v 0.9  a 1991 server: whatever the request says, the document alone comes back
 *       -v 1.0  (1993) a request with a version gets a status line and headers; one without, 0.9's answer
 *   /usr/local/bin/www     a line-mode browser for any terminal (the kind Nicola Pellow wrote at
 *                          CERN in 1990–91, which most people met first, often by telnet to
 *                          info.cern.ch): the page as text, each link's number in brackets after it;
 *                          type a number to follow it
 *       www [-v 0.9|1.0] [URL]       (default: $WWW_HOME)
 *       commands: a link's number, Back, Home, List (the links' addresses), Go URL, Reload, Quit, Help;
 *       RETURN shows the rest of a long page
 *
 * The bench's own designs: the prompt's words, the list and help texts, and
 * the error pages are not CERN's.
 */
import { STARTUP } from '../bin/cmds';
import { close, compute, eprint, open, print, read, readFile, seek, stat, time, write } from '../libc';
import type { Exec, Gen, NativeProgram, Program } from '../program';
import { sys } from '../program';
import type { UnixPackage } from '../system';
import { contentType, fetchUrl, httpDate, parseRequestHead, responseText, type HttpVersion } from './http';
import { escapeHtml, lineModeText, parseHtml, type HtmlDoc } from './html';
import { accept, bind, getpeername, listen, socket, writeAll } from './libnet';
import { detach } from './programs';
import { parseUrl, urlText, type Url } from './url';

// ---- httpd ----------------------------------------------------------------------------------------------------------------------------

interface HttpdConfig {
  version: HttpVersion;
  root: string;
  port: number;
  log: string;
}

function httpdConfig(argv: string[]): HttpdConfig {
  const c: HttpdConfig = { version: '1.0', root: '/usr/local/www', port: 80, log: '/usr/adm/httpd.log' };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-v') c.version = argv[++i] === '0.9' ? '0.9' : '1.0';
    else if (a === '-r') c.root = argv[++i] ?? c.root;
    else if (a === '-p') c.port = Number(argv[++i]) || 80;
    else if (a === '-l') c.log = argv[++i] ?? c.log;
  }
  return c;
}

export function* httpd(x: Exec): Program {
  yield sys.signal(1, 'ignore');
  yield sys.signal(2, 'ignore');
  yield* compute(STARTUP);
  const cfg = httpdConfig(x.argv);
  const s = yield* socket();
  if (s < 0) return 1;
  if ((yield* bind(s, 0, cfg.port)) < 0) {
    yield* eprint(`httpd: can't bind to port ${cfg.port}\n`);
    return 1;
  }
  yield* listen(s, 5);
  for (;;) {
    const c = yield* accept(s);
    if (c < 0) continue;
    yield* detach(function* (): Program {
      yield sys.close(s);
      return yield* serve(c, cfg);
    });
    yield sys.close(c);
  }
}

function errorPage(status: number, path: string): string {
  const what = status === 404 ? `The document ${escapeHtml(path)} is not on this server.` : status === 501 ? 'This server only fetches documents (GET).' : 'The request could not be read.';
  return `<TITLE>Error ${status}</TITLE>\n<H1>Error ${status}</H1>\n${what}\n`;
}

/** One request: read it, find the file, answer, close (the close ends a 0.9 document). */
function* serve(c: number, cfg: HttpdConfig): Gen<number> {
  let got = '';
  let head: ReturnType<typeof parseRequestHead> = null;
  while (!head && got.length < 8192) {
    const d = yield* read(c, 1024);
    if (typeof d !== 'string' || !d) break;
    got += d;
    head = parseRequestHead(got);
  }
  if (!head) {
    yield* close(c);
    return 1;
  }
  const req = head.req;
  // a 1991 server answers every request the only way it knows
  const version: HttpVersion = cfg.version === '0.9' ? '0.9' : req.version;
  yield* compute(3000 + got.length * 20);
  let status = 200;
  let body = '';
  let type = 'text/html';
  let mtime = 0;
  const path = req.path.split('?')[0].split('#')[0];
  if (req.method !== 'GET') status = 501;
  else if (!path.startsWith('/') || path.split('/').includes('..')) status = 400;
  else {
    let file = cfg.root + path;
    let st = yield* stat(file);
    if (typeof st !== 'number' && (st.mode & 0o170000) === 0o040000) {
      file = `${file.replace(/\/$/, '')}/Welcome.html`;
      st = yield* stat(file);
    }
    const text = typeof st === 'number' ? st : yield* readFile(file);
    if (typeof text === 'number' || typeof st === 'number') status = 404;
    else {
      body = text;
      type = contentType(file);
      mtime = st.mtime;
    }
  }
  if (status !== 200) {
    body = errorPage(status, path);
    type = 'text/html';
  }
  const now = yield* time();
  const headers: [string, string][] =
    version === '1.0'
      ? [
          ['Date', httpDate(now)],
          ['Server', 'httpd/1.0'],
          ['MIME-Version', '1.0'],
          ['Content-Type', type],
          ['Content-Length', String(body.length)],
          ...(mtime ? ([['Last-Modified', httpDate(mtime)]] as [string, string][]) : []),
        ]
      : [];
  yield* writeAll(c, responseText(version, status, headers, body));
  // the log: who asked for what, and how it went
  const peer = yield* getpeername(c);
  const who = typeof peer === 'number' ? '-' : [peer.addr >>> 24, (peer.addr >>> 16) & 255, (peer.addr >>> 8) & 255, peer.addr & 255].join('.');
  const lf = yield* open(cfg.log, 1);
  if (lf >= 0) {
    yield* seek(lf, 0, 2);
    yield* write(lf, `${who} [${httpDate(now)}] "${got.split('\n')[0].replace(/\r$/, '')}" ${status} ${body.length}\n`);
    yield* close(lf);
  }
  yield* close(c);
  return 0;
}

// ---- www: the line-mode browser -------------------------------------------------------------------------------------------------------

/** Lines a screen holds above the prompt (a 24-line terminal). */
const PAGE = 21;

const HELP = `Commands:
  <number>     follow that link
  Back         the page before this one
  Home         the first page
  List         the links on this page, with their addresses
  Go <URL>     fetch a page by its address
  Reload       fetch this page again
  Quit         leave
  RETURN       the rest of a long page
`;

export function* www(x: Exec): Program {
  yield* compute(STARTUP * 2);
  let version: HttpVersion = '0.9';
  let first = '';
  const args = x.argv.slice(1);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-v') version = args[++i] === '1.0' ? '1.0' : '0.9';
    else if (!first) first = args[i];
  }
  const homeText = first || x.envp.WWW_HOME || '';
  const home = parseUrl(homeText);
  if (!home) {
    yield* eprint('usage: www [-v 0.9|1.0] URL   (or set WWW_HOME)\n');
    return 1;
  }
  const history: Url[] = [];
  const cur: { page: { url: Url; doc: HtmlDoc; lines: string[]; shown: number } | null } = { page: null };

  const show = function* (): Gen<void> {
    if (!cur.page) return;
    const end = Math.min(cur.page.lines.length, cur.page.shown + PAGE);
    const text = cur.page.lines.slice(cur.page.shown, end).join('\n');
    cur.page.shown = end;
    yield* print(`${text}\n`);
  };
  const prompt = function* (): Gen<void> {
    const n = cur.page?.doc.links.length ?? 0;
    const more = cur.page && cur.page.shown < cur.page.lines.length;
    yield* print(`${more ? 'RETURN for more, ' : ''}${n > 1 ? `1-${n}, ` : n === 1 ? '1, ' : ''}Back, Home, List, Go, Quit, or Help: `);
  };
  const go = function* (url: Url, remember: boolean): Gen<boolean> {
    const r = yield* fetchUrl(url, { version });
    // an error the server explains comes with a page saying so: show it
    if (!r.response) {
      yield* print(`\nCan't get ${urlText(url)}: ${r.error ?? 'nothing came back'}\n`);
      return false;
    }
    yield* compute(4000 + r.raw.length * 30);
    const isHtml = version === '0.9' || /html/i.test(r.response.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'text/html');
    const doc = isHtml ? parseHtml(r.response.body) : { title: urlText(url), blocks: [], links: [], images: [], isindex: false };
    const lines = isHtml ? lineModeText(doc, 79) : r.response.body.split('\n');
    if (remember && cur.page) history.push(cur.page.url);
    cur.page = { url, doc, lines, shown: 0 };
    yield* print('\n');
    yield* show();
    return true;
  };

  yield* go(home, false);
  for (;;) {
    yield* prompt();
    const s = yield* read(0, 256);
    if (typeof s !== 'string' || !s) {
      yield* print('\n');
      return 0;
    }
    const line = s.trim();
    const [cmd, ...rest] = line.split(/\s+/);
    const w = (cmd ?? '').toLowerCase();
    if (!line) {
      if (cur.page && cur.page.shown < cur.page.lines.length) yield* show();
      continue;
    }
    if (/^\d+$/.test(line)) {
      const n = Number(line);
      const l = cur.page?.doc.links[n - 1];
      if (!cur.page || !l) {
        yield* print(`There is no link ${n} on this cur.page.\n`);
        continue;
      }
      const to = parseUrl(l.href, cur.page.url);
      if (!to) {
        yield* print(`Link ${n} has an address I can't read: ${l.href}\n`);
        continue;
      }
      yield* go(to, true);
      continue;
    }
    if ('quit'.startsWith(w) || w === 'exit') return 0;
    if ('back'.startsWith(w)) {
      const prev = history.pop();
      if (!prev) yield* print('This is the first cur.page.\n');
      else yield* go(prev, false);
      continue;
    }
    if ('home'.startsWith(w)) {
      yield* go(home, true);
      continue;
    }
    if ('list'.startsWith(w)) {
      const links = cur.page?.doc.links ?? [];
      let out = links.length ? '' : 'No links on this cur.page.\n';
      links.forEach((l, i) => {
        const u = cur.page ? parseUrl(l.href, cur.page.url) : null;
        out += `[${i + 1}] ${u ? urlText(u) : l.href}\n`;
      });
      yield* print(out);
      continue;
    }
    if ('reload'.startsWith(w) && cur.page) {
      yield* go(cur.page.url, false);
      continue;
    }
    if ('go'.startsWith(w)) {
      const to = parseUrl(rest.join(' '), cur.page?.url ?? null);
      if (!to) yield* print('Go where? Give an address: go http://host/path\n');
      else yield* go(to, true);
      continue;
    }
    if ('help'.startsWith(w) || w === '?') {
      yield* print(HELP);
      continue;
    }
    yield* print(`"${line}"? Type Help for the commands.\n`);
  }
}

// ---- the package ----------------------------------------------------------------------------------------------------------------------

export const WEB_PROGRAMS: NativeProgram[] = [
  { name: 'httpd', main: httpd, text: 24000, data: 4000, bss: 8000 },
  { name: 'www', main: www, text: 61000, data: 9000, bss: 12000 },
];

/** The Web's server and line-mode browser, and a place for the documents (/usr/local/www). */
export function webPackage(): UnixPackage {
  return {
    programs: WEB_PROGRAMS,
    placements: [
      { path: '/usr/local/etc/httpd', program: 'httpd' },
      { path: '/usr/local/bin/www', program: 'www' },
    ],
    install(s) {
      s.fs.mkdir('/usr/local/www', { mode: 0o755 });
      const svc = s.fs.readFile('/etc/services');
      if (svc !== null && !/^http\s/m.test(svc)) s.fs.writeFile('/etc/services', `${svc}http\t\t80/tcp\t\twww\n`, { mode: 0o644 });
    },
  };
}


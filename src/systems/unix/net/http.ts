/**
 * HTTP, as lines of ASCII text over a TCP connection (port 80), each line
 * ending in carriage return and line feed.
 *
 * 0.9, "The Original HTTP as defined in 1991": the browser connects and
 * sends one line, the word GET, a space, and the document's address
 * (`GET /hypertext/WWW/TheProject.html` CR LF). The server answers with the
 * document itself, HTML and nothing else, and closes the connection: the
 * close is the end of the document. No status, no headers; an error is a
 * page of HTML saying so.
 *
 * 1.0, in use by 1993 (written down as RFC 1945, May 1996): the request line
 * ends with the version (`GET /path HTTP/1.0`), header lines follow
 * (`Accept: text/html`, `User-Agent: …`) and an empty line ends them. The
 * answer starts with a status line (`HTTP/1.0 200 OK`), then headers (Date,
 * Server, Content-Type, Content-Length, Last-Modified), an empty line, and
 * the document, which may be a picture as well as a page. A server that
 * gets a request without a version answers it the 0.9 way.
 */
import { close, read } from '../libc';
import type { Gen } from '../program';
import { netErrText } from './errno';
import { connect, gethostbyname, socket, writeAll, type HostEntry } from './libnet';
import { urlText, type Url } from './url';

export type HttpVersion = '0.9' | '1.0';

export interface HttpRequest {
  method: string;
  path: string;
  version: HttpVersion;
  headers: [string, string][];
}

export interface HttpResponse {
  version: HttpVersion;
  status: number;
  reason: string;
  headers: [string, string][];
  body: string;
  /** Bytes before the body (the status line, headers and the empty line); 0 for 0.9. */
  headLength: number;
}

/** RFC 1945's reason phrases. */
export const REASON: Record<number, string> = { 200: 'OK', 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 501: 'Not Implemented' };

/** The request a browser sends, as bytes. */
export function requestText(version: HttpVersion, path: string, headers: [string, string][] = []): string {
  if (version === '0.9') return `GET ${path}\r\n`;
  return `GET ${path} HTTP/1.0\r\n${headers.map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`;
}

/** A request from what has arrived so far; null while it is incomplete. */
export function parseRequestHead(text: string): { req: HttpRequest; length: number } | null {
  const nl = text.indexOf('\n');
  if (nl < 0) return null;
  const line = text.slice(0, nl).replace(/\r$/, '');
  const words = line.trim().split(/\s+/);
  const method = (words[0] ?? '').toUpperCase();
  const path = words[1] ?? '/';
  if (!/^HTTP\/\d+\.\d+$/i.test(words[2] ?? '')) return { req: { method, path, version: '0.9', headers: [] }, length: nl + 1 };
  const headers: [string, string][] = [];
  let at = nl + 1;
  for (;;) {
    const e = text.indexOf('\n', at);
    if (e < 0) return null;
    const h = text.slice(at, e).replace(/\r$/, '');
    at = e + 1;
    if (!h) break;
    const c = h.indexOf(':');
    if (c > 0) headers.push([h.slice(0, c).trim(), h.slice(c + 1).trim()]);
  }
  return { req: { method, path, version: '1.0', headers }, length: at };
}

/** The answer as bytes: 0.9, the document alone; 1.0, the status line and headers first. */
export function responseText(version: HttpVersion, status: number, headers: [string, string][], body: string): string {
  if (version === '0.9') return body;
  return `HTTP/1.0 ${status} ${REASON[status] ?? 'Error'}\r\n${headers.map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n${body}`;
}

/** Read an answer: with a status line, a 1.0 one; without, the whole of it is a 0.9 document. */
export function parseResponse(raw: string): HttpResponse {
  const m = /^HTTP\/(\d+\.\d+) (\d{3}) ?([^\r\n]*)\r?\n/.exec(raw);
  if (!m) return { version: '0.9', status: 200, reason: '', headers: [], body: raw, headLength: 0 };
  const headers: [string, string][] = [];
  let at = m[0].length;
  for (;;) {
    const e = raw.indexOf('\n', at);
    if (e < 0) {
      at = raw.length;
      break;
    }
    const h = raw.slice(at, e).replace(/\r$/, '');
    at = e + 1;
    if (!h) break;
    const c = h.indexOf(':');
    if (c > 0) headers.push([h.slice(0, c).trim(), h.slice(c + 1).trim()]);
  }
  return { version: '1.0', status: Number(m[2]), reason: m[3], headers, body: raw.slice(at), headLength: at };
}

export function header(r: HttpResponse | HttpRequest, name: string): string | null {
  const h = r.headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
  return h ? h[1] : null;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A time (seconds since 1970) as HTTP/1.0 dates were written (RFC 1123's form, which RFC 1945 prefers): 'Mon, 17 May 1993 14:21:03 GMT'. */
export function httpDate(t: number): string {
  const d = new Date(t * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${DAYS[d.getUTCDay()]}, ${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT`;
}

/** What a document is, by its name's ending (the servers' suffix tables). */
export function contentType(path: string): string {
  const ext = path.toLowerCase().split('.').pop() ?? '';
  if (ext === 'html' || ext === 'htm') return 'text/html';
  if (ext === 'xbm') return 'image/x-xbitmap';
  if (ext === 'gif') return 'image/gif';
  return 'text/plain';
}

// ---- fetching: a browser's side ------------------------------------------------------------------------------------------------------

export type FetchStepKind = 'lookup' | 'found' | 'connect' | 'connected' | 'request' | 'reading' | 'done' | 'error';

export interface FetchStep {
  what: FetchStepKind;
  text: string;
}

export interface FetchResult {
  url: Url;
  ok: boolean;
  error: string | null;
  host: HostEntry | null;
  /** The request as sent, and the answer as it came (every byte). */
  request: string;
  raw: string;
  response: HttpResponse | null;
}

const HOST_ERR: Record<string, string> = {
  HOST_NOT_FOUND: 'no such host',
  TRY_AGAIN: 'no answer from the name server: try again',
  NO_RECOVERY: 'the name server failed',
  NO_ADDRESS: 'the name has no address',
};

/**
 * Fetch a document: look the host up (gethostbyname: the host table, or a
 * name server), open a TCP connection to its port, send the request, read
 * until the server closes, close. `step` hears each stage (for a status line).
 */
export function* fetchUrl(url: Url, o: { version: HttpVersion; headers?: [string, string][]; step?: (s: FetchStep) => void }): Gen<FetchResult> {
  const step = o.step ?? (() => {});
  const out: FetchResult = { url, ok: false, error: null, host: null, request: '', raw: '', response: null };
  const fail = (why: string) => {
    out.error = why;
    step({ what: 'error', text: why });
    return out;
  };
  if (url.scheme !== 'http') return fail(`${url.scheme}: not a kind of address this browser fetches`);
  step({ what: 'lookup', text: `Looking up ${url.host}` });
  const h = yield* gethostbyname(url.host);
  if (typeof h === 'string') return fail(`${url.host}: ${HOST_ERR[h] ?? h}`);
  out.host = h;
  step({ what: 'found', text: `${url.host} is ${h.addrs.map((a) => [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.')).join(', ')}` });
  const s = yield* socket();
  if (s < 0) return fail(`socket: ${netErrText(s)}`);
  step({ what: 'connect', text: `Connecting to ${url.host}, port ${url.port}` });
  const c = yield* connect(s, h.addr, url.port);
  if (c < 0) {
    yield* close(s);
    return fail(`${url.host}: ${netErrText(c)}`);
  }
  step({ what: 'connected', text: `Connected to ${url.host}` });
  out.request = requestText(o.version, url.path, o.headers ?? []);
  step({ what: 'request', text: `Sending ${out.request.split('\r\n')[0]}` });
  if ((yield* writeAll(s, out.request)) < 0) {
    yield* close(s);
    return fail(`${url.host}: the connection broke`);
  }
  step({ what: 'reading', text: `Reading ${urlText(url, false)}` });
  for (;;) {
    const d = yield* read(s, 1024);
    if (typeof d !== 'string') {
      yield* close(s);
      return fail(`${url.host}: ${netErrText(d)}`);
    }
    if (!d) break;
    out.raw += d;
  }
  yield* close(s);
  // asked the 0.9 way, everything that came is the document
  out.response = o.version === '0.9' ? { version: '0.9', status: 200, reason: '', headers: [], body: out.raw, headLength: 0 } : parseResponse(out.raw);
  out.ok = out.response.status < 400;
  if (!out.ok) out.error = `${out.response.status} ${out.response.reason}`;
  step({ what: 'done', text: `${out.raw.length} bytes from ${url.host}` });
  return out;
}

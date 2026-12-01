/**
 * URLs (Berners-Lee, 1990–91; written down in RFC 1738, 1994): a scheme, a
 * host and port, and a path, `http://info.cern.ch/hypertext/WWW/TheProject.html`.
 * A link in a page may give only part of it: a path from the server's root
 * (`/hypertext/Welcome.html`), or one relative to the page it is in
 * (`People.html`, `../Policy.html`), or only a place in the page (`#news`);
 * the browser fills in the rest from the page's own address (the WWW
 * library's HTParse did this from 1990; RFC 1808, 1995, wrote the rules down).
 */

export interface Url {
  scheme: string;
  host: string;
  port: number;
  /** From the server's root, always starting '/'. */
  path: string;
  /** A place in the page ('news' for #news), or ''. */
  fragment: string;
}

/** The port each scheme uses when the URL names none (HTTP 80: "80 is always assumed", 1991). */
export const DEFAULT_PORT: Record<string, number> = { http: 80, gopher: 70, telnet: 23, ftp: 21 };

/** A URL in full, or one relative to `base`. Null if it can't be read. */
export function parseUrl(text: string, base?: Url | null): Url | null {
  const s = text.trim();
  if (!s) return null;
  const abs = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/:#?]+)(?::(\d+))?([^#]*)(?:#(.*))?$/.exec(s);
  if (abs) {
    const scheme = abs[1].toLowerCase();
    return { scheme, host: abs[2], port: abs[3] ? Number(abs[3]) : (DEFAULT_PORT[scheme] ?? 80), path: normalizePath(abs[4] || '/'), fragment: abs[5] ?? '' };
  }
  if (!base) return null;
  const [rest, frag = ''] = s.split('#', 2) as [string, string?];
  if (!rest) return { ...base, fragment: frag };
  if (rest.startsWith('/')) return { ...base, path: normalizePath(rest), fragment: frag };
  const dir = base.path.slice(0, base.path.lastIndexOf('/') + 1);
  return { ...base, path: normalizePath(dir + rest), fragment: frag };
}

/** '/a/b/../c/./d' → '/a/c/d'. */
export function normalizePath(p: string): string {
  const out: string[] = [];
  const parts = (p.startsWith('/') ? p : `/${p}`).split('/');
  const trailing = p.endsWith('/') || p.endsWith('/.') || p.endsWith('/..');
  for (const part of parts.slice(1)) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}${trailing && out.length ? '/' : ''}`;
}

/** The URL written out (the port only if it isn't the scheme's own). */
export function urlText(u: Url, withFragment = true): string {
  const port = u.port !== (DEFAULT_PORT[u.scheme] ?? -1) ? `:${u.port}` : '';
  return `${u.scheme}://${u.host}${port}${u.path}${withFragment && u.fragment ? `#${u.fragment}` : ''}`;
}

export function sameDocument(a: Url, b: Url): boolean {
  return a.scheme === b.scheme && a.host.toLowerCase() === b.host.toLowerCase() && a.port === b.port && a.path === b.path;
}

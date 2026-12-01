/**
 * Unix on the network (built at H7, 4.2BSD 1983; used by H9, I5 and Z):
 * sockets on the Unix kernel over the network system's TCP/IP, pseudo-
 * terminals, remote login, and the Web's server and line-mode browser.
 * Import from here (it isn't in ../index.ts):
 *
 *   import { UnixInet, BSD42, socket, connect, gethostbyname } from '../../systems/unix/net';
 *
 * A MACHINE ON THE NETWORK
 *   const unix = new UnixSystem(sim, { hostname: 'alder', edition: BSD42, users, lines: 1 });
 *   const node = new IpNode(net, 'alder', 'alder');                       // the station lays out the network
 *   node.addEthernet(cable.attach(node, 40, { mac }), { addr: '192.0.2.1', name: 'il0' });
 *   const inet = new UnixInet(unix, { node, hosts: ETC_HOSTS });          // + resolvConf for DNS (4.3BSD)
 *   inet.start(['rlogind', 'echod']);                                      // daemons, after boot
 *   inet.tcp, inet.udp                                                     // the node's TCP and UDP (one each)
 *   inet.sockets, inet.ptys, inet.netstat(), inet.events (every socket call, read and write), inet.changed
 *
 * SYSTEM CALLS (calls.ts; a TypeScript program yields them, libnet.ts wraps them)
 *   socket(domain, type, protocol) bind(fd, addr, port) listen(fd, backlog) accept(fd)
 *   connect(fd, addr, port) shutdown(fd, how) getsockname(fd) getpeername(fd)
 *   select(read[], write[], timeout µs | null) → { read, write }   gethostname()   netstat()
 *   resolve(name) → a name server's answer (only with a resolv.conf)
 *   read, write and close are the file calls: a socket is an open file of kind 'socket' (socket.ts),
 *   whose target the Inside board draws; from the socket, `sock.conn` is its TcpConnection.
 *
 * C (cnet.ts): socket bind listen accept connect shutdown gethostbyname gethostname send recv select,
 *   with the sockaddr's address and port passed as two ints (the bench's C has no structs).
 *
 * PSEUDO-TERMINALS (pty.ts): /dev/ptyp0… (masters) and /dev/ttyp0… (slaves, ordinary terminal lines).
 *
 * PROGRAMS (programs.ts, the 4.2BSD package every UnixInet installs): /etc/rlogind, /usr/ucb/rlogin,
 *   /etc/echod (RFC 862), /bin/hostname, /usr/ucb/netstat. The Web's (web.ts, install with
 *   `unix.install(webPackage())`): /usr/local/etc/httpd and /usr/local/bin/www (the line-mode browser).
 *
 * THE WEB (http.ts, html.ts, url.ts): HTTP/0.9 and HTTP/1.0 requests and responses as bytes, a fetch
 *   a program can yield* (DNS, connect, GET, read to the end), an HTML subset parsed to blocks with
 *   links and images, and URLs (absolute and relative).
 *     const r = yield* fetchUrl(parseUrl('http://info.cern.ch/')!, { version: '1.0', headers: [['Accept', 'text/html']] });
 *     r.request, r.raw (every byte), r.response: { status, headers, body }, r.error
 *     parseHtml(text) → { title, blocks, links, images }; lineModeText(doc, 79); pageText(doc)
 *   httpd -v 0.9|1.0 -r docroot (one process a request), and www (numbered links) are Unix programs.
 *
 * PEOPLE AND LENSES: Desk (desk.ts) is a person at a VT100 on a Unix line (types a line when the
 *   machine wants one); drawSocketBoard(ctx2d, canvas, inet, title) (board.ts) draws the Inside board
 *   (processes → descriptors → sockets → TCP buffers) onto a canvas for a stage surface.
 *
 * BSD42 (bsd.ts) is the '4.3bsd' edition with 4.2BSD's name and date; bsdEdition(name, year, date, over)
 * makes others (H9's 1991 and 1993 machines).
 */
export * from './errno';
export * from './socket';
export * from './inet';
export * from './calls';
export * from './pty';
export * from './libnet';
export * from './cnet';
export * from './programs';
export * from './bsd';
export * from './url';
export * from './html';
export * from './http';
export * from './web';
export * from './desk';
export * from './board';

/**
 * The Inside board for a machine on the network: every process that holds a
 * socket (or a pseudo-terminal's master), its file descriptors, and a wire
 * from each socket descriptor to its socket, drawn with the socket's send
 * buffer (written, not yet acknowledged), its receive buffer (arrived in
 * order, not yet read) and its TCP connection's state and numbers; IP and
 * the interface at the bottom. Canvas 2D only (no three.js): a view puts the
 * canvas on a stage surface.
 *
 *   const s = stage.surface({ width: 0.66, height: 0.46, pxPerMetre: 1500, emissive: true });
 *   drawSocketBoard(s.ctx, s.canvas, inet, 'alder: the 4.2BSD kernel');  s.update();
 */
import type { UnixInet } from './inet';
import type { Pty } from './pty';
import type { Socket } from './socket';

const COL = { bg: '#0f1720', ink: '#dfe7ef', dim: '#7f8c99', proc: '#e8b04a', sock: '#6fd3ff', tcp: '#7ee081', warn: '#ff8a65', box: '#24303c' };

/** Draw a machine's board onto a 2D canvas: `title` at the top, then its processes and sockets. */
export function drawSocketBoard(g: CanvasRenderingContext2D, c: HTMLCanvasElement, inet: UnixInet, title: string): void {
  const W = c.width;
  const H = c.height;
  const F = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px ui-monospace, Menlo, Consolas, monospace`;
  g.fillStyle = COL.bg;
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'top';
  g.fillStyle = COL.ink;
  g.font = F(30, true);
  g.fillText(title, 18, 12);
  g.font = F(19);
  g.fillStyle = COL.dim;
  g.fillText('process → file descriptor → socket → TCP → IP → il0', 18, 50);

  const k = inet.kernel;
  // the connections first (they have buffers to show), then the listeners
  const socks = [...inet.sockets].sort((a, b) => (a.state === 'listening' ? 1 : 0) - (b.state === 'listening' ? 1 : 0) || b.id - a.id);
  const sockY = new Map<Socket, number>();
  const SX = Math.round(W * 0.45);
  const SW = W - SX - 14;
  const bottom = H - 50;
  let y = 84;
  for (const s of socks) {
    const hgt = s.state === 'listening' ? 64 : 148;
    if (y + hgt > bottom) break;
    g.fillStyle = COL.box;
    g.fillRect(SX, y, SW, hgt);
    g.strokeStyle = COL.sock;
    g.lineWidth = 3;
    g.strokeRect(SX, y, SW, hgt);
    const end = (e: { addr: number; port: number } | null) => (e ? `${e.addr ? ipDot(e.addr) : '*'}.${e.port}` : '*.*');
    g.fillStyle = COL.sock;
    g.font = F(21, true);
    g.fillText(`socket ${s.id}`, SX + 10, y + 8);
    g.font = F(19);
    g.fillStyle = COL.ink;
    g.fillText(s.state === 'listening' ? `${end(s.local)}  listening` : `${end(s.local)} → ${end(s.remote)}`, SX + 130, y + 10);
    if (s.state === 'listening') {
      g.fillStyle = COL.tcp;
      g.fillText(`LISTEN · to accept: ${s.q.length} · shaking hands: ${s.q0.length}`, SX + 10, y + 36);
    } else {
      bar(g, SX + 10, y + 38, SW - 20, 'send buffer', s.sendQueued, s.sndbuf, '#ffb347');
      bar(g, SX + 10, y + 70, SW - 20, 'receive buffer', s.recvQueued, s.rcvbuf, '#7ee081');
      const cn = s.conn;
      g.fillStyle = COL.tcp;
      g.font = F(18);
      g.fillText(cn ? `TCP ${cn.state}   window ${cn.rcvWnd}` : `TCP —  (${s.state})`, SX + 10, y + 102);
      if (cn) g.fillText(`SND.NXT ${cn.sndNxt}   RCV.NXT ${cn.rcvNxt}`, SX + 10, y + 124);
    }
    sockY.set(s, y + 22);
    y += hgt + 10;
  }
  if (!socks.length) {
    g.fillStyle = COL.dim;
    g.font = F(19);
    g.fillText('no sockets open', SX + 10, y);
  }
  // processes on the left, with their descriptors; a wire from each socket descriptor to its socket
  const procs = k.live
    .filter((p) => p.fds.some((f) => f && (f.kind === 'socket' || f.kind === 'pty')))
    .sort((a, b) => (b.fds.some((f) => f?.kind === 'socket' && (f.ops.target as Socket).state !== 'listening') ? 1 : 0) - (a.fds.some((f) => f?.kind === 'socket' && (f.ops.target as Socket).state !== 'listening') ? 1 : 0) || b.pid - a.pid);
  y = 84;
  for (const p of procs) {
    const fds = p.fds.map((f, i) => (f ? { i, f } : null)).filter((x): x is { i: number; f: NonNullable<(typeof p.fds)[number]> } => !!x).slice(0, 6);
    const hgt = 40 + fds.length * 26;
    if (y + hgt > bottom) break;
    g.fillStyle = COL.box;
    g.fillRect(14, y, SX - 74, hgt);
    g.strokeStyle = COL.proc;
    g.lineWidth = 3;
    g.strokeRect(14, y, SX - 74, hgt);
    g.fillStyle = COL.proc;
    g.font = F(21, true);
    g.fillText(`${p.pid} ${p.name}`, 24, y + 9);
    g.font = F(19);
    fds.forEach(({ i, f }, j) => {
      const fy = y + 40 + j * 26;
      g.fillStyle = f.kind === 'socket' ? COL.sock : f.kind === 'pty' ? COL.warn : COL.ink;
      const what = f.kind === 'socket' ? `socket ${(f.ops.target as Socket).id}` : f.kind === 'pty' ? `pty ${(f.ops.target as Pty).masterName}` : f.describe();
      g.fillText(`fd ${i}  ${what}`.slice(0, 30), 28, fy);
      if (f.kind === 'socket') {
        const to = sockY.get(f.ops.target as Socket);
        if (to !== undefined) {
          g.strokeStyle = COL.sock;
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(SX - 58, fy + 10);
          g.bezierCurveTo(SX - 26, fy + 10, SX - 30, to, SX, to);
          g.stroke();
        }
      }
    });
    y += hgt + 10;
  }
  if (!procs.length) {
    g.fillStyle = COL.dim;
    g.font = F(19);
    g.fillText('no process holds a socket', 24, y);
  }
  // the bottom: IP and the interface
  g.fillStyle = '#1b2632';
  g.fillRect(0, H - 44, W, 44);
  g.fillStyle = COL.ink;
  g.font = F(19);
  const ifc = inet.node.interfaces[0];
  g.fillText(`IP ${ipDot(inet.addr)}${ifc ? ` on ${ifc.name}` : ''} · datagrams out ${inet.node.counts.sent}, in ${inet.node.counts.received}`, 18, H - 34);
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, label: string, n: number, max: number, color: string): void {
  g.fillStyle = '#121a22';
  g.fillRect(x, y, w, 26);
  g.fillStyle = color;
  g.fillRect(x, y, Math.round((w * Math.min(n, max)) / max), 26);
  g.fillStyle = '#dfe7ef';
  g.font = '18px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(`${label}: ${n} of ${max}`, x + 8, y + 4);
}

const ipDot = (a: number) => [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');

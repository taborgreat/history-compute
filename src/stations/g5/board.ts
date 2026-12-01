/**
 * G5's Inside board, drawn on a canvas a few times a second from the
 * model's state (systems/unix inspect()):
 *
 *  - the processes as boxes, in a column for each terminal (and one for the
 *    processes with none: init, cron, the swapper), each with its pid,
 *    program, user, state, priority and size; the running one lit, the ones
 *    swapped out hatched, the ones just ended fading;
 *  - each process's file descriptors as wires from its numbered ports: to
 *    its terminal, to files, and to pipes, each pipe a buffer between its
 *    writer and its reader with the bytes in it;
 *  - below: the processor's time (the scheduler from G3: who ran, as
 *    coloured bars), the processes ready to run with their priorities, and
 *    core (who is in it, who is swapped out to the disk).
 */
import type { Time } from '../../core/time';
import type { BoardFd, BoardPipe, BoardProc, Pipe, Tty } from '../../systems/unix';
import type { G5Model } from './model';

const BG = '#101418';
const INK = '#e8e4da';
const DIM = '#8f969e';
const FAINT = '#3a4048';

interface Placed {
  b: BoardProc;
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
}

export function drawBoard(ctx: CanvasRenderingContext2D, W: number, H: number, model: G5Model, now: Time): void {
  const k = model.kernel;
  const v = model.inspect();
  ctx.save();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  const font = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px ui-monospace, Menlo, Consolas, monospace`;
  const text = (s: string, x: number, y: number, px = 15, color = INK, align: CanvasTextAlign = 'left', bold = false) => {
    ctx.font = font(px, bold);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  };
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // ---- the columns: one per terminal, and one for the system's processes --------------------------------------
  const TOP = 64;
  const PROC_H = H * 0.62;
  const cols = model.seats.map((s) => ({ tty: s.line as Tty, label: s.label, who: s.who, color: s.color }));
  const ncol = cols.length + 1;
  const colW = (W - 40) / ncol;
  text(`${model.edition.name} on the ${model.unix.machine.name}: processes, their file descriptors, and pipes`, 20, 26, 19, INK, 'left', true);
  text('boxes are processes · numbered ports are file descriptors · wires go to what they point at', W - 20, 26, 14, DIM, 'right');
  const placed: Placed[] = [];
  const colOf = (b: BoardProc) => {
    const i = cols.findIndex((c) => c.tty === b.proc.tty);
    return i >= 0 ? i : cols.length;
  };
  const headerY = TOP;
  const headers: { x: number; y: number; w: number }[] = [];
  for (let i = 0; i < ncol; i++) {
    const x = 20 + i * colW;
    const c = cols[i];
    round(x + 8, headerY, colW - 16, 40, 8);
    ctx.fillStyle = c ? '#1d242b' : '#161b20';
    ctx.fill();
    ctx.strokeStyle = c ? c.color : FAINT;
    ctx.lineWidth = 2;
    ctx.stroke();
    const users = c ? [...new Set(v.procs.filter((b) => b.proc.tty === c.tty && b.uid >= 10 && b.endedAgo === null).map((b) => b.user))] : [];
    text(c ? `/dev/${c.label}` : 'no terminal', x + 20, headerY + 13, 15, c ? c.color : DIM, 'left', true);
    text(c ? `${c.who}${users.length ? ` · ${users.join(', ')}` : ''}` : 'init, cron, the swapper', x + 20, headerY + 30, 13, DIM);
    headers.push({ x: x + 8, y: headerY, w: colW - 16 });
  }

  // ---- the boxes -------------------------------------------------------------------------------------------------
  const byCol = new Map<number, BoardProc[]>();
  for (const b of v.procs) {
    if (b.system && b.pid === 0 && !model.kernel.multiprogramming) continue;
    const c = colOf(b);
    const l = byCol.get(c) ?? [];
    l.push(b);
    byCol.set(c, l);
  }
  const BOX_H = 64;
  const GAP = 16;
  for (const [c, list] of byCol) {
    list.sort((a, b) => a.pid - b.pid);
    const x = 20 + c * colW + 14;
    const w = colW - 74;
    const room = PROC_H - (headerY + 56);
    const step = Math.min(BOX_H + GAP, room / Math.max(1, list.length));
    const h = Math.min(BOX_H, step - 6);
    list.forEach((b, i) => {
      const y = headerY + 56 + i * step;
      const alpha = b.endedAgo !== null ? Math.max(0.15, 1 - b.endedAgo / 3e6) : 1;
      placed.push({ b, x, y, w, h, alpha });
    });
  }
  const pos = new Map<BoardProc, Placed>();
  for (const p of placed) pos.set(p.b, p);

  // pipes: a buffer to the right of the reader, wires from the writer and to the reader
  const pipeBoxes = new Map<Pipe, { x: number; y: number; w: number; h: number; bp: BoardPipe }>();
  for (const bp of v.pipes) {
    const ends = [...bp.writers, ...bp.readers].map((b) => pos.get(b)).filter((p): p is Placed => !!p);
    if (!ends.length) continue;
    const x = Math.max(...ends.map((e) => e.x + e.w)) + 8;
    const ys = ends.map((e) => e.y + e.h / 2);
    const y = (Math.min(...ys) + Math.max(...ys)) / 2 - 16;
    pipeBoxes.set(bp.pipe, { x, y, w: 44, h: 32, bp });
  }

  const portY = (p: Placed, fd: number) => p.y + 14 + Math.min(fd, 4) * ((p.h - 20) / 4);
  const wire = (x0: number, y0: number, x1: number, y1: number, color: string, width = 2, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    const mx = (x0 + x1) / 2;
    ctx.bezierCurveTo(mx, y0, mx, y1, x1, y1);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  // the wires first, under the boxes
  for (const p of placed) {
    const b = p.b;
    for (const f of b.fds as BoardFd[]) {
      const py = portY(p, f.fd);
      const px = p.x + p.w;
      if (f.kind === 'tty') {
        const ci = cols.findIndex((c) => c.tty === f.target);
        const hd = headers[ci >= 0 ? ci : cols.length];
        const color = cols[ci]?.color ?? DIM;
        wire(px + 6, py, hd.x + hd.w - 14 - f.fd * 6, hd.y + 40, color, 1.5, 0.55 * p.alpha);
      } else if (f.kind === 'pipe') {
        const pb = pipeBoxes.get(f.target as Pipe);
        if (!pb) continue;
        if (f.write) wire(px + 6, py, pb.x, pb.y + pb.h / 2, '#f0c060', 3, p.alpha);
        else wire(pb.x + pb.w, pb.y + pb.h / 2, px + 6, py, '#f0c060', 3, p.alpha);
      }
    }
  }

  // the boxes
  for (const p of placed) {
    const b = p.b;
    ctx.globalAlpha = p.alpha;
    round(p.x, p.y, p.w, p.h, 7);
    ctx.fillStyle = b.running ? '#2e3a2a' : b.state.startsWith('ready') ? '#232c35' : '#1a2027';
    ctx.fill();
    if (!b.loaded && b.endedAgo === null) {
      // swapped out to the disk: hatched
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = '#3a4350';
      ctx.lineWidth = 1;
      for (let x = p.x - p.h; x < p.x + p.w; x += 9) {
        ctx.beginPath();
        ctx.moveTo(x, p.y + p.h);
        ctx.lineTo(x + p.h, p.y);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.lineWidth = b.running ? 3.5 : 1.5;
    ctx.strokeStyle = b.running ? '#9fe870' : b.color;
    round(p.x, p.y, p.w, p.h, 7);
    ctx.stroke();
    ctx.fillStyle = b.color;
    ctx.fillRect(p.x + 1, p.y + 7, 5, p.h - 14);
    const cmd = b.args.length > 26 ? b.args.slice(0, 25) + '…' : b.args;
    text(`${b.pid}  ${cmd}`, p.x + 14, p.y + 14, 15, INK, 'left', true);
    const state = b.endedAgo !== null ? 'ended' : b.state;
    text(`${b.user} · ${state.length > 30 ? state.slice(0, 29) + '…' : state}`, p.x + 14, p.y + 33, 13, b.running ? '#c8f0a8' : DIM);
    if (p.h > 50) text(`pri ${b.pri}  cpu ${b.cpu}  ${(b.bytes / 1024).toFixed(1)}K${b.loaded ? '' : ' (out)'}  ${(b.time / 1e6).toFixed(2)} s`, p.x + 14, p.y + 51, 12, DIM);
    // the ports: one per open descriptor
    for (const f of b.fds) {
      const py = portY(p, f.fd);
      ctx.beginPath();
      ctx.arc(p.x + p.w + 6, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = f.kind === 'pipe' ? '#f0c060' : f.kind === 'tty' ? '#5d6a78' : '#6f8f6a';
      ctx.fill();
      text(String(f.fd), p.x + p.w + 6, py + 0.5, 10, '#101418', 'center', true);
      if (f.kind === 'file' || f.kind === 'null') text(f.label.length > 16 ? '…' + f.label.slice(-15) : f.label, p.x + p.w + 16, py, 11, '#9fc09a');
    }
    ctx.globalAlpha = 1;
  }

  // the pipes' buffers
  for (const pb of pipeBoxes.values()) {
    const { x, y, w, h, bp } = pb;
    round(x, y, w, h, 5);
    ctx.fillStyle = '#2b2618';
    ctx.fill();
    ctx.strokeStyle = '#f0c060';
    ctx.lineWidth = 2;
    ctx.stroke();
    const fill = Math.min(1, bp.bytes / Math.max(1, bp.size));
    ctx.fillStyle = '#f0c060';
    ctx.fillRect(x + 4, y + h - 6 - (h - 12) * Math.max(fill, bp.bytes ? 0.08 : 0), w - 8, (h - 12) * Math.max(fill, bp.bytes ? 0.08 : 0));
    text(`pipe ${bp.id}`, x + w / 2, y - 9, 12, '#f0c060', 'center', true);
    text(`${bp.bytes} B`, x + w / 2, y + h + 10, 11, DIM, 'center');
  }

  // the last pipe seen with a process at each end stays named here
  const lastPipe = model.pipesSeen[model.pipesSeen.length - 1];
  if (lastPipe) text(`last pipe: ${lastPipe.writers.join(', ')} → pipe ${lastPipe.id} → ${lastPipe.readers.join(', ')}   (${((now - lastPipe.t) / 1e6).toFixed(1)} s ago)`, W - 20, PROC_H - 4, 13, '#f0c060', 'right');

  // ---- the scheduler, below -------------------------------------------------------------------------------------
  const sy = PROC_H + 16;
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(20, sy - 8);
  ctx.lineTo(W - 20, sy - 8);
  ctx.stroke();
  const span = 10e6;
  const t0 = now - span;
  const tlX = 20;
  const tlW = W * 0.46;
  text(`The processor, the last ${span / 1e6} s (${k.schedName})`, tlX, sy + 10, 15, INK, 'left', true);
  const segs = [...k.timeline.filter((g) => g.t1 > t0), ...k.openSegment()];
  const rows: number[] = [];
  for (const g of segs) {
    const p = g.session;
    if (p && !rows.includes(p.pid)) rows.push(p.pid);
  }
  const shown = rows.slice(-6);
  const rowH = 20;
  const ty = sy + 30;
  shown.forEach((pid, i) => {
    const p = k.procs.find((q) => q.pid === pid) ?? k.gone.find((q) => q.pid === pid);
    text(`${pid} ${p ? p.name : ''}`.slice(0, 12), tlX, ty + i * rowH + rowH / 2, 12, DIM);
  });
  const barX = tlX + 110;
  const barW = tlW - 110;
  for (const g of segs) {
    if (g.kind === 'idle') continue;
    const a = Math.max(t0, g.t0);
    const b = Math.min(now, g.t1);
    if (b <= a) continue;
    const row = g.session ? shown.indexOf(g.session.pid) : -1;
    if (row < 0) continue;
    const x = barX + ((a - t0) / span) * barW;
    const w = Math.max(1.5, ((b - a) / span) * barW);
    ctx.fillStyle = g.kind === 'swap' ? '#7a6a4a' : g.session!.color;
    ctx.fillRect(x, ty + row * rowH + 3, w, rowH - 6);
    if (g.kind === 'swap') text('swap', x + w / 2, ty + row * rowH + rowH / 2, 9, '#101418', 'center');
  }
  const u = k.utilization(now - span);
  text(`busy ${Math.round(u.run * 100)}%${u.swap > 0.001 ? ` · waiting for swaps ${Math.round(u.swap * 100)}%` : ''} · idle ${Math.round(u.idle * 100)}%`, barX, ty + 6 * rowH + 10, 12, DIM);

  // ready to run
  const qx = tlX + tlW + 30;
  text('Ready to run', qx, sy + 10, 15, INK, 'left', true);
  const run = k.running;
  const ready = k.procs.filter((p) => p.stat === 'SRUN' && p.alive && !p.system && p !== run).sort((a, b) => a.pri - b.pri || a.pid - b.pid);
  const lines: [string, string][] = [];
  if (run) lines.push([`▶ ${run.pid} ${run.name}`, `pri ${run.pri} cpu ${run.cpu}  running`]);
  else lines.push(['  idle', k.swappingIn ? `swapping ${k.swappingIn.name} in` : 'every process asleep']);
  for (const p of ready.slice(0, 5)) lines.push([`  ${p.pid} ${p.name}`, `pri ${p.pri} cpu ${p.cpu}${p.loaded ? '' : '  (on disk)'}`]);
  lines.forEach(([a, b], i) => {
    text(a.slice(0, 16), qx, sy + 34 + i * 19, 13, i === 0 && run ? '#c8f0a8' : INK);
    text(b, qx + 150, sy + 34 + i * 19, 12, DIM);
  });
  const sleepers = k.procs.filter((p) => (p.stat === 'SWAIT' || p.stat === 'SSLEEP') && p.alive && !p.system).length;
  text(`${sleepers} asleep (on a terminal, a child,`, qx, sy + 34 + 6 * 19, 12, DIM);
  text('a pipe, the disk or the clock)', qx, sy + 34 + 7 * 19, 12, DIM);

  // core and the disk
  const cx = qx + W * 0.26;
  const cw = W - 20 - cx;
  text(model.kernel.multiprogramming ? 'Core: processes in it, and swapped out' : 'Core: one user program at a time', cx, sy + 10, 15, INK, 'left', true);
  const coreY = sy + 30;
  ctx.fillStyle = '#1a2027';
  ctx.fillRect(cx, coreY, cw, 26);
  const size = k.core.size;
  for (const m of k.core.map(k.procs.filter((p) => p.alive))) {
    const p = m.image as BoardProc['proc'];
    const x = cx + (m.lo / size) * cw;
    const w = Math.max(2, ((m.hi - m.lo) / size) * cw);
    ctx.fillStyle = p.color;
    ctx.fillRect(x, coreY + 2, w - 1, 22);
    if (w > 26) text(String(p.pid), x + w / 2, coreY + 13, 10, '#101418', 'center', true);
  }
  ctx.strokeStyle = FAINT;
  ctx.strokeRect(cx, coreY, cw, 26);
  text(`${Math.round((size * 2) / 1024)}K bytes for users`, cx + cw, coreY + 38, 11, DIM, 'right');
  const out = k.procs.filter((p) => p.alive && !p.system && !p.loaded);
  text(`on the swap disk: ${out.length ? out.map((p) => `${p.pid} ${p.name}`).join(', ').slice(0, 44) : 'nobody'}`, cx, coreY + 56, 12, DIM);
  const d = model.unix.swapDisk;
  const r = model.unix.rootDisk;
  const diskLine = (dd: typeof d) => `${dd.spec.name.replace(/ drive$/, '')}: ${dd.current ? dd.current.what : 'idle'}${dd.queue.length ? ` (+${dd.queue.length})` : ''}`;
  text(diskLine(r), cx, coreY + 78, 12, r.current ? '#f0c060' : DIM);
  if (d !== r) text(diskLine(d), cx, coreY + 96, 12, d.current ? '#f0c060' : DIM);
  const lastSwap = k.swaps[k.swaps.length - 1];
  if (lastSwap) text(`last swap: ${lastSwap.p.pid} ${lastSwap.p.name} ${lastSwap.dir} (${((lastSwap.t1 - lastSwap.t0) / 1e3).toFixed(0)} ms)`, cx, coreY + 114, 12, DIM);
  ctx.restore();
}

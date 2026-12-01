/**
 * G6's board: the s-file opened up. On the left every line of it as SCCS
 * wrote it (^A shown as ^A): the delta table, then the body with every
 * version's lines woven together, each line coloured by the delta that
 * inserted it (and struck through where a later delta deleted it). After a
 * get, each body line is marked kept or dropped for the version rebuilt.
 * On the right: the versions, the lock (the p-file: who is editing), and
 * the last rebuild.
 */
import { bodyOwners } from '../../systems/unix/sccs';
import { DELTA_COLORS, type G6Model } from './model';

const BG = '#14171b';
const INK = '#ebe6da';
const DIM = '#8f969e';

export function drawSccsBoard(ctx: CanvasRenderingContext2D, W: number, H: number, model: G6Model, inside: boolean): void {
  ctx.save();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  const font = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px ui-monospace, Menlo, Consolas, monospace`;
  const text = (s: string, x: number, y: number, px: number, color = INK, bold = false, align: CanvasTextAlign = 'left') => {
    ctx.font = font(px, bold);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  };
  const s = model.sfile();
  const color = (serial: number | null) => (serial ? DELTA_COLORS[(serial - 1) % DELTA_COLORS.length] : DIM);
  text('/usr/proj/s.note: every version of the letter in one file', 18, 22, 19, INK, true);

  if (!s) {
    text('(no s-file, or it is corrupted)', 18, 60, 16, DIM);
    ctx.restore();
    return;
  }
  // ---- the file, line by line ------------------------------------------------------------------------------------
  const lines: { text: string; serial: number | null; kind: 'head' | 'table' | 'ctl' | 'text'; bodyAt?: number; deleted?: boolean }[] = [];
  const raw = model.sfileText().split('\n');
  if (raw[raw.length - 1] === '') raw.pop();
  // the delta table: which delta each of its lines belongs to
  let tableSerial: number | null = null;
  let bodyStart = raw.findIndex((l, i) => i > 0 && l.startsWith('\u0001T'));
  bodyStart = bodyStart < 0 ? raw.length : bodyStart + 1;
  raw.forEach((l, i) => {
    const shown = l.replace(/\u0001/g, '^A');
    if (i === 0) {
      lines.push({ text: shown, serial: null, kind: 'head' });
      return;
    }
    if (i < bodyStart) {
      const d = /^\u0001d \S \S+ \S+ \S+ \S+ (\d+)/.exec(l);
      if (l.startsWith('\u0001s')) {
        const next = raw[i + 1] ?? '';
        const dd = /^\u0001d \S \S+ \S+ \S+ \S+ (\d+)/.exec(next);
        tableSerial = dd ? Number(dd[1]) : null;
      }
      if (d) tableSerial = Number(d[1]);
      lines.push({ text: shown, serial: tableSerial, kind: 'table' });
      if (l === '\u0001e') tableSerial = null;
      return;
    }
    lines.push({ text: shown, serial: null, kind: l.startsWith('\u0001') ? 'ctl' : 'text', bodyAt: i - bodyStart });
  });
  // the body's owners and deletions
  const owners = bodyOwners(s);
  const delOpen: number[] = [];
  s.body.forEach((b, i) => {
    const ln = lines.find((x) => x.bodyAt === i);
    if (!ln) return;
    ln.serial = owners[i];
    if ('ctl' in b) {
      if (b.ctl === 'D') delOpen.push(b.serial);
      if (b.ctl === 'E') {
        const k = delOpen.indexOf(b.serial);
        if (k >= 0) delOpen.splice(k, 1);
      }
    } else if (delOpen.length) ln.deleted = true;
  });
  const walk = model.lastWalk;
  const kept = new Map<number, boolean>();
  if (walk) for (const st of walk.steps) if (st.kept !== null) kept.set(st.at, st.kept);

  const top = 48;
  const lh = Math.min(21, (H - top - 12) / Math.max(1, lines.length));
  const px = Math.max(9, Math.min(15, lh - 4));
  const leftW = W * 0.56;
  lines.forEach((ln, i) => {
    const y = top + i * lh + lh / 2;
    const c = color(ln.serial);
    if (ln.kind === 'text' || ln.kind === 'ctl') {
      ctx.fillStyle = c;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(14, y - lh / 2 + 1, leftW - 28, lh - 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = c;
      ctx.fillRect(14, y - lh / 2 + 1, 4, lh - 2);
    }
    const t = ln.text.length > 46 ? ln.text.slice(0, 45) + '…' : ln.text;
    const col = ln.kind === 'text' ? INK : ln.kind === 'head' ? DIM : c;
    text(t, 26, y, px, col, ln.kind === 'ctl');
    if (ln.deleted) {
      ctx.strokeStyle = '#e07a7a';
      ctx.lineWidth = 1.2;
      ctx.font = font(px);
      const w = ctx.measureText(t).width;
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(28 + w, y);
      ctx.stroke();
    }
    if (inside && ln.bodyAt !== undefined && kept.has(ln.bodyAt)) {
      const k = kept.get(ln.bodyAt)!;
      text(k ? '✓ kept' : '· dropped', leftW - 22, y, px - 1, k ? '#9fe870' : '#6a7078', false, 'right');
    }
  });

  // ---- the versions, the lock, the last rebuild ----------------------------------------------------------------------
  const rx = leftW + 10;
  text('The versions (deltas)', rx, top + 6, 16, INK, true);
  let y = top + 32;
  for (const d of s.deltas) {
    ctx.fillStyle = color(d.serial);
    ctx.fillRect(rx, y - 8, 14, 16);
    text(`${d.sid}  ${d.user}  ${d.date}`, rx + 22, y, 13, INK);
    y += 18;
    text(`+${d.stats.ins} −${d.stats.del} =${d.stats.unc}  ${d.comments.join(' ') || '(made by admin)'}`.slice(0, 44), rx + 22, y, 12, DIM);
    y += 24;
  }
  y += 6;
  text('The lock: /usr/proj/p.note', rx, y, 16, INK, true);
  y += 24;
  const p = model.pfile();
  if (!p.length) text('nobody is editing: get -e may take it', rx, y, 13, DIM);
  else
    for (const l of p) {
      const [got, nu, who] = l.split(' ');
      ctx.fillStyle = '#3a2c14';
      ctx.fillRect(rx - 4, y - 11, W - rx - 10, 42);
      text(l, rx + 2, y, 13, '#f0c060');
      text(`${who} is editing ${got} (it will be ${nu}): another get -e is refused`, rx + 2, y + 18, 11, DIM);
      y += 48;
    }
  const st = model.stats();
  y += 22;
  text('The last rebuild (get)', rx, y, 16, INK, true);
  y += 24;
  if (walk) {
    const sids = walk.applied.map((n) => s.deltas.find((d) => d.serial === n)?.sid ?? String(n));
    text(`${walk.sid}: applies ${sids.join(', ')}`, rx, y, 13, INK);
    y += 18;
    const keptN = walk.steps.filter((x) => x.kept === true).length;
    const dropped = walk.steps.filter((x) => x.kept === false).length;
    text(`${keptN} lines kept, ${dropped} dropped, in one pass`, rx, y, 12, DIM);
    y += 18;
  } else text('none yet', rx, y, 13, DIM);
  const last = st.rebuilt[st.rebuilt.length - 1];
  if (last) {
    y += 4;
    text(`printed ${last.sid}: ${last.exact ? 'exactly as it was made' : 'NOT as it was made'}`, rx, y, 13, last.exact ? '#9fe870' : '#e07a7a');
  }
  if (st.refusal) {
    y += 30;
    text('refused:', rx, y, 12, '#e07a7a', true);
    // broken at spaces, 44 characters a line at most
    const rows: string[] = [''];
    for (const word of st.refusal.split(' ')) {
      const cur = rows[rows.length - 1];
      if (cur && cur.length + 1 + word.length > 44) rows.push(word);
      else rows[rows.length - 1] = cur ? `${cur} ${word}` : word;
    }
    for (const r of rows.slice(0, 3)) {
      y += 15;
      text(r, rx, y, 11, '#e0a0a0');
    }
  }
  ctx.restore();
}

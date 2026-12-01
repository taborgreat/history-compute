/**
 * The scheduler board (the Inside lens): the processor's time as coloured
 * bars, one row per user, with the stretches spent swapping; the queues; what
 * is in core (the onion skin); and the last swap, whose program and machine
 * conditions were saved and whose restored. Drawn on a canvas from the
 * supervisor's timeline a few times a second.
 */
import type { Time } from '../../core/time';
import type { Segment, Session } from '../../systems/timeshare';
import type { G3Model } from './model';

const BG = '#14171c';
const INK = '#ece8dc';
const DIM = '#9aa1ab';
const SWAP = '#d9dde3';
export const OTHERS_COLOR = '#6f8fb3';
export const BACKGROUND_COLOR = '#5d646e';

const words = (n: number) => n.toLocaleString('en-US');
const secs = (t: Time) => `${(t / 1e6).toFixed(t < 10e6 ? 2 : 1)} s`;

interface Row {
  label: string;
  color: string;
  match: (s: Session | null) => boolean;
}

function rowsFor(model: G3Model): Row[] {
  const sup = model.sup;
  const rows: Row[] = model.seats
    .filter((st) => st.s)
    .map((st) => ({ label: `${st.label} ${st.index === 0 ? 'you' : st.index === 3 ? 'COLE' : st.account.name}`, color: st.color, match: (s: Session | null) => s === st.s }));
  if (model.heavyOn) rows.push({ label: 'HALE: ORBIT', color: '#b392f0', match: (s) => !!s && s.label === 'HALE' });
  if ((model.load?.count ?? 0) > 0) rows.push({ label: `${model.load!.count} others`, color: OTHERS_COLOR, match: (s) => !!s && s.synthetic && s.label !== 'HALE' && s !== sup.background });
  if (sup.background) rows.push({ label: 'background', color: BACKGROUND_COLOR, match: (s) => s === sup.background });
  return rows;
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, lh: number, maxLines = 4): number {
  const ws = text.split(' ');
  let line = '';
  let n = 0;
  for (const word of ws) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > w && line) {
      g.fillText(line, x, y + n * lh);
      n++;
      line = word;
      if (n >= maxLines) return y + n * lh;
    } else line = t;
  }
  if (line) {
    g.fillText(line, x, y + n * lh);
    n++;
  }
  return y + n * lh;
}

export function drawBoard(g: CanvasRenderingContext2D, W: number, H: number, model: G3Model, now: Time): void {
  const sup = model.sup;
  const v2 = model.version === 'v2';
  const span = 20e6;
  const t0 = now - span;
  g.fillStyle = BG;
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'middle';
  const pad = 28;
  const split = Math.round(W * 0.6);

  // ---- left: the processor's time --------------------------------------------------------------------------
  g.textAlign = 'left';
  g.fillStyle = INK;
  g.font = 'bold 34px Helvetica, Arial, sans-serif';
  g.fillText(`The ${model.machine.name}'s processor, the last 20 s`, pad, 34);
  g.font = '25px Helvetica, Arial, sans-serif';
  g.fillStyle = DIM;
  const run = sup.running;
  const sw = sup.swap;
  let line1 = 'idle';
  if (sw) {
    const w = sw.plan.transfers.filter((t) => t.dir === 'load' && t.what === 'program').reduce((a, t) => a + t.words, 0);
    line1 = `swapping ${sup.swapping!.label} in: ${words(w)} words, the processor waits`;
  } else if (run) line1 = run === sup.background ? 'running the background job: nobody is ready' : `running ${run.label}${v2 ? ` at level ${run.level}, up to ${secs(sup.policy.allotment(run))}` : `, a ${secs(sup.policy.allotment(run))} quantum`}`;
  g.fillText(line1, pad, 72);

  const rows = rowsFor(model);
  const labelW = 210;
  const x0 = pad + labelW;
  const x1 = split - pad;
  const top = 104;
  const bottom = H - 76;
  const rh = Math.min(52, (bottom - top) / Math.max(1, rows.length));
  const X = (t: Time) => x0 + ((t - t0) / span) * (x1 - x0);
  const segs: Segment[] = [];
  for (let i = sup.timeline.length - 1; i >= 0; i--) {
    const s = sup.timeline[i];
    if (s.t1 < t0) break;
    segs.push(s);
  }
  segs.push(...sup.openSegment());
  rows.forEach((row, r) => {
    const y = top + r * rh;
    g.fillStyle = r % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
    g.fillRect(x0, y, x1 - x0, rh - 3);
    g.textAlign = 'right';
    g.fillStyle = row.color;
    g.font = '25px Helvetica, Arial, sans-serif';
    g.fillText(row.label, x0 - 12, y + rh / 2);
    for (const s of segs) {
      if (!row.match(s.session)) continue;
      const a = X(Math.max(t0, s.t0));
      const b = X(Math.min(now, s.t1));
      if (b - a < 0.6) continue;
      if (s.kind === 'run') {
        g.fillStyle = row.color;
        g.fillRect(a, y + 4, b - a, rh - 11);
      } else if (s.kind === 'swap') {
        g.fillStyle = '#2b2f36';
        g.fillRect(a, y + 4, b - a, rh - 11);
        g.strokeStyle = SWAP;
        g.lineWidth = 2;
        g.save();
        g.beginPath();
        g.rect(a, y + 4, b - a, rh - 11);
        g.clip();
        for (let x = a - rh; x < b; x += 9) {
          g.beginPath();
          g.moveTo(x, y + rh - 7);
          g.lineTo(x + rh - 11, y + 4);
          g.stroke();
        }
        g.restore();
      }
    }
  });
  const axisY = top + rows.length * rh + 18;
  g.textAlign = 'center';
  g.font = '22px Helvetica, Arial, sans-serif';
  g.fillStyle = DIM;
  for (let k = 0; k <= 20; k += 5) g.fillText(k === 20 ? 'now' : `−${20 - k} s`, X(t0 + k * 1e6), axisY);
  g.textAlign = 'left';
  g.font = '22px Helvetica, Arial, sans-serif';
  g.fillText('solid: running · hatched: swapping in from ' + (v2 ? 'the drum or disk' : 'tape') + ', the processor waits · blank: waiting', pad, H - 30);

  // ---- right: the queues ---------------------------------------------------------------------------------------
  const rx = split + 10;
  const rw = W - rx - pad;
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(split - 6, 20);
  g.lineTo(split - 6, H - 20);
  g.stroke();
  g.fillStyle = INK;
  g.font = 'bold 28px Helvetica, Arial, sans-serif';
  g.fillText(v2 ? 'The queues: level, time allowed' : 'The queues (a simple round robin)', rx, 34);
  const queues = sup.policy.queues();
  let y = 72;
  g.font = '23px Helvetica, Arial, sans-serif';
  const qh = v2 ? 31 : 40;
  for (const q of queues) {
    g.fillStyle = q.members.length ? INK : DIM;
    g.fillText(v2 ? `L${q.level}  ${q.label.split(': ')[1]}` : q.label, rx, y);
    let mx = rx + (v2 ? 150 : 260);
    for (const m of q.members.slice(0, 9)) {
      g.fillStyle = m.synthetic && m.label !== 'HALE' ? OTHERS_COLOR : m.color;
      g.fillRect(mx, y - 11, 18, 22);
      mx += 22;
    }
    if (q.members.length > 9) {
      g.fillStyle = DIM;
      g.fillText(`+${q.members.length - 9}`, mx + 4, y);
    }
    y += qh;
  }

  // ---- right: core ----------------------------------------------------------------------------------------------
  y += 14;
  g.fillStyle = INK;
  g.font = 'bold 26px Helvetica, Arial, sans-serif';
  const size = sup.core.size;
  g.fillText(v2 ? `B-core: ${words(size)} words` : `Core for users: ${words(size)} words`, rx, y);
  y += 22;
  g.fillStyle = 'rgba(255,255,255,0.07)';
  g.fillRect(rx, y, rw, 30);
  for (const m of sup.core.map(sup.images())) {
    const s = m.image as Session;
    g.fillStyle = s === sup.background ? BACKGROUND_COLOR : s.synthetic && s.label !== 'HALE' ? OTHERS_COLOR : s.color;
    g.fillRect(rx + (m.lo / size) * rw, y + 2, Math.max(2, ((m.hi - m.lo) / size) * rw), 26);
  }
  y += 50;
  g.font = '21px Helvetica, Arial, sans-serif';
  g.fillStyle = DIM;
  g.fillText(v2 ? 'every program loaded at 0; only as much of the others dumped as it needs (the onion skin)' : 'one program in core at a time', rx, y);

  // ---- right: the last swap: state saved and restored -------------------------------------------------------------
  y += 40;
  let last: Segment | undefined;
  for (let i = sup.timeline.length - 1; i >= 0; i--)
    if (sup.timeline[i].kind === 'swap' && sup.timeline[i].transfers) {
      last = sup.timeline[i];
      break;
    }
  g.fillStyle = INK;
  g.font = 'bold 26px Helvetica, Arial, sans-serif';
  g.fillText('The last swap', rx, y);
  y += 32;
  g.font = '22px Helvetica, Arial, sans-serif';
  if (last?.transfers) {
    const out = last.transfers.filter((t) => t.dir === 'dump' && t.what === 'program');
    const inn = last.transfers.filter((t) => t.dir === 'load' && t.what === 'program');
    const name = (s: Session) => (s === sup.background ? 'background' : s.label);
    g.fillStyle = INK;
    y = wrap(g, `${secs(last.t1 - last.t0)}: saved ${out.map((t) => `${name(t.image as Session)} (${words(t.words)} words → ${t.device.id})`).join(', ') || 'nothing'}; restored ${inn.map((t) => `${name(t.image as Session)} (${words(t.words)} words ← ${t.device.id})`).join(', ') || 'nothing'}.`, rx, y, rw, 28, 4);
    g.fillStyle = DIM;
    wrap(g, 'With each program go its machine conditions: instruction counter, accumulator, MQ, index registers, and its open files, so it goes on exactly where it stopped.', rx, y + 6, rw, 28, 3);
  } else {
    g.fillStyle = DIM;
    g.fillText('none yet', rx, y);
  }
}

/**
 * The tree board: every directory and segment from the root down, with its
 * access control list, and the path last walked lit step by step (each
 * directory searched, and the entry at the end): green where it was allowed,
 * red where it was refused. In the Use lens it shows the tree and what the
 * user at the active terminal may do; Inside adds every list's entries.
 */
import type { FsNode, Step } from './fs';
import { pathOf } from './fs';
import type { G4Model } from './model';

const BG = '#14171c';
const INK = '#ece8dc';
const DIM = '#9aa1ab';
const OK = '#79d08a';
const NO = '#ef6b6b';

export function drawTree(g: CanvasRenderingContext2D, W: number, H: number, model: G4Model, inside: boolean): void {
  const fs = model.fs;
  g.fillStyle = BG;
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  const seat = model.seats[model.active];
  const user = seat.s.user ?? `${seat.user.person}.${seat.user.project}`;
  g.fillStyle = INK;
  g.font = 'bold 34px Helvetica, Arial, sans-serif';
  g.fillText('One tree for everyone: >udd>Alpha>Adams>notes', 28, 36);
  g.font = '23px Helvetica, Arial, sans-serif';
  g.fillStyle = DIM;
  g.fillText(`Modes r read · e search (dir) / execute · w write, change entries · a add entries.  Shown for ${user}.`, 28, 72);

  // the last walk
  const last = fs.walks.length ? fs.walks[fs.walks.length - 1] : null;
  const lit = new Map<FsNode, Step>();
  if (last) for (const st of last.walk.steps) lit.set(st.node, st);

  // rows: depth-first, the system library folded
  const rows: { n: FsNode; depth: number; folded?: number }[] = [];
  const visit = (n: FsNode, depth: number) => {
    if (n.name === 'system_library_standard') {
      rows.push({ n, depth, folded: n.children.length });
      return;
    }
    rows.push({ n, depth });
    for (const c of n.children) visit(c, depth + 1);
  };
  visit(fs.root, 0);
  const top = 108;
  const rh = Math.min(46, (H - top - 70) / rows.length);
  const xName = 40;
  const xMode = Math.round(W * 0.42);
  const xAcl = Math.round(W * 0.52);
  g.font = '20px Helvetica, Arial, sans-serif';
  g.fillStyle = DIM;
  g.fillText('entry', xName, top - 12);
  g.fillText('you may', xMode, top - 12);
  g.fillText(inside ? 'access control list (the most specific entry that matches decides)' : 'access control list', xAcl, top - 12);
  rows.forEach((row, i) => {
    const y = top + i * rh + rh / 2;
    const st = lit.get(row.n);
    if (st) {
      g.fillStyle = st.ok ? 'rgba(121,208,138,0.16)' : 'rgba(239,107,107,0.2)';
      g.fillRect(16, y - rh / 2 + 2, W - 32, rh - 4);
    }
    // tree lines
    const x = xName + row.depth * 34;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    if (row.depth > 0) {
      g.beginPath();
      g.moveTo(x - 20, y - rh / 2);
      g.lineTo(x - 20, y);
      g.lineTo(x - 6, y);
      g.stroke();
    }
    const n = row.n;
    const isDir = n.kind === 'dir';
    g.fillStyle = isDir ? '#e8b04a' : '#cfd6de';
    g.fillRect(x, y - 9, isDir ? 22 : 16, 18);
    g.font = `${isDir ? 'bold ' : ''}26px Helvetica, Arial, sans-serif`;
    g.fillStyle = st ? (st.ok ? OK : NO) : INK;
    const name = !n.parent ? '>' : n.added.length ? `${n.name} (${n.added.join(', ')})` : n.name;
    g.fillText(row.folded ? `${name}: ${row.folded} commands` : name, x + 30, y);
    // the user's mode
    const mine = fs.modeOf(n, user).mode;
    g.font = '24px Menlo, Consolas, monospace';
    g.fillStyle = mine ? INK : DIM;
    g.fillText(mine || 'null', xMode, y);
    // the list
    g.font = '21px Menlo, Consolas, monospace';
    const acl = n.acl.map((e) => `${e.mode || 'null'} ${e.who}`);
    const shown = inside ? acl : acl.slice(0, 2);
    g.fillStyle = DIM;
    g.fillText(shown.join('   ') + (!inside && acl.length > 2 ? '  …' : ''), xAcl, y);
  });
  // the walk, in words
  g.font = '23px Helvetica, Arial, sans-serif';
  if (last) {
    const w = last.walk;
    const steps = w.steps.map((s) => `${s.path === '>' ? '>' : s.path.split('>').pop()}: needs ${s.need}, has ${s.have || 'null'}${s.ok ? '' : ' REFUSED'}`).join(' → ');
    g.fillStyle = w.ok ? OK : w.error ? NO : DIM;
    const head = `${last.user} ${last.op}: ${last.path}`;
    g.fillText(`${head}   ${w.ok ? 'allowed' : (w.error ?? '')}`, 28, H - 52);
    g.fillStyle = DIM;
    g.font = '20px Helvetica, Arial, sans-serif';
    g.fillText(steps.length > 150 ? `${steps.slice(0, 147)}…` : steps, 28, H - 22);
  } else {
    g.fillStyle = DIM;
    g.fillText(`No path walked yet. Your home directory is ${pathOf(fs.child(fs.child(fs.child(fs.root, 'udd')!, 'Alpha')!, 'Adams')!)}.`, 28, H - 40);
  }
}

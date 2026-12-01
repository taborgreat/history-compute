/**
 * v3 on the bench: Prony's workshop as a model of a room. At the back, the
 * first section (mathematicians) and the second (planners); in front, the
 * third (workers) at their desks, each sheet's ink growing as its rows are
 * added. Behind the planners, the great board: the table as it is made,
 * sheet by sheet, a slip's rows struck through in red until they are added
 * again, a checked sheet's head in green.
 */
import * as THREE from 'three';
import type { ViewContext } from '../../contracts/station';
import type { PersonAction } from '../../contracts/view';
import { mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { fmtUnits, printed, type Person, type Rank, type Workshop } from './workshop';

export interface WorkshopView {
  readonly group: THREE.Group;
  update(): void;
  dispose(): void;
}

interface Seat {
  person: Person;
  figure: PersonFigureExt;
  ink: THREE.Mesh;
  paper: THREE.Mesh;
  doing: string;
  /** Inside: what this person is doing now. */
  tag: ReturnType<ViewContext['stage']['label']>;
}

const DESK_H = 0.108;

export function seatOf(rank: Rank, i: number): [number, number] {
  if (rank === 'mathematician') return [-0.92 + i * 0.13, -0.54];
  if (rank === 'planner') return [-0.1 + i * 0.13, -0.54];
  const row = Math.floor(i / 8);
  const col = i % 8;
  return [-0.77 + col * 0.22, -0.2 + row * 0.25];
}

export function buildWorkshopView(ctx: ViewContext, w: Workshop): WorkshopView {
  const { stage, people } = ctx;
  const g = new THREE.Group();
  g.name = 'workshop';
  stage.root.add(g);
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x2b2620, roughness: 0.8 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xa8281c, roughness: 0.7 });
  const seats: Seat[] = [];
  const counters: Record<Rank, number> = { mathematician: 0, planner: 0, worker: 0 };
  for (const p of w.people) {
    const [x, z] = seatOf(p.rank, counters[p.rank]++);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.1, DESK_H, 0.06), mat(p.rank === 'worker' ? 'wood' : 'walnut'));
    desk.position.set(x, DESK_H / 2, z + 0.085);
    desk.castShadow = desk.receiveShadow = true;
    g.add(desk);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.001, 0.036), mat('paper'));
    paper.position.set(x, DESK_H + 0.0006, z + 0.082);
    g.add(paper);
    const ink = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.0012, 1), inkMat);
    ink.position.set(x, DESK_H + 0.0012, z + 0.082);
    ink.scale.z = 0.0001;
    g.add(ink);
    const role = p.rank === 'planner' ? 'seated clerk' : 'seated';
    const color = p.rank === 'mathematician' ? '#3d3a52' : p.rank === 'planner' ? '#4b5a3e' : undefined;
    const figure = people.figure({ name: p.name, role, color, position: [x, 0, z], label: p.rank !== 'worker' || counters.worker <= 2 }) as PersonFigureExt;
    figure.setSeated(true);
    const anchor = new THREE.Object3D();
    anchor.position.set(x, 0.27, z + 0.04);
    g.add(anchor);
    const tag = stage.label(anchor, '', { inside: true, className: 'm7-task' });
    seats.push({ person: p, figure, ink, paper, doing: '', tag });
  }

  // section names
  const labels: ReturnType<typeof stage.label>[] = [];
  const tag = (text: string, x: number, z: number) => {
    const a = new THREE.Object3D();
    a.position.set(x, 0.34, z);
    g.add(a);
    labels.push(stage.label(a, text, { className: 'm7-place' }));
  };
  const span = (rank: Rank) => {
    const xs = w.people.filter((p) => p.rank === rank).map((_, i) => seatOf(rank, i)[0]);
    return xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  };
  tag('First section: the mathematicians', span('mathematician'), -0.54);
  tag('Second section: the planners', span('planner'), -0.54);
  tag('Third section: the workers, who only add', 0, -0.06);

  // the great board behind the planners
  const board = stage.surface({ width: 0.84, height: 0.32, pxPerMetre: 1700, name: 'the table being made' });
  board.mesh.position.set(0.32, 0.3, -0.67);
  g.add(board.mesh);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.012), mat('walnut'));
  frame.position.set(0.32, 0.3, -0.678);
  frame.castShadow = true;
  g.add(frame);
  for (const dx of [-0.36, 0.36]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.02), mat('walnut'));
    leg.position.set(0.32 + dx, 0.075, -0.68);
    g.add(leg);
  }
  let boardSig = '';
  const drawBoard = () => {
    const sig = w.sheets.map((s) => `${s.status}:${s.written.length}:${s.found?.row ?? ''}`).join('|') + w.phase + w.copied;
    if (sig === boardSig) return;
    boardSig = sig;
    const { ctx: x, canvas } = board;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = '#efe6cd';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#2a2218';
    x.font = `600 ${Math.round(H * 0.055)}px Georgia, serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const c = w.config;
    x.fillText(`Logarithms of ${c.first} to ${c.first + c.rows - 1}, to seven places`, W / 2, H * 0.05);
    const n = Math.max(1, Math.ceil(c.rows / c.sheetRows));
    const colW = W / n;
    const top = H * 0.16;
    const lh = (H - top - H * 0.02) / c.sheetRows;
    for (let k = 0; k < n; k++) {
      const s = w.sheets[k];
      const cx = colW * (k + 0.5);
      const head = !s ? 'not planned' : s.status === 'done' ? 'checked ✓' : s.status;
      x.fillStyle = !s ? '#d8ccb0' : s.status === 'done' ? '#bfe0b4' : s.status === 'to redo' || s.status === 'redoing' ? '#f0b4a8' : '#e6d8b8';
      x.fillRect(colW * k + 2, H * 0.09, colW - 4, H * 0.055);
      x.fillStyle = '#2a2218';
      x.font = `${Math.round(H * 0.032)}px Georgia, serif`;
      x.fillText(`sheet ${k + 1}: ${head}`, cx, H * 0.118);
      if (!s) continue;
      x.font = `${Math.round(lh * 0.78)}px "Courier New", monospace`;
      // each sheet shows its own rows 0 … rows − 1 (its last row is the next sheet's first)
      for (let r = 0; r < s.rows; r++) {
        const row = s.written[r];
        const y = top + lh * (r + 0.5);
        if (!row) continue;
        x.fillStyle = '#1e1912';
        x.fillText(fmtUnits(printed(row[0]) * 10n ** 7n, 7), cx, y);
      }
      if (s.found && (s.status === 'to redo' || s.status === 'redoing')) {
        // the differences showed a slip after this row: the rows below were struck out and are added again
        const y = top + lh * (s.found.row + 1);
        x.strokeStyle = '#b0261a';
        x.lineWidth = 3;
        x.beginPath();
        x.moveTo(colW * k + 6, y);
        x.lineTo(colW * (k + 1) - 6, y);
        x.stroke();
        x.fillStyle = '#b0261a';
        x.font = `italic ${Math.round(lh * 0.7)}px Georgia, serif`;
        x.fillText('again from here', cx, y + lh * 0.6);
        x.font = `${Math.round(lh * 0.78)}px "Courier New", monospace`;
      }
    }
    board.update();
  };

  return {
    group: g,
    update() {
      drawBoard();
      const now = w.sim.now;
      for (const s of seats) {
        const t = s.person.task;
        let doing: PersonAction = 'idle';
        if (t) {
          if (t.kind === 'formulas') doing = (s.person.id + Math.floor(now / 6e8)) % 2 ? 'think' : 'write';
          else if (t.kind === 'check') doing = 'read';
          else doing = 'write';
        }
        if (doing !== s.doing) {
          s.doing = doing;
          s.figure.do(doing);
        }
        // the ink on a worker's sheet grows as rows are added
        let fill = 0;
        let red = false;
        if (s.person.rank === 'worker' && t?.kind === 'add') {
          const sheet = w.sheets[t.sheet];
          fill = sheet ? (sheet.written.length - 1) / sheet.rows : 0;
          red = !!sheet && sheet.redos > 0;
        } else if (t) fill = Math.min(1, (now - t.from) / Math.max(1, t.to - t.from));
        // Inside: each person's work, in words
        const sheetNo = t && t.sheet >= 0 ? t.sheet + 1 : 0;
        const sh = t && t.sheet >= 0 ? w.sheets[t.sheet] : null;
        const words = !t
          ? s.person.rank === 'worker' ? 'waiting' : 'idle'
          : t.kind === 'formulas'
            ? 'the formulas'
            : t.kind === 'prepare'
              ? `preparing sheet ${sheetNo}`
              : t.kind === 'check'
                ? `checking sheet ${sheetNo}`
                : t.kind === 'copy'
                  ? `copying fair: ${w.copied}`
                  : `sheet ${sheetNo} · row ${Math.max(0, (sh?.written.length ?? 1) - 1)}${sh && sh.redos ? ' again' : ''}`;
        s.tag.set(words);
        s.ink.scale.z = Math.max(0.0001, fill * 0.032);
        s.ink.position.z = s.paper.position.z - 0.016 + (fill * 0.032) / 2;
        s.ink.material = red ? redMat : inkMat;
      }
    },
    dispose() {
      for (const s of seats) {
        s.figure.dispose();
        s.tag.dispose();
      }
      for (const l of labels) l.dispose();
      inkMat.dispose();
      redMat.dispose();
    },
  };
}

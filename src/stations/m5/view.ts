/**
 * M5's bench: the merchant's counting table with the board (or the bead
 * frame) at full size, his account book open beside it, and in v2 the clerk
 * at his page adding the same entries in writing, carries and all. A strip
 * map shows the letter's voyage to Bugia. The merchant and the clerk are
 * figurines.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView, PersonAction } from '../../contracts/view';
import { formatDuration } from '../../core/time';
import { toRoman } from '../../parts/abacus/roman';
import { buildBeadFrameView, buildCountingBoardView } from '../../parts/abacus/view';
import { mat } from '../../parts/materials';
import { h } from '../../ui/dom';
import { perDigit, type M5Model } from './model';
import { digitCount, PLACE_NAMES, total } from './written';
import './m5.css';

const TOP = 0.085;

export function buildM5View(ctx: ViewContext, model: M5Model): StationView {
  const { stage, people, hud, sim, courier } = ctx;
  const root = stage.root;
  const v2 = model.version === 'v2';
  const now = () => sim.now;
  const disposers: (() => void)[] = [];

  // --- the counting table ------------------------------------------------------------------------------------
  const table = new THREE.Group();
  table.name = 'counting-table';
  table.position.set(v2 ? -0.32 : -0.05, 0, 0.02);
  root.add(table);
  table.add(box(0.74, 0.012, 0.5, 0, TOP - 0.006, 0, mat('wood')));
  for (const [x, z] of [
    [-0.34, -0.22],
    [0.34, -0.22],
    [-0.34, 0.22],
    [0.34, 0.22],
  ])
    table.add(box(0.025, TOP - 0.012, 0.025, x, (TOP - 0.012) / 2, z, mat('walnut')));
  const boardView = buildCountingBoardView(stage, model.board, { name: 'counting-board', width: 0.5, depth: 0.42, now, anim: () => model.reckoner.anim });
  boardView.object.position.set(0.05, TOP, 0.02);
  table.add(boardView.object);
  const frameView = buildBeadFrameView(stage, model.frame, { name: 'bead-frame', width: 0.36, now, anim: () => model.reckoner.beadAnim });
  frameView.object.position.set(0.05, TOP, 0.02);
  table.add(frameView.object);

  const merchant = people.figure({ name: v2 ? 'the merchant (on the board)' : 'the merchant', role: 'seated merchant', position: [table.position.x + 0.05, 0, -0.34], color: '#7a2f24' });
  merchant.setSeated(true);
  merchant.object.name = 'merchant';

  // the account book, open on a lectern at the merchant's left
  const book = new THREE.Group();
  book.name = 'account-book';
  book.position.set(v2 ? -0.92 : -0.68, 0, 0.12);
  root.add(book);
  const bookPage = stage.surface({ width: 0.3, height: 0.4, pxPerMetre: 2600, name: 'account-page' });
  bookPage.mesh.rotation.x = -Math.PI / 2 + 0.45;
  bookPage.mesh.position.set(0, 0.075 + 0.2 * Math.sin(0.45), 0);
  const rest = box(0.33, 0.012, 0.42, 0, 0.075 + 0.2 * Math.sin(0.45) - 0.008, -0.003, mat('walnut'));
  rest.rotation.x = 0.45;
  book.add(rest, bookPage.mesh, box(0.04, 0.08, 0.2, -0.13, 0.04, -0.02, mat('walnut')), box(0.04, 0.08, 0.2, 0.13, 0.04, -0.02, mat('walnut')));

  // --- v2: the clerk's page ----------------------------------------------------------------------------------------
  let page: CanvasSurface | null = null;
  let clerk: ReturnType<typeof people.figure> | null = null;
  if (v2) {
    const desk = new THREE.Group();
    desk.name = 'written-page';
    desk.position.set(0.48, 0, 0.04);
    root.add(desk);
    desk.add(box(0.46, 0.012, 0.5, 0, TOP - 0.006, 0, mat('wood')));
    for (const [x, z] of [
      [-0.2, -0.22],
      [0.2, -0.22],
      [-0.2, 0.22],
      [0.2, 0.22],
    ])
      desk.add(box(0.025, TOP - 0.012, 0.025, x, (TOP - 0.012) / 2, z, mat('walnut')));
    page = stage.surface({ width: 0.3, height: 0.42, pxPerMetre: 2600, name: 'written-page-sheet' });
    page.mesh.rotation.x = -Math.PI / 2;
    page.mesh.position.set(0, TOP + 0.002, 0.02);
    desk.add(page.mesh);
    clerk = people.figure({ name: 'the clerk (on paper)', role: 'seated clerk', position: [0.48, 0, -0.32], color: '#3c5a48' });
    clerk.setSeated(true);
    clerk.object.name = 'clerk';
    stage.tagPart(desk, 'written-page', () => ({
      column: model.pen?.step ? (model.pen.step.place >= 0 ? PLACE_NAMES[model.pen.step.place] : 'the check') : '—',
      'steps done': model.pen?.done ?? 0,
      'figures written': [...(model.pen?.written.values() ?? [])].length,
    }));
  }

  // --- interaction: a hand on the board ------------------------------------------------------------------------------
  stage.interact(boardView.object, {
    cursor: 'pointer',
    onClick: (e) => {
      if (model.config.board !== 'lines' || model.reckoner.busy) return;
      const local = boardView.object.worldToLocal(e.point.clone());
      const spot = boardView.spotAt(local);
      if (!spot) return;
      // on a counter: take it up; on the bare board: put one down
      const onCounter = e.point.y > boardView.object.getWorldPosition(new THREE.Vector3()).y + 0.019;
      if (onCounter) model.take(spot.place, spot.spot);
      else model.put(spot.place, spot.spot);
    },
  });

  // --- HUD --------------------------------------------------------------------------------------------------------
  const left = hud.panel({ title: 'The accounts', corner: 'tl', className: 'm5-hud' });
  const note = h('div', { class: 'm5-note' });
  left.append(note);
  const btnBoard = hud.button(left, 'Total on the board', () => model.totalOnBoard(), { primary: true });
  const btnPaper = v2 ? hud.button(left, 'Total on paper', () => model.totalOnPaper(), { primary: true }) : null;
  const btnReduce = hud.button(left, 'Reduce the board', () => model.reduce(), { title: 'Five on a line make one in the space above; two in a space carry one' });
  const btnSend = hud.button(left, 'Write and send the letter', () => {
    if (model.question && !model.question.answered) model.answer();
    model.sendLetter();
  });
  const setLetter = hud.readout(left, 'Letter', '—');
  const right = hud.panel({ title: 'The timer', corner: 'tr', className: 'm5-hud' });
  const setEntries = hud.readout(right, 'Entries', '');
  const setBoardT = hud.readout(right, model.config.board === 'lines' ? 'Board' : 'Beads', '—');
  const setPaperT = v2 ? hud.readout(right, 'Paper', '—') : null;
  const setReads = hud.readout(right, 'The board reads', '');
  const setSame = v2 ? hud.readout(right, 'Same total?', '—') : null;

  // --- views ----------------------------------------------------------------------------------------------------------
  stage.addView('The counting house', { position: [0, 1.02, 0.98], target: [0, 0.08, -0.02] });
  stage.addView('The board', { position: [table.position.x + 0.05, 0.62, 0.52], target: [table.position.x + 0.05, 0.09, 0.04] });
  stage.addView('The account book', { position: [book.position.x, 0.46, 0.62], target: [book.position.x, 0.14, 0.1] });
  if (v2) stage.addView('The written page', { position: [0.48, 0.6, 0.48], target: [0.48, 0.09, 0.04] });
  stage.setView('The counting house', false);

  // --- every frame ------------------------------------------------------------------------------------------------------
  let journey: JourneyView | null = null;
  let journeyKey = -1;
  let bookKey = '';
  let pageKey = '';
  let mAct = '';
  let cAct = '';
  let inside = stage.mode === 'inside';
  stage.onMode((m) => {
    inside = m === 'inside';
    boardView.setInside(inside);
    pageKey = '';
  });
  boardView.setInside(inside);

  const frameFn = () => {
    const r = model.reckoner;
    const lines = model.config.board === 'lines';
    boardView.object.visible = lines;
    frameView.object.visible = !lines;
    if (lines) boardView.update();
    else frameView.update();

    // the merchant: reading the entry, then his hand on the counters
    const a = r.anim ?? r.beadAnim;
    const wantM: PersonAction = r.busy ? (a ? 'press' : 'read') : 'idle';
    if (wantM !== mAct) {
      mAct = wantM;
      merchant.do(
        wantM,
        wantM === 'press'
          ? {
              drive: () => {
                const x = model.reckoner.anim ?? model.reckoner.beadAnim;
                if (!x) return 0;
                const u = (sim.now - x.t0) / Math.max(1, x.t1 - x.t0);
                return u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
              },
            }
          : undefined,
      );
    }
    if (clerk && model.pen) {
      const s = model.pen.step;
      const wantC: PersonAction = model.pen.busy ? (s && (s.kind === 'write' || s.kind === 'write-carry') ? 'write' : 'think') : model.letter.phase === 'writing' ? 'write' : 'idle';
      if (wantC !== cAct) {
        cAct = wantC;
        clerk.do(wantC);
      }
    } else if (model.letter.phase === 'writing' && mAct !== 'write') {
      mAct = 'write';
      merchant.do('write');
    }

    // the account book: the entry being read lights up
    const bk = `${r.entryIndex}|${model.entries.length}|${model.entries[0]?.amount}`;
    if (bk !== bookKey) {
      bookKey = bk;
      drawBook(bookPage, model, r.entryIndex);
    }
    // the written page
    if (page && model.pen) {
      const pk = `${model.pen.done}|${model.pen.phase}|${inside}|${model.entries[0]?.amount}`;
      if (pk !== pageKey) {
        pageKey = pk;
        drawPage(page, model, inside);
      }
    }

    // the voyage to Bugia
    const L = model.letter;
    if (L.journey && L.journey.departsAt !== journeyKey) {
      journeyKey = L.journey.departsAt;
      journey?.dispose();
      journey = people.journey({ ...L.journey, position: [0.0, 0, 0.5] });
    }

    // HUD
    const q = model.question;
    note.textContent = q ? (q.answered ? `Answered: “${clip(courier.message?.text ?? '', 110)}”` : 'Your partner at Bugia asks for the total of the twenty entries.') : `Twenty entries, ${digitCount(model.entries)} figures.`;
    btnBoard.disabled = r.busy;
    btnBoard.textContent = r.phase === 'done' ? 'Total on the board again' : 'Total on the board';
    if (btnPaper && model.pen) {
      btnPaper.disabled = model.pen.busy;
      btnPaper.textContent = model.pen.phase === 'done' ? 'Total on paper again' : 'Total on paper';
    }
    btnReduce.disabled = r.busy || !lines || model.board.reduced;
    const canAnswer = !q || q.answered || (v2 ? model.pen?.result != null : r.result !== null);
    btnSend.textContent = q && !q.answered ? 'Answer and send the total' : 'Write and send the letter';
    btnSend.disabled = !canAnswer || L.busy || L.phase === 'on the road' || L.phase === 'waiting for morning' || courier.allSent;
    setLetter(L.phase === 'on the road' && L.journey ? `at sea, ${formatDuration(Math.max(0, L.journey.arrivesAt - sim.now))} to go` : L.phase === 'writing' ? `writing: ${Array.from(L.written).length} letters` : L.phase);
    const d = digitCount(model.entries);
    setEntries(`20, ${d} figures, total ${total(model.entries)}`);
    setBoardT(r.busy ? `${formatDuration(sim.now - (r.startedAt ?? sim.now))}, entry ${r.entryIndex + 1}` : r.took !== null ? `${formatDuration(r.took)} · ${perDigit(r.took, d)}` : '—');
    if (setPaperT && model.pen) {
      const pen = model.pen;
      setPaperT(pen.busy ? `${formatDuration(sim.now - (pen.startedAt ?? sim.now))}, the ${pen.step && pen.step.place >= 0 ? PLACE_NAMES[pen.step.place] : 'check'}` : pen.took !== null ? `${formatDuration(pen.took)} · ${perDigit(pen.took, d)}` : '—');
    }
    const val = r.value();
    setReads(`${val}${lines && !model.board.reduced ? ' (reduce!)' : ''}${v2 ? '' : ` · ${toRoman(val)}`}`);
    if (setSame) {
      const a1 = r.result;
      const b1 = model.pen?.result ?? null;
      setSame(a1 !== null && b1 !== null ? (a1 === b1 ? `yes: ${a1}` : `no: ${a1} and ${b1}`) : '—');
    }
  };

  return {
    frame: frameFn,
    dispose() {
      journey?.dispose();
      boardView.dispose();
      frameView.dispose();
      for (const x of disposers) x();
    },
  };
}

// --- the pages ----------------------------------------------------------------------------------------------------

function drawBook(s: CanvasSurface, model: M5Model, reading: number): void {
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#ead8aa';
  c.fillRect(0, 0, w, hh);
  const v1 = model.version === 'v1';
  c.fillStyle = '#7a1f14';
  c.font = `bold ${Math.round(hh * 0.036)}px Georgia, serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(v1 ? 'Ratio mercium · the season’s goods' : 'The season’s goods, in bezants', w / 2, hh * 0.045);
  const top = hh * 0.1;
  const rowH = (hh * 0.86) / model.entries.length;
  model.entries.forEach((e, i) => {
    const y = top + rowH * (i + 0.5);
    if (i === reading) {
      c.fillStyle = 'rgba(201,162,74,0.55)';
      c.fillRect(w * 0.03, y - rowH / 2, w * 0.94, rowH);
    }
    c.fillStyle = '#2a1a0c';
    c.font = `${Math.round(rowH * 0.56)}px Georgia, serif`;
    c.textAlign = 'left';
    c.fillText(`${i + 1}. ${e.item}`, w * 0.06, y);
    c.textAlign = 'right';
    c.fillStyle = '#1a1208';
    c.font = `${v1 ? '' : 'bold '}${Math.round(rowH * 0.6)}px Georgia, serif`;
    c.fillText(v1 ? toRoman(e.amount) : String(e.amount), w * 0.95, y);
  });
  s.update();
}

/** The clerk's page: the entries in columns, units under units, the carries over the columns, the total under the line. */
function drawPage(s: CanvasSurface, model: M5Model, inside: boolean): void {
  const pen = model.pen!;
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#f2ead6';
  c.fillRect(0, 0, w, hh);
  const n = model.entries.length;
  const rowH = (hh * 0.74) / (n + 3);
  const colW = w * 0.075;
  const right = w * 0.86;
  const xOf = (place: number) => right - place * colW;
  const top = hh * 0.1;
  const step = pen.step;
  const col = pen.busy && step ? step.place : -2;
  // the column being added
  if (col >= 0) {
    c.fillStyle = 'rgba(201,162,74,0.28)';
    c.fillRect(xOf(col) - colW * 0.95, top - rowH * 0.9, colW * 0.95, rowH * (n + 3));
  }
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  c.font = `${Math.round(rowH * 0.7)}px Georgia, serif`;
  model.entries.forEach((e, i) => {
    const y = top + rowH * (i + 1) - rowH / 2;
    const digits = String(e.amount);
    for (let k = 0; k < digits.length; k++) {
      const place = digits.length - 1 - k;
      const added = pen.steps.slice(0, pen.done).some((st) => st.kind === 'add' && st.place === place && st.line === i + 1);
      c.fillStyle = added && pen.busy && place === col ? '#7a1f14' : '#1b1610';
      c.fillText(digits[k], xOf(place) - colW * 0.12, y);
    }
    if (inside) {
      c.textAlign = 'left';
      c.fillStyle = '#2d5a3a';
      c.font = `${Math.round(rowH * 0.5)}px Georgia, serif`;
      c.fillText(model.entries[i].item, w * 0.06, y);
      c.font = `${Math.round(rowH * 0.7)}px Georgia, serif`;
      c.textAlign = 'right';
    }
  });
  // the line under the entries
  const lineY = top + rowH * n + rowH * 0.15;
  c.strokeStyle = '#1b1610';
  c.lineWidth = Math.max(2, rowH * 0.06);
  c.beginPath();
  c.moveTo(xOf(6), lineY);
  c.lineTo(right + colW * 0.2, lineY);
  c.stroke();
  // the total, figure by figure as written
  for (const [place, d] of pen.written) {
    c.fillStyle = '#1b1610';
    c.font = `bold ${Math.round(rowH * 0.78)}px Georgia, serif`;
    c.fillText(String(d), xOf(place) - colW * 0.12, lineY + rowH * 0.75);
  }
  // the carries, small, over their columns
  for (const [place, d] of pen.carried) {
    c.fillStyle = '#9c2b22';
    c.font = `${Math.round(rowH * 0.5)}px Georgia, serif`;
    c.fillText(String(d), xOf(place) - colW * 0.08, top - rowH * 0.55);
  }
  // the running sum of the column, in the margin (what the clerk holds in his head)
  if (step && pen.busy && step.place >= 0) {
    c.textAlign = 'left';
    c.fillStyle = '#5a4630';
    c.font = `italic ${Math.round(rowH * 0.55)}px Georgia, serif`;
    c.fillText(`${PLACE_NAMES[step.place]}: ${step.note}`, w * 0.06, hh * 0.93);
  } else if (pen.phase === 'done') {
    const last = pen.steps[pen.steps.length - 1];
    c.textAlign = 'left';
    c.fillStyle = '#2d5a3a';
    c.font = `italic ${Math.round(rowH * 0.55)}px Georgia, serif`;
    c.fillText(`The check by nines: ${last.note.replace(/^the /, '')}`, w * 0.06, hh * 0.93, w * 0.9);
  }
  s.update();
}

function box(w: number, hh: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
  b.position.set(x, y, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

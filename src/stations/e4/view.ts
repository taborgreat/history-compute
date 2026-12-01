/**
 * E4's bench. Back left: two UNISERVOs (scale models), Uniservo 1 with the
 * archive on its metal tape, Uniservo 2 with a blank reel for the new tape an
 * update writes; back right: IBM's 350 disk file (a scale model), fifty disks
 * turning behind its glass, the access arm riding beside them. Front: the
 * typist at the Unityper (or the keypunch) who keys new messages in, and the
 * race board: the same lookup on both, timed.
 *
 * Inside: the tape under the head magnified, its eight channels of
 * magnetized patches going by; on the disk, the track under the head with its
 * record places, the one being read lit.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { fmtAddress } from '../../parts/disk-drive/model';
import { buildDiskFileView } from '../../parts/disk-drive/view';
import { buildTapeDriveView } from '../../parts/tape-drive/view';
import { block, type V3 } from '../../parts/wire/view';
import { ITEMS_PER_BLOCK } from './archive';
import type { E4Model, Job } from './model';
import './e4.css';

const SCALE = 0.32;
const TAPE1_AT: V3 = [-1.02, 0, -0.32];
const TAPE2_AT: V3 = [-0.74, 0, -0.32];
const DISK_AT: V3 = [0.42, 0, -0.26];
const DESK_AT: V3 = [-0.42, 0, 0.26];
const BOARD_AT: V3 = [0.18, 0, 0.3];

function fmtS(t: number): string {
  return t >= 1e6 ? `${(t / 1e6).toFixed(2)} s` : `${(t / 1000).toFixed(0)} ms`;
}

export function buildE4View(ctx: ViewContext, model: E4Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const m = model;
  const labels: ReturnType<typeof stage.label>[] = [];
  const offs: (() => void)[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'e4-tag', inside = false) => {
    // a label hides while a machine stands between it and you (the stage's occlusion)
    const l = stage.label(obj, text, { offset, className, inside, occlude: true });
    labels.push(l);
    return l;
  };

  // ---- the tape drives ----------------------------------------------------------------------------------------------
  const t1 = buildTapeDriveView(stage, m.tape, { name: 'uniservo-1', scale: SCALE, wanted: () => (m.wanted === null ? null : Math.floor(m.wanted / ITEMS_PER_BLOCK)) });
  t1.object.position.set(...TAPE1_AT);
  stage.root.add(t1.object);
  label(t1.object, 'Uniservo 1 · the archive', [0, 0.43, 0], 'e4-title');
  const t2 = buildTapeDriveView(stage, m.tape2, { name: 'uniservo-2', scale: SCALE });
  t2.object.position.set(...TAPE2_AT);
  stage.root.add(t2.object);
  label(t2.object, 'Uniservo 2 · a blank reel', [0, 0.43, 0], 'e4-title');

  // ---- the disk file ------------------------------------------------------------------------------------------------
  const df = buildDiskFileView(stage, m.disk, { name: 'disk-file', scale: SCALE, wanted: () => (m.wanted === null ? null : m.addressOf(m.wanted)) });
  df.object.position.set(...DISK_AT);
  stage.root.add(df.object);
  label(df.object, 'IBM 350 · 50 disks, 24 in across', [0.064, 0.33, 0], 'e4-title');
  const armTag = label(df.armTip, '', [0, 0.02, 0], 'e4-tag');

  // ---- the typist's desk: the Unityper (UNIVAC) or the keypunch (the 305) ------------------------------------------------------
  const desk = new THREE.Group();
  desk.name = 'typist-desk';
  desk.position.set(...DESK_AT);
  stage.root.add(desk);
  desk.add(block(0.3, 0.05, 0.18, 'walnut'));
  const machine = block(0.16, 0.07, 0.11, m.version === 'v1' ? 'enamel-grey' : 'enamel-cream');
  machine.position.set(0, 0.05, -0.02);
  desk.add(machine);
  const keys = block(0.13, 0.012, 0.05, 'bakelite');
  keys.position.set(0, 0.05, 0.055);
  desk.add(keys);
  label(desk, m.version === 'v1' ? 'the Unityper: keys onto tape' : 'the keypunch: keys onto cards for the 305', [0, 0.16, 0], 'e4-title');
  const typist = people.figure({ name: m.version === 'v1' ? 'the typist' : 'the keypunch operator', role: 'clerk', position: [DESK_AT[0], 0, DESK_AT[2] + 0.17] });
  typist.setSeated(true);
  typist.object.rotation.y = Math.PI;
  // you, at the race board: you read the record when it comes back
  const you = people.figure({ name: 'you', role: 'clerk', position: [BOARD_AT[0] - 0.32, 0, BOARD_AT[2] + 0.06] });
  you.object.rotation.y = Math.PI * 0.85;

  // ---- the race board --------------------------------------------------------------------------------------------------
  const boardG = new THREE.Group();
  boardG.name = 'timer';
  boardG.position.set(...BOARD_AT);
  stage.root.add(boardG);
  const board = stage.surface({ width: 0.46, height: 0.16, pxPerMetre: 2600, emissive: true, name: 'the race board' });
  board.mesh.position.set(0, 0.11, 0);
  board.mesh.rotation.x = -0.35;
  boardG.add(board.mesh);
  const frame = block(0.47, 0.17, 0.01, 'enamel-black');
  frame.position.set(0, 0.025, -0.008);
  frame.rotation.x = -0.35;
  boardG.add(frame);
  const leg = block(0.03, 0.04, 0.03, 'enamel-black');
  leg.position.set(0, 0, -0.03);
  boardG.add(leg);
  stage.tagPart(boardG, 'disk-drive', () => m.state(), { name: 'The race board', rule: 'The same lookup on the tape and on the disk, timed by the bench’s clock: how many blocks the tape has read so far, where the disk’s arm is going.' });

  // ---- cameras -------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [-0.18, 0.9, 1.12], target: [-0.18, 0.1, -0.12] });
  stage.addView('The tapes', { position: [-0.88, 0.3, 0.42], target: [-0.88, 0.2, -0.32] });
  stage.addView('The disk file', { position: [0.44, 0.32, 0.4], target: [0.44, 0.1, -0.26] });
  stage.addView('The arm', { position: [0.58, 0.2, 0.08], target: [0.48, 0.1, -0.26] });
  stage.addView('The race', { position: [0.18, 0.32, 0.72], target: [0.18, 0.1, 0.3] });
  stage.setView(m.version === 'v1' ? 'The tapes' : 'The disk file', false);

  // ---- HUD ---------------------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'The same lookup, on tape and on disk', corner: 'tr', className: 'e4-hud' });
  const rWant = hud.readout(p, 'Wanted', '');
  const rTape = hud.readout(p, 'Tape', '');
  const rDisk = hud.readout(p, 'Disk', '');
  const march = () => m.recordOf({ year: m.today.year, month: 3, day: 14 });
  const findMarch = () => !m.busy('tape') && !m.busy('disk') && m.findBoth(march());
  const find900 = () => !m.busy('tape') && !m.busy('disk') && m.findBoth(900);
  const updateIt = () => {
    if (m.busy('tape') || m.busy('disk')) return;
    const n = m.wanted ?? march();
    m.update('tape', n, 'THE SPOOLS NOW SHIP ON 9 MAY - BEN');
    m.update('disk', n, 'THE SPOOLS NOW SHIP ON 9 MAY - BEN');
  };
  hud.button(p, 'Find last March’s note on both (F)', findMarch, { primary: true });
  hud.button(p, 'Find record 900 on both (9)', find900);
  hud.button(p, 'Change the wanted record on both (U)', updateIt, { title: 'On tape, a whole new tape is written; on the disk, one record is rewritten in place' });
  stage.keys.on('f', { down: (e) => !e.repeat && findMarch() });
  stage.keys.on('9', { down: (e) => !e.repeat && find900() });
  stage.keys.on('u', { down: (e) => !e.repeat && updateIt() });
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="e4-legend" style="display:flex;flex-direction:column;gap:3px;font-size:11.5px">
    <div><span style="display:inline-block;width:9px;height:9px;background:#e0504a;margin-right:6px"></span>a patch magnetized one way: a pulse</div>
    <div><span style="display:inline-block;width:9px;height:9px;background:#3a6ad0;margin-right:6px"></span>the other way: the erase polarity</div>
    <div><span style="display:inline-block;width:9px;height:9px;background:#ffd27a;margin-right:6px"></span>the block (or record) wanted</div>
    <div><span style="display:inline-block;width:9px;height:9px;background:#6fd3ff;margin-right:6px"></span>the record under the head, being read</div></div>`;

  let inside = stage.mode === 'inside';
  const onMode = (mode: string) => {
    inside = mode === 'inside';
    t1.setInside(inside);
    t2.setInside(inside);
    df.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);
  offs.push(m.tape.done.on(() => audio.play('thunk', { volume: 0.12, pitch: 1.6 })));
  offs.push(m.disk.done.on(() => audio.play('relay', { volume: 0.25 })));

  // ---- the race board, drawn ---------------------------------------------------------------------------------------------------
  const last = (medium: 'tape' | 'disk'): Job | null => [...m.jobs].reverse().find((j) => j.medium === medium) ?? null;
  let boardSig = '';
  const drawBoard = () => {
    const jt = last('tape');
    const jd = last('disk');
    const sig = `${jt?.id}|${jt?.blocksRead}|${jt?.blocksWritten}|${jt?.doneAt}|${jd?.id}|${jd?.doneAt}|${m.disk.state}|${Math.floor(sim.now / 1e5)}`;
    if (sig === boardSig) return;
    boardSig = sig;
    const { ctx: c, canvas } = board;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = '#10120f';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#e8e2d4';
    c.font = `${Math.round(H * 0.1)}px sans-serif`;
    c.fillText(m.wanted === null ? 'the same lookup on both: press F' : `record ${m.wanted}: ${m.records[m.wanted] ? `${m.dateOf(m.wanted).day} ${['', 'Jan', 'Feb', 'March', 'April', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'][m.dateOf(m.wanted).month]} ${m.dateOf(m.wanted).year}` : ''}`, W * 0.03, H * 0.14);
    const row = (y: number, name: string, j: Job | null, frac: number, detail: string, color: string) => {
      c.fillStyle = '#bfb8a8';
      c.font = `${Math.round(H * 0.09)}px sans-serif`;
      c.fillText(name, W * 0.03, y);
      c.fillStyle = '#2a2d33';
      c.fillRect(W * 0.17, y - H * 0.08, W * 0.56, H * 0.1);
      c.fillStyle = color;
      c.fillRect(W * 0.17, y - H * 0.08, W * 0.56 * Math.min(1, Math.max(0, frac)), H * 0.1);
      c.fillStyle = '#ffd27a';
      c.font = `bold ${Math.round(H * 0.11)}px "Courier New", monospace`;
      const t = j ? (j.doneAt ?? sim.now) - j.startedAt : null;
      c.fillText(t === null ? '—' : fmtS(t), W * 0.75, y);
      c.fillStyle = '#9aa3ad';
      c.font = `${Math.round(H * 0.075)}px sans-serif`;
      c.fillText(detail, W * 0.17, y + H * 0.1);
    };
    const needT = jt ? Math.floor(jt.record / ITEMS_PER_BLOCK) + 1 : 1;
    const tapeFrac = jt ? (jt.kind === 'update' ? jt.blocksWritten / m.tape.reel!.blocks.length : jt.blocksRead / needT) : 0;
    row(H * 0.4, 'TAPE', jt, jt?.doneAt !== null && jt ? 1 : tapeFrac, jt ? (jt.kind === 'update' ? `copying: ${jt.blocksRead} blocks read, ${jt.blocksWritten} written onto the new tape` : `${jt.blocksRead} of ${needT} blocks read, in order`) : '', '#c9a24a');
    const diskFrac = jd ? (jd.doneAt !== null ? 1 : m.disk.state === 'reading' || m.disk.state === 'writing' ? 0.95 : m.disk.state === 'waiting for the record' || m.disk.state === 'waiting a turn' ? 0.8 : 0.4) : 0;
    row(H * 0.75, 'DISK', jd, diskFrac, jd ? `${m.disk.state === 'idle' ? (jd.doneAt !== null ? 'found' : '') : m.disk.state}: ${fmtAddress(m.addressOf(jd.record))}` : '', '#6fd3ff');
    board.update();
  };

  // ---- every frame -------------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  let typing = false;
  let reading = false;
  return {
    frame() {
      t1.update();
      t2.update();
      df.update();
      drawBoard();
      const tp = m.typing;
      if (tp !== typing) {
        typing = tp;
        typist.do(tp ? 'type' : 'idle');
      }
      const rd = m.readingUntil !== null && sim.now < m.readingUntil;
      if (rd !== reading) {
        reading = rd;
        you.do(rd ? 'read' : 'idle');
      }
      const now = performance.now();
      if (now - hudAt > 120) {
        hudAt = now;
        const w = m.wanted;
        rWant(w === null ? '—' : `record ${w}, ${m.records[w] ? `dated ${m.dateOf(w).year}-${String(m.dateOf(w).month).padStart(2, '0')}-${String(m.dateOf(w).day).padStart(2, '0')}` : ''} · block ${Math.floor(w / ITEMS_PER_BLOCK)} · ${fmtAddress(m.addressOf(w))}`);
        const jt = last('tape');
        const jd = last('disk');
        rTape(`${m.tape.state}${m.tape.position() >= 0 ? `, block ${m.tape.headBlock()}` : ', the leader'}${jt ? ` · ${jt.doneAt !== null ? `done in ${fmtS(jt.doneAt - jt.startedAt)}` : `${fmtS(sim.now - jt.startedAt)} so far`}` : ''}`);
        rDisk(`${m.disk.state}${jd ? ` · ${jd.doneAt !== null ? `done in ${fmtS(jd.doneAt - jd.startedAt)}` : `${fmtS(sim.now - jd.startedAt)} so far`}` : ''}`);
        const a = m.disk.arm;
        armTag.set(a.track < 0 ? `arm out · disk ${a.disk.toFixed(0)}` : `disk ${a.disk.toFixed(0)} · track ${a.track.toFixed(0)}`);
      }
    },
    dispose() {
      for (const o of offs) o();
      t1.dispose();
      t2.dispose();
      df.dispose();
      for (const l of labels) l.dispose();
    },
  };
}


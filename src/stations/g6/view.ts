/**
 * G6's bench: two Teletype Model 33s, Ann's and Bob's, on a PWB/UNIX
 * PDP-11/45 (its cabinet from systems/unix/view); beside them the s-file
 * opened up on a board: every line of the letter's history, coloured by the
 * delta it belongs to, the lock (who is editing), and the last rebuild. In
 * Inside, each body line is marked kept or dropped for the version get last
 * rebuilt.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import type { PersonFigureExt } from '../../parts/people';
import { WireRun } from '../../parts/wire/view';
import { buildModel33View, type Model33View } from '../../systems/terminal/view';
import { bindTerminalKeys } from '../../systems/timeshare/keys';
import { buildUnixMachineView } from '../../systems/unix/view';
import { h } from '../../ui/dom';
import { drawSccsBoard } from './board';
import type { G6Model } from './model';

const TTY_X = [-0.86, -0.22];
const TTY_Z = 0.18;
const TTY_YAW = [0.12, -0.02];
const SEAT_D = 0.42;
const MACHINE = { x: -0.55, z: -0.72 };

export function buildG6View(ctx: ViewContext, model: G6Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'g6 bench';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];

  const views: Model33View[] = [];
  model.seats.forEach((seat, i) => {
    const v = buildModel33View({ stage, audio }, seat.tty, { name: seat.label, volume: i === 0 ? 0.6 : 0.4, labels: i === 0 });
    v.object.position.set(TTY_X[i], 0, TTY_Z);
    v.object.rotation.y = TTY_YAW[i];
    root.add(v.object);
    views.push(v);
    owned.push(v);
    stage.interact(v.paper.object, { cursor: 'pointer', onClick: () => setActive(i) });
  });
  const ttyLabels = model.seats.map((seat, i) => stage.label(views[i].object, seat.label, { offset: [0, 0.03, 0.29], className: 'small' }));
  const seatPos = (i: number): [number, number, number] => [TTY_X[i] + Math.sin(TTY_YAW[i]) * SEAT_D, 0, TTY_Z + Math.cos(TTY_YAW[i]) * SEAT_D];

  const disks = [...new Set([model.unix.rootDisk, model.unix.swapDisk])];
  const machine = buildUnixMachineView({ stage, audio }, { kernel: model.kernel, disks, name: 'pdp-11' });
  machine.object.position.set(MACHINE.x, 0, MACHINE.z);
  root.add(machine.object);
  owned.push(machine);
  stage.label(machine.object, `${model.unix.machine.name} · PWB/UNIX`, { offset: [0, 0.98, 0.3] });

  const cables: WireRun[] = [];
  model.seats.forEach((seat, i) => {
    const back = new THREE.Vector3(-0.1, 0.03, -0.26).applyAxisAngle(new THREE.Vector3(0, 1, 0), TTY_YAW[i]).add(new THREE.Vector3(TTY_X[i], 0, TTY_Z));
    const end: [number, number, number] = [MACHINE.x - 0.1 + i * 0.12, 0.06, MACHINE.z + 0.2];
    const run = new WireRun({
      points: [
        [back.x, back.y, back.z],
        [back.x, 0.01, back.z - 0.08],
        [end[0], 0.01, MACHINE.z + 0.36],
        end,
      ],
      current: () => (seat.tty.line.toHost.value && seat.tty.line.toTerminal.value ? 0.02 : 0),
      iRef: 0.02,
      radius: 0.0016,
      smooth: true,
      color: seat.color,
    });
    root.add(run.object);
    cables.push(run);
    owned.push(run);
  });

  const figs = model.seats.map((seat, i) => {
    const f = people.figure({ name: seat.user, role: 'seated', position: seatPos(i), scale: 1.35 }) as PersonFigureExt;
    f.face(TTY_YAW[i] + Math.PI, 0);
    f.do('type', { drive: () => (seat.tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
    return f;
  });
  void figs;

  // ---- the s-file board (always up: it is what this bench is about) ------------------------------------------------
  const board = stage.surface({ width: 1.3, height: 0.92, pxPerMetre: 760, emissive: true, name: 's-file board' });
  const stand = new THREE.Group();
  stand.name = 's-file';
  board.mesh.position.set(0, 0.5, 0);
  stand.add(board.mesh);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.2), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6 }));
  post.position.set(0, 0.03, -0.02);
  stand.add(post);
  owned.push({ dispose: () => (post.material as THREE.Material).dispose() });
  stand.position.set(0.72, 0, -0.32);
  stand.rotation.y = -0.38;
  root.add(stand);
  stage.tagPart(board.mesh, 'sccs-sfile', () => {
    const s = model.sfile();
    return { versions: s?.deltas.map((d) => d.sid).join(', ') ?? '', locked: model.pfile().join(' | ') || 'nobody', 'body lines': s?.body.length ?? 0 };
  }, {
    name: 'The s-file',
    rule: 'One file holds every version: the delta table (who, when, why) and the body, where each line any version ever had sits once, inside ^AI n … ^AE n if delta n inserted it and ^AD n … ^AE n if delta n deleted it. get rebuilds a version in one pass: it keeps an insertion if its delta is applied, drops what an applied deletion covers, and the newest block decides.',
  });

  // ---- keys and HUD ------------------------------------------------------------------------------------------------
  const keys = bindTerminalKeys(stage, sim, () => model.seats[model.active], { extra: { Enter: '\r', '|': '\\!' } });
  const setActive = (i: number) => {
    model.active = i;
    hud.toast(`Your keyboard now types on ${model.seats[i].label} (${model.seats[i].user}).`);
  };
  const panelEl = hud.panel({ title: 'SCCS · PWB/UNIX · 1977', corner: 'tr' });
  const setClock = hud.readout(panelEl, 'Time', '');
  const setLock = hud.readout(panelEl, 'The lock', '');
  const setKeys = hud.readout(panelEl, 'Your keyboard', '');
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  const rowC = h('div', { class: 'hud-row' });
  const rowD = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB, rowC, rowD);
  model.seats.forEach((seat, i) => hud.button(rowA, `${seat.label} (${seat.user})`, () => setActive(i), { title: `Type on ${seat.label}` }));
  hud.button(rowB, 'Ann checks it out', () => model.annChecksOut(), { title: 'get -e ../s.note, then ed: the postscript' });
  hud.button(rowB, 'Bob tries too', () => model.bobTries(), { title: 'get -e ../s.note while Ann has it' });
  hud.button(rowC, 'Ann’s delta', () => model.annDelta(), { title: 'delta ../s.note' });
  hud.button(rowC, 'Bob’s turn', () => model.bobsTurn(), { title: 'get -e, change the day, delta' });
  hud.button(rowD, 'Yesterday’s letter', () => model.rebuildYesterday(model.active === 1 ? 1 : 0), { title: 'get -r1.2 -p ../s.note' });
  hud.button(rowD, 'The whole scene', () => model.playScene(), { primary: true, title: 'Both of them, one after the other' });

  const help = hud.panel({ title: 'At the Model 33s', corner: 'bl' });
  help.append(
    h(
      'div',
      { class: 'mono', style: 'font-size:12px; line-height:1.45; white-space:pre-wrap; max-width:440px;' },
      'login: ann (tty0) · bob (tty1): each in /usr/proj/<name>\nget -e ../s.note   check out and lock\ned note, $a … . w q   edit the copy\ndelta ../s.note   comments? then the new version\nget -r1.2 -p ../s.note   yesterday’s letter\nprs ../s.note · prt ../s.note · help ge17',
    ),
  );

  stage.addView('Two people, one letter', { position: [0.0, 1.45, 2.15], target: [0, 0.35, -0.3] });
  stage.addView('The s-file', { position: [0.16, 0.56, 1.08], target: [0.72, 0.5, -0.32] });
  stage.addView('Ann’s paper', { position: [TTY_X[0] + 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[0] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('Bob’s paper', { position: [TTY_X[1] + 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[1] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('The PDP-11', { position: [MACHINE.x + 0.4, 0.95, MACHINE.z + 1.2], target: [MACHINE.x, 0.45, MACHINE.z] });
  stage.setView('Two people, one letter', false);

  let inside = stage.mode === 'inside';
  const applyMode = (m: 'use' | 'inside') => {
    inside = m === 'inside';
    for (const v of views) v.setInside(inside);
    for (const c of cables) c.setInside(inside);
    machine.setInside(inside);
    help.style.display = inside ? 'none' : '';
    dirty = true;
  };
  stage.onMode(applyMode);
  let dirty = true;
  applyMode(stage.mode);
  const offChanged = model.changed.on(() => (dirty = true));
  owned.push({ dispose: offChanged });

  let hudAt = 0;
  let boardAt = 0;
  return {
    frame(dt) {
      keys.frame();
      for (const v of views) v.update(dt);
      for (const c of cables) c.update(dt);
      machine.update(dt);
      if (dirty && performance.now() - boardAt > 150) {
        dirty = false;
        boardAt = performance.now();
        drawSccsBoard(board.ctx, board.canvas.width, board.canvas.height, model, inside);
        board.update();
      }
      if (performance.now() - hudAt < 250) return;
      hudAt = performance.now();
      const tod = sim.timeOfDay();
      setClock(`${tod !== null ? formatTimeOfDay(tod) : ''} ${sim.dateLabel() ?? ''}`);
      const p = model.pfile();
      setLock(p.length ? p.map((l) => `${l.split(' ')[2]} has ${l.split(' ')[0]} → ${l.split(' ')[1]}`).join('; ') : 'nobody is editing');
      setKeys(`${model.seats[model.active].label} (${model.seats[model.active].user})`);
      model.seats.forEach((seat, i) => ttyLabels[i].set(`${seat.label}${model.active === i ? ' ⌨' : ''} · ${seat.user}`));
    },
    dispose() {
      keys.dispose();
      for (const o of owned) o.dispose();
    },
  };
}

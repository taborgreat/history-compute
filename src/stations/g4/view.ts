/**
 * G4's bench: two Teletype Model 33s (yours, and your friend's), a scale
 * model of the GE-645 behind them, and the tree board standing over it: every
 * directory and segment with its access control list, the last path walked
 * lit step by step. Your keyboard types on one terminal at a time.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { WireRun } from '../../parts/wire/view';
import { buildModel33View, type Model33View } from '../../systems/terminal/view';
import { bindTerminalKeys } from '../../systems/timeshare/keys';
import { h } from '../../ui/dom';
import { drawTree } from './board';
import { pathOf } from './fs';
import type { G4Model } from './model';

defineMaterial('g4-ge-blue', { color: 0x2f4a6b, metalness: 0.25, roughness: 0.45 });
defineMaterial('g4-ge-cream', { color: 0xd8d2c0, metalness: 0.1, roughness: 0.6 });
defineMaterial('g4-ge-dark', { color: 0x24272b, metalness: 0.3, roughness: 0.5 });
defineMaterial('g4-plinth', { color: 0x3b342c, metalness: 0.05, roughness: 0.8 });

const TTY_X = [-0.62, 0.62];
const TTY_Z = 0.16;
const TTY_YAW = [0.1, -0.1];
const SEAT_D = 0.42;
const ROOM_Z = -0.5;
const PLINTH_H = 0.12;
const S = 1 / 8;

function box(w: number, hgt: number, d: number, m: string, x: number, y: number, z: number): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat(m));
  b.position.set(x, y + hgt / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export function buildG4View(ctx: ViewContext, model: G4Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const sup = model.sup;
  const root = new THREE.Group();
  root.name = 'g4 bench';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];

  // ---- the two terminals -----------------------------------------------------------------------------------------
  const views: Model33View[] = model.seats.map((seat, i) => {
    const v = buildModel33View({ stage, audio }, seat.tty, { name: seat.label, volume: i === 0 ? 0.6 : 0.3, labels: i === 0 });
    v.object.position.set(TTY_X[i], 0, TTY_Z);
    v.object.rotation.y = TTY_YAW[i];
    v.object.name = seat.label;
    root.add(v.object);
    owned.push(v);
    stage.interact(v.paper.object, { cursor: 'pointer', onClick: () => setActive(i) });
    return v;
  });
  const seatPos = (i: number): [number, number, number] => [TTY_X[i] + Math.sin(TTY_YAW[i]) * SEAT_D, 0, TTY_Z + Math.cos(TTY_YAW[i]) * SEAT_D];
  const ttyLabels = model.seats.map((seat, i) => stage.label(views[i].object, seat.label, { offset: [0, 0.03, 0.29], className: 'small' }));

  // ---- the GE-645, as a scale model ---------------------------------------------------------------------------------
  const room = new THREE.Group();
  room.name = 'computer';
  room.position.set(0, 0, ROOM_Z);
  root.add(room);
  room.add(box(1.5, PLINTH_H, 0.34, 'g4-plinth', 0, 0, 0));
  const floor = PLINTH_H;
  const lampOff = new THREE.MeshStandardMaterial({ color: 0x4a3f2a, roughness: 0.5 });
  const lampOn = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: new THREE.Color(0xffb347), emissiveIntensity: 1.4, roughness: 0.4 });
  owned.push({ dispose: () => (lampOff.dispose(), lampOn.dispose()) });
  const cpuLamps: THREE.Mesh[] = [];
  // two processors, four memory modules, the input-output controller, the drum and the disk
  const parts: [string, number, number, number][] = [
    ['processor A', -0.58, 1.0, 1.9],
    ['processor B', -0.44, 1.0, 1.9],
    ['memory', -0.27, 0.9, 1.9],
    ['memory', -0.15, 0.9, 1.9],
    ['memory', -0.03, 0.9, 1.9],
    ['memory', 0.09, 0.9, 1.9],
    ['GIOC', 0.26, 1.2, 1.9],
    ['drum', 0.44, 1.2, 1.6],
    ['disk', 0.62, 1.4, 1.4],
  ];
  for (const [name, x, w, hgt] of parts) {
    const g = new THREE.Group();
    g.name = name;
    g.add(box(w * S, hgt * S, 0.8 * S, name.startsWith('memory') ? 'g4-ge-cream' : 'g4-ge-blue', x, floor, -0.04));
    if (name.startsWith('processor')) {
      for (let k = 0; k < 6; k++) {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 6), lampOff);
        l.position.set(x - 0.04 + k * 0.016, floor + 0.17, -0.04 + 0.4 * S + 0.003);
        g.add(l);
        cpuLamps.push(l);
      }
    }
    room.add(g);
  }
  stage.label(room, 'GE-645 · scale model 1:8', { offset: [0.5, 0.42, 0] });
  stage.tagPart(room, 'timeshare', () => ({ machine: model.machine.describe, 'logged in': sup.loggedIn.map((s) => s.user).join(', ') || 'nobody', running: sup.running?.label ?? 'idle' }), {
    name: 'The GE-645 and Multics',
    rule: 'One machine shared by everyone logged in, like CTSS before it, and one tree of segments for everyone. A segment is a file in the tree and, once a program refers to it, part of that program’s memory: the hardware checks every reference against the access the segment was given.',
  });
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [-0.2, floor, ROOM_Z + 0.15], scale: 0.62 }) as PersonFigureExt;
  operator.face(Math.PI, 0);
  operator.do('look');

  // cables to the 645's input-output controller
  const cables = model.seats.map((seat, i) => {
    const back = new THREE.Vector3(-0.1, 0.03, -0.26).applyAxisAngle(new THREE.Vector3(0, 1, 0), TTY_YAW[i]).add(new THREE.Vector3(TTY_X[i], 0, TTY_Z));
    const ex = 0.24 + i * 0.03;
    const run = new WireRun({
      points: [
        [back.x, back.y, back.z],
        [back.x, 0.01, back.z - 0.08],
        [ex + (back.x - ex) * 0.35, 0.01, ROOM_Z + 0.25],
        [ex, 0.012, ROOM_Z + 0.19],
        [ex, PLINTH_H + 0.012, ROOM_Z + 0.17],
        [ex, PLINTH_H + 0.02, ROOM_Z + 0.06],
      ],
      current: () => (seat.tty.line.toHost.value && seat.tty.line.toTerminal.value ? 0.02 : 0),
      iRef: 0.02,
      radius: 0.0016,
      smooth: true,
      color: seat.color,
    });
    root.add(run.object);
    owned.push(run);
    return run;
  });

  // ---- the people ----------------------------------------------------------------------------------------------------
  const figs = model.seats.map((seat, i) => {
    const f = people.figure({ name: i === 0 ? 'you' : 'your friend', role: 'seated', position: seatPos(i), scale: 1.35 }) as PersonFigureExt;
    f.face(TTY_YAW[i] + Math.PI, 0);
    f.do('type', { drive: () => (seat.tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
    f.setVisible(seat.present);
    return f;
  });
  const arriving = new Map<number, number>();

  // ---- keys ------------------------------------------------------------------------------------------------------------
  // your keyboard types on the active terminal (and can type < = > ?, which the shared keyboard part leaves out)
  const keys = bindTerminalKeys(stage, sim, () => model.seats[model.active]);
  const setActive = (i: number) => {
    model.active = i;
    hud.toast(`Your keyboard now types on ${model.seats[i].label}.`);
  };

  // ---- the tree board ---------------------------------------------------------------------------------------------------
  const board = stage.surface({ width: 1.42, height: 0.82, pxPerMetre: 1050, emissive: true, name: 'tree board' });
  board.mesh.position.set(0, 0.67, ROOM_Z - 0.28);
  board.mesh.rotation.x = -0.18;
  board.mesh.name = 'tree board';
  root.add(board.mesh);
  stage.tagPart(board.mesh, 'timeshare', () => {
    const n = model.messageNode();
    return { segments: model.fs.all().filter((x) => x.kind === 'seg').length, directories: model.fs.all().filter((x) => x.kind === 'dir').length, 'your message': n ? pathOf(n) : 'not written yet', 'who may read it': n ? model.readers(n).join(', ') : '—' };
  }, {
    name: 'The tree and its access lists',
    rule: 'To reach an entry, every directory on its path must let you search it (e); then the entry’s own list decides: r to read, w to write, and on a directory a to add and w to change its entries. The most specific matching entry decides (Person.Project before *.Project before *.*).',
  });

  // ---- HUD ------------------------------------------------------------------------------------------------------------------
  const panelEl = hud.panel({ title: 'Multics · GE-645 · October 1969', corner: 'tr' });
  const setClock = hud.readout(panelEl, 'Time', '');
  const setUsers = hud.readout(panelEl, 'Logged in', '');
  const setKeys = hud.readout(panelEl, 'Your keyboard', '');
  const setMsg = hud.readout(panelEl, 'Your message', '');
  const setWho = hud.readout(panelEl, 'May read it', '');
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB);
  model.seats.forEach((seat, i) => hud.button(rowA, seat.label, () => setActive(i), { title: `Type on ${seat.label}` }));
  const friendBtn = hud.button(rowA, 'Your friend comes in', () => model.friendComes(null), { title: 'Cole sits down at tty2, logs in, and prints the message if it is there for them' });
  const yourOp = model.seats[0].op;
  const carryBtn = hud.button(rowB, 'Do it for me', () => (yourOp.scripted ? yourOp.stop() : model.adapter.carry?.()), {
    primary: true,
    title: 'You log in, write the message with edm, set its access list so only Cole may read it, and log out',
  });
  const help = hud.panel({ title: 'At a Model 33', corner: 'bl' });
  help.append(
    h(
      'div',
      { class: 'mono', style: 'font-size:12px; line-height:1.45; white-space:pre;' },
      'letters are small; \\ before a capital\n# erases a character, @ the line\nLOGIN \\ADAMS \\ALPHA   password ROSE\nLS · PWD · PR NOTES · PR <\\GREEN>RESULTS\nEDM NOTE   (type it, a line ".", W, Q)\nSA NOTE R \\COLE.\\ALPHA · LA NOTE · LOGOUT',
    ),
  );

  // ---- views ---------------------------------------------------------------------------------------------------------------
  stage.addView('The room', { position: [0.05, 1.8, 2.3], target: [0, 0.3, -0.3] });
  stage.addView('The tree', { position: [0.25, 0.9, ROOM_Z + 1.15], target: [0.25, 0.66, ROOM_Z - 0.28] });
  stage.addView('Your terminal', { position: [TTY_X[0] + 0.62, 0.64, TTY_Z + 0.62], target: [TTY_X[0] - 0.02, 0.2, TTY_Z - 0.16] });
  stage.addView('Your paper', { position: [TTY_X[0] + 0.03, 0.42, TTY_Z + 0.06], target: [TTY_X[0] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('Your friend’s paper', { position: [TTY_X[1] - 0.03, 0.42, TTY_Z + 0.06], target: [TTY_X[1] + 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('The computer', { position: [0.15, 0.62, ROOM_Z + 0.8], target: [0, PLINTH_H + 0.1, ROOM_Z] });
  stage.addView('Inside: walking a path', { position: [0.25, 0.9, ROOM_Z + 1.15], target: [0.25, 0.66, ROOM_Z - 0.28] });
  stage.setView('The room', false);

  let inside = false;
  const applyMode = (m: 'use' | 'inside') => {
    inside = m === 'inside';
    for (const v of views) v.setInside(inside);
    for (const c of cables) c.setInside(inside);
    help.style.display = inside ? 'none' : '';
    if (inside && stage.currentView === 'The room') stage.setView('Inside: walking a path');
    if (!inside && stage.currentView === 'Inside: walking a path') stage.setView('The room');
    boardKey = '';
  };
  stage.onMode(applyMode);
  let boardKey = '';
  applyMode(stage.mode);

  let hudAt = 0;
  return {
    frame(dt) {
      keys.frame();
      for (const v of views) v.update(dt);
      for (const c of cables) c.update(dt);
      const now = sim.now;
      model.seats.forEach((seat, i) => {
        const f = figs[i];
        if (seat.present && !f.object.visible && !arriving.has(i)) {
          const [sx, , sz] = seatPos(i);
          f.setSeated(false);
          f.object.position.set(1.28, 0, sz + 0.05);
          f.setVisible(true);
          f.do('walk');
          f.walkTo(sx, sz, 3e6);
          arriving.set(i, now + 3e6);
        }
        const until = arriving.get(i);
        if (until !== undefined && now >= until && !f.walking) {
          arriving.delete(i);
          f.setSeated(true);
          f.face(TTY_YAW[i] + Math.PI, 3e5);
          f.do('type', { drive: () => (seat.tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
        }
      });
      const run = sup.running;
      cpuLamps.forEach((l, k) => (l.material = run && (k * 5 + Math.floor(now / 1.1e5)) % 4 < 2 ? lampOn : lampOff));
      // the board, when the tree or the last walk changed
      const key = `${model.fs.walks.length}|${model.fs.all().length}|${model.active}|${inside}|${model.fs.all().reduce((a, n) => a + n.acl.length * 7 + n.acl.map((e) => e.mode).join('').length, 0)}|${sup.loggedIn.length}`;
      if (key !== boardKey) {
        boardKey = key;
        drawTree(board.ctx, board.canvas.width, board.canvas.height, model, inside);
        board.update();
      }
      if (performance.now() - hudAt < 250) return;
      hudAt = performance.now();
      const tod = sim.timeOfDay();
      setClock(`${tod !== null ? formatTimeOfDay(tod) : ''} ${sim.dateLabel() ?? ''}`);
      setUsers(sup.loggedIn.map((s) => s.user).join(', ') || 'nobody');
      setKeys(model.seats[model.active].label);
      const n = model.messageNode();
      setMsg(n ? pathOf(n) : 'not written yet');
      setWho(n ? model.readers(n).join(', ') : '—');
      friendBtn.disabled = model.seats[1].present;
      carryBtn.textContent = yourOp.scripted ? 'Stop' : 'Do it for me';
      model.seats.forEach((seat, i) => ttyLabels[i].set(`${seat.label}${model.active === i ? ' ⌨' : ''} · ${seat.s.user ?? 'not logged in'}`));
    },
    dispose() {
      keys.dispose();
      for (const o of owned) o.dispose();
    },
  };
}

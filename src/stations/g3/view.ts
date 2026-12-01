/**
 * G3's bench: four Teletype Model 33s across the front (the terminal system's
 * 3D machine, one per user), each with its user on a stool; behind them a
 * scale model of the computer room (the IBM 709 in 1961; in 1965 the 7094
 * with its 7750 communications channel, 7320 drum and 1301 disk), the
 * operator at its console, and a cable from each terminal. Inside, the
 * scheduler board stands above it: the processor's time as coloured bars, the
 * queues, the core map and the last swap.
 *
 * Your keyboard types on one terminal at a time (tty1 to start with; pick
 * another in the HUD or by clicking its paper).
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
import { drawBoard } from './board';
import type { G3Model } from './model';

defineMaterial('g3-ibm-grey', { color: 0x8f9499, metalness: 0.2, roughness: 0.55 });
defineMaterial('g3-ibm-blue', { color: 0x3d5f8f, metalness: 0.25, roughness: 0.45 });
defineMaterial('g3-ibm-dark', { color: 0x2a2d31, metalness: 0.3, roughness: 0.5 });
defineMaterial('g3-plinth', { color: 0x3b342c, metalness: 0.05, roughness: 0.8 });
defineMaterial('g3-floor', { color: 0xb9b2a2, metalness: 0, roughness: 0.9 });
defineMaterial('g3-reel', { color: 0xc9ccd0, metalness: 0.5, roughness: 0.35 });
defineMaterial('g3-drum', { color: 0xb08a4a, metalness: 0.7, roughness: 0.3 });

const TTY_X = [-0.96, -0.32, 0.32, 0.96];
const TTY_Z = 0.14;
const TTY_YAW = [0.16, 0.05, -0.05, -0.16];
const SEAT_D = 0.42;
/** The computer room model: 1:8, on a raised plinth at the back so it shows over the terminals. */
const ROOM_Z = -0.5;
const PLINTH_H = 0.16;
const S = 1 / 8;

function box(w: number, hgt: number, d: number, m: string | THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), typeof m === 'string' ? mat(m) : m);
  b.position.set(x, y + hgt / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export function buildG3View(ctx: ViewContext, model: G3Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const v2 = model.version === 'v2';
  const sup = model.sup;
  const root = new THREE.Group();
  root.name = 'g3 bench';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];

  // ---- four terminals ------------------------------------------------------------------------------------------
  const views: Model33View[] = [];
  model.seats.forEach((seat, i) => {
    const v = buildModel33View({ stage, audio }, seat.tty, { name: seat.label, volume: i === 0 ? 0.6 : 0.25, labels: i === 0 });
    v.object.position.set(TTY_X[i], 0, TTY_Z);
    v.object.rotation.y = TTY_YAW[i];
    v.object.name = seat.label;
    root.add(v.object);
    views.push(v);
    owned.push(v);
    stage.interact(v.paper.object, { cursor: 'pointer', onClick: () => setActive(i) });
  });
  const seatPos = (i: number): [number, number, number] => [TTY_X[i] + Math.sin(TTY_YAW[i]) * SEAT_D, 0, TTY_Z + Math.cos(TTY_YAW[i]) * SEAT_D];
  const ttyLabels = model.seats.map((seat, i) => stage.label(views[i].object, seat.label, { offset: [0, 0.03, 0.29], className: 'small' }));

  // ---- the computer room, as a scale model -----------------------------------------------------------------------
  const room = new THREE.Group();
  room.name = 'computer';
  room.position.set(0, 0, ROOM_Z);
  root.add(room);
  room.add(box(1.94, PLINTH_H, 0.36, 'g3-plinth', 0, 0, 0));
  room.add(box(1.9, 0.004, 0.32, 'g3-floor', 0, PLINTH_H, 0));
  const floor = PLINTH_H + 0.004;
  const side = v2 ? 'g3-ibm-blue' : 'g3-ibm-grey';
  // the processor and its core memory frames, at the back
  const cpu = new THREE.Group();
  cpu.name = 'processor';
  cpu.add(box(1.6 * S, 1.8 * S, 0.8 * S, 'g3-ibm-grey', -0.05, floor, -0.08));
  cpu.add(box(0.06 * S, 1.8 * S, 0.8 * S, side, -0.05 - 0.83 * S, floor, -0.08));
  cpu.add(box(0.06 * S, 1.8 * S, 0.8 * S, side, -0.05 + 0.83 * S, floor, -0.08));
  room.add(cpu);
  const coreFrames = new THREE.Group();
  coreFrames.name = 'core memory';
  for (let k = 0; k < (v2 ? 2 : 1); k++) coreFrames.add(box(1.0 * S, 1.8 * S, 0.8 * S, 'g3-ibm-grey', 0.18 + k * 0.135, floor, -0.08));
  room.add(coreFrames);
  // the console, in front of the processor
  const consoleG = new THREE.Group();
  consoleG.name = 'console';
  consoleG.add(box(1.5 * S, 0.75 * S, 0.7 * S, 'g3-ibm-grey', -0.05, floor, 0.06));
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4 * S, 0.55 * S, 0.02), mat('g3-ibm-dark'));
  panel.position.set(-0.05, floor + 0.75 * S + 0.03, 0.06 - 0.02);
  panel.rotation.x = -0.35;
  consoleG.add(panel);
  const lampOff = new THREE.MeshStandardMaterial({ color: 0x4a3f2a, roughness: 0.5 });
  owned.push({ dispose: () => lampOff.dispose() });
  const lampMats = new Map<string, THREE.MeshStandardMaterial>();
  const lampFor = (color: string) => {
    let m = lampMats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 1.4, roughness: 0.4 });
      lampMats.set(color, m);
    }
    return m;
  };
  owned.push({ dispose: () => lampMats.forEach((m) => m.dispose()) });
  const lamps: THREE.Mesh[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 12; c++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 8, 6), lampOff);
      l.position.set(-0.05 - 0.07 + c * 0.0127, floor + 0.75 * S + 0.045 - r * 0.012, 0.035 + r * 0.004);
      consoleG.add(l);
      lamps.push(l);
    }
  room.add(consoleG);
  // tape drives at the left: four 729s, two reels each
  const reels: THREE.Mesh[] = [];
  const tapes = new THREE.Group();
  tapes.name = 'tapes';
  for (let k = 0; k < 4; k++) {
    const x = -0.86 + k * 0.105;
    tapes.add(box(0.75 * S, 1.8 * S, 0.7 * S, 'g3-ibm-grey', x, floor, -0.02));
    for (const dy of [0.17, 0.09]) {
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.004, 20), mat('g3-reel'));
      reel.rotation.x = Math.PI / 2;
      reel.position.set(x, floor + dy, -0.02 + 0.35 * S + 0.003);
      tapes.add(reel);
      reels.push(reel);
    }
  }
  room.add(tapes);
  // the 1961 typewriter rack (Teager's) or the 1965 7750 communications channel, where the four lines come in
  const channel = new THREE.Group();
  channel.name = 'channel';
  channel.add(box(0.9 * S, 1.8 * S, 0.7 * S, v2 ? 'g3-ibm-grey' : 'g3-ibm-dark', 0.47, floor, 0.02));
  const lineLamps: THREE.Mesh[] = [];
  for (let k = 0; k < 4; k++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 6), lampOff);
    l.position.set(0.47 - 0.03 + k * 0.02, floor + 0.16, 0.02 + 0.35 * S + 0.002);
    channel.add(l);
    lineLamps.push(l);
  }
  room.add(channel);
  // the 7320 drum and the 1301 disk (1963 on)
  const drum = new THREE.Group();
  drum.name = 'drum';
  drum.add(box(1.1 * S, 1.6 * S, 0.8 * S, 'g3-ibm-grey', 0.64, floor, -0.06));
  const drumCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 24), mat('g3-drum'));
  drumCyl.rotation.z = Math.PI / 2;
  drumCyl.position.set(0.64, floor + 0.13, -0.06 + 0.4 * S + 0.012);
  drum.add(drumCyl);
  const drumGlow = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: new THREE.Color(0xffb347), emissiveIntensity: 0, roughness: 0.4, transparent: true, opacity: 0.0 });
  owned.push({ dispose: () => drumGlow.dispose() });
  const drumHalo = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.074, 24), drumGlow);
  drumHalo.rotation.z = Math.PI / 2;
  drumHalo.position.copy(drumCyl.position);
  drum.add(drumHalo);
  room.add(drum);
  const disk = new THREE.Group();
  disk.name = 'disk';
  disk.add(box(1.5 * S, 1.5 * S, 0.8 * S, 'g3-ibm-grey', 0.83, floor, -0.06));
  const platters: THREE.Mesh[] = [];
  for (let k = 0; k < 5; k++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.002, 28), mat('g3-reel'));
    p.position.set(0.83, floor + 0.05 + k * 0.016, -0.06 + 0.4 * S + 0.034);
    disk.add(p);
    platters.push(p);
  }
  const arm = box(0.04, 0.004, 0.006, 'g3-ibm-dark', 0.83 + 0.05, floor + 0.08, -0.06 + 0.4 * S + 0.034);
  disk.add(arm);
  room.add(disk);
  drum.visible = v2;
  disk.visible = v2;
  stage.label(room, v2 ? 'IBM 7094 · scale model 1:8' : 'IBM 709 · scale model 1:8', { offset: [0.62, 0.5, 0] });
  stage.label(channel, v2 ? '7750: the lines' : 'typewriter rack', { offset: [0.47, 0.3, 0], className: 'small', inside: true });
  stage.label(tapes, v2 ? 'tapes' : 'tapes: programs swapped here', { offset: [-0.7, 0.3, 0], className: 'small', inside: true });
  if (v2) {
    stage.label(drum, '7320 drum', { offset: [0.64, 0.26, 0], className: 'small', inside: true });
    stage.label(disk, '1301 disk', { offset: [0.86, 0.24, 0], className: 'small', inside: true });
  }
  stage.tagPart(room, 'timeshare', () => {
    const u = sup.utilization();
    return {
      machine: model.machine.describe,
      scheduler: sup.policy.name,
      'logged in': sup.loggedIn.length,
      'ready now': sup.readyCount,
      'last minute': `${Math.round(u.run * 100)}% users, ${Math.round(u.swap * 100)}% swapping, ${Math.round(u.background * 100)}% background, ${Math.round(u.idle * 100)}% idle`,
    };
  }, {
    name: 'The time-sharing supervisor',
    rule: 'A clock interrupts the processor every 200 ms. The supervisor takes the characters each line has received, starts a command when a line ends, and lets the scheduler pick who runs next. A user waiting on a slow terminal is not run until it can go on; the program that runs must be in core, and swapping it in from the drum (or tape) costs time the processor spends waiting.',
  });
  const wordsOn = (id: string) => {
    let n = 0;
    for (const [d, w] of sup.core.used(sup.images())) if (d.id === id) n += w;
    return n.toLocaleString('en-US');
  };
  if (v2)
    stage.tagPart(drum, 'timeshare', () => ({ 'program words held': wordsOn('drum'), 'on the disk': wordsOn('disk') }), {
      name: 'IBM 7320 drum',
      rule: 'Where programs dumped out of core are kept until they run again: the drum turns once in about 17 ms, so a program waits up to that long for its place to come round, then moves at 8.4 µs a word.',
    });

  // ---- the operator at the console, and the cables -----------------------------------------------------------------
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [-0.05, floor, ROOM_Z + 0.15], scale: 0.62 }) as PersonFigureExt;
  operator.face(Math.PI, 0);
  operator.do('look');
  const cables: WireRun[] = [];
  model.seats.forEach((seat, i) => {
    if (!seat.s) return;
    const back = new THREE.Vector3(-0.1, 0.03, -0.26).applyAxisAngle(new THREE.Vector3(0, 1, 0), TTY_YAW[i]).add(new THREE.Vector3(TTY_X[i], 0, TTY_Z));
    const end: [number, number, number] = [0.43 + i * 0.02, floor + 0.02, ROOM_Z + 0.07];
    const run = new WireRun({
      points: [
        [back.x, back.y, back.z],
        [back.x, 0.01, back.z - 0.08],
        [end[0] + (back.x - end[0]) * 0.35, 0.01, ROOM_Z + 0.25],
        [end[0], 0.012, ROOM_Z + 0.2],
        [end[0], PLINTH_H + 0.012, ROOM_Z + 0.19],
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

  // ---- the people at the terminals ------------------------------------------------------------------------------------
  const names = model.seats.map((seat) => (seat.index === 0 ? 'you' : seat.index === 3 ? 'your colleague' : seat.account.name));
  const figs = model.seats.map((seat, i) => {
    const f = people.figure({ name: names[i], role: 'seated', position: seatPos(i), scale: 1.35 }) as PersonFigureExt;
    f.face(TTY_YAW[i] + Math.PI, 0);
    f.do('type', { drive: () => (seat.tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
    f.setVisible(seat.present);
    return f;
  });
  const arriving = new Map<number, number>();

  // ---- your keyboard on one terminal at a time --------------------------------------------------------------------------
  // your keyboard types on the active terminal (and can type < = > ?, which the shared keyboard part leaves out)
  const keys = bindTerminalKeys(stage, sim, () => (model.seats[model.active].s ? model.seats[model.active] : null));
  const setActive = (i: number) => {
    if (!model.seats[i].s) {
      hud.toast('That terminal has no line in 1961: the 709 had three typewriters.');
      return;
    }
    model.active = i;
    hud.toast(`Your keyboard now types on ${model.seats[i].label}.`);
  };

  // ---- the scheduler board (Inside) ------------------------------------------------------------------------------------
  const board = stage.surface({ width: 1.56, height: 0.64, pxPerMetre: 1150, emissive: true, name: 'scheduler board' });
  board.mesh.position.set(0, 0.74, ROOM_Z - 0.2);
  board.mesh.rotation.x = -0.18;
  root.add(board.mesh);
  stage.tagPart(board.mesh, 'timeshare', () => ({ policy: sup.policy.name, ...sup.policy.params }), {
    name: 'The scheduler',
    rule: v2
      ? 'CTSS’s multi-level queue: a program starts at a level set by its size (level 2 under 4,096 words, 3 above) and may run 2^level half-seconds; if it doesn’t finish it drops a level, and runs longer but less often. Short commands come first; long runs prove they are long.'
      : 'The 1961 system: at the end of each 200 ms quantum, waiting commands first, then the working programs in turn, and the background job when there are none. Only one program is in core: every change of user writes the old one to tape and reads the new one in.',
  });

  // ---- HUD ----------------------------------------------------------------------------------------------------------------
  const panelEl = hud.panel({ title: v2 ? 'CTSS · IBM 7094 · 1965' : 'Time-sharing on the IBM 709 · 1961', corner: 'tr' });
  const setClock = hud.readout(panelEl, 'Time', '');
  const setUsers = hud.readout(panelEl, 'Users', '');
  const setCpu = hud.readout(panelEl, 'Processor, last minute', '');
  const setKeys = hud.readout(panelEl, 'Your keyboard', '');
  const runsBox = h('div', { class: 'mono', style: 'font-size:11px; line-height:1.3; margin:2px 0 4px; white-space:pre;', title: 'The last run of each user’s program: elapsed time, and the processor time it needed' });
  panelEl.append(runsBox);
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  const rowC = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB, rowC);
  model.seats.forEach((seat, i) => {
    if (seat.s) hud.button(rowA, seat.label, () => setActive(i), { title: `Type on ${seat.label}` });
  });
  hud.button(rowB, model.seats.filter((s) => s.s).length === 4 ? 'Four users run their programs' : 'Three users run their programs', () => model.runFour(), { title: 'Each user at the bench logs in and runs their own program' });
  const heavyBtn = hud.button(rowB, 'Add a heavy user', () => model.setHeavy(!model.heavyOn), { title: 'HALE, elsewhere, runs ORBIT: a minute of computing' });
  const yourOp = model.seats[0].op;
  const carryBtn = hud.button(rowC, 'Send it for me', () => (yourOp.scripted ? yourOp.stop() : model.adapter.carry?.()), {
    primary: true,
    title: v2 ? 'You log in, write the message with EDL, MAIL it to your colleague and log out; your colleague comes in later' : 'You log in, type the message with INPUT, FILE it and print it to hand over',
  });
  let loadSet: ((v: string) => void) | null = null;
  if (v2) {
    const loadRow = h('div', { class: 'hud-row' });
    panelEl.append(loadRow);
    hud.button(loadRow, '− users', () => model.setLoad((model.load?.count ?? 0) - 4), { title: 'Fewer users elsewhere on campus' });
    hud.button(loadRow, '+ users', () => model.setLoad((model.load?.count ?? 0) + 4), { title: 'More users elsewhere on campus' });
    loadSet = hud.readout(panelEl, 'Elsewhere on campus', '');
    loadRow.title = 'Scherr measured about 10 users evenings and weekends, nearly 28 in prime time';
  }
  const acct = hud.panel({ title: 'Your account', corner: 'bl' });
  const you = model.you;
  acct.append(
    h(
      'div',
      { class: 'mono', style: 'font-size:12px; line-height:1.45; white-space:pre;' },
      v2
        ? `LOGIN ${you.probn} ${you.name}   then PASSWORD: ${you.password}\nLISTF · LOADGO PRIMES · PRINT PRIMES MAD\nEDL NOTE BCD   (type, empty line, FILE)\nMAIL NOTE BCD ${model.colleague.probn} ${model.colleague.progn}   (to COLE)\nLOGOUT        two BREAKs quit a program`
        : `LOGIN ${you.probn} ${you.progn}   (no password in 1961)\nLISTF · LOAD PRIMES · START\nINPUT  (numbered lines, empty line ends)\nFILE NOTE BCD · PRINTF NOTE BCD\nLOGOUT        two BREAKs quit a program`,
    ),
  );

  // ---- camera views -------------------------------------------------------------------------------------------------------
  stage.addView('The terminal room', { position: [0.05, 2.05, 2.35], target: [0, 0.08, -0.2] });
  stage.addView('Your terminal', { position: [TTY_X[0] + 0.62, 0.64, TTY_Z + 0.62], target: [TTY_X[0] - 0.02, 0.2, TTY_Z - 0.16] });
  stage.addView('Your paper', { position: [TTY_X[0] + 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[0] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('The four terminals', { position: [0, 0.9, 1.55], target: [0, 0.16, 0] });
  stage.addView('Your colleague’s terminal', { position: [TTY_X[3] - 0.62, 0.64, TTY_Z + 0.62], target: [TTY_X[3] + 0.02, 0.2, TTY_Z - 0.16] });
  stage.addView('Your colleague’s paper', { position: [TTY_X[3] - 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[3] + 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('The computer', { position: [0.25, 0.72, ROOM_Z + 0.85], target: [0.05, PLINTH_H + 0.1, ROOM_Z] });
  // a little to the right of the board, so the HUD at the top right doesn't cover it
  stage.addView('Inside: the scheduler', { position: [0.3, 0.93, ROOM_Z + 1.05], target: [0.3, 0.72, ROOM_Z - 0.2] });
  stage.setView('The terminal room', false);

  // ---- Inside -------------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    for (const v of views) v.setInside(inside);
    for (const c of cables) c.setInside(inside);
    board.mesh.visible = inside;
    acct.style.display = inside ? 'none' : '';
    // the scheduler is what this Bench opens up: look at it (any other view is left as chosen)
    if (inside && stage.currentView === 'The terminal room') stage.setView('Inside: the scheduler');
    if (!inside && stage.currentView === 'Inside: the scheduler') stage.setView('The terminal room');
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  model.wake();

  let hudAt = 0;
  let boardAt = 0;
  let lastNow = -1;
  const reelSpin = reels.map(() => 0);
  return {
    frame(dt) {
      keys.frame();
      for (const v of views) v.update(dt);
      for (const c of cables) c.update(dt);
      const now = sim.now;
      // the people: hidden until they sit down; your colleague walks in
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
        if (!seat.present && f.object.visible && !arriving.has(i)) f.setVisible(false);
      });
      // the console lamps: the running user's colour; the line lamps; the tapes, drum and disk
      const run = sup.running;
      const sw = sup.swap;
      const col = run ? run.color : null;
      lamps.forEach((l, k) => (l.material = col && ((k * 7 + Math.floor(now / 1.3e5)) % 5 < 2) ? lampFor(col) : lampOff));
      lineLamps.forEach((l, k) => {
        const s = model.seats[k];
        const busy = !!s?.s && (!s.tty.line.toHost.value || !s.tty.line.toTerminal.value);
        l.material = busy ? lampFor(s.color) : lampOff;
      });
      const dev = (id: string) => !!sw && sw.plan.transfers.some((t) => t.device.id === id);
      reels.forEach((r, k) => {
        if (dev('tape')) reelSpin[k] += dt * (k % 2 ? 9 : -9);
        r.rotation.y = reelSpin[k];
      });
      drumCyl.rotation.x += dt * 20;
      drumGlow.opacity = dev('drum') ? 0.55 : 0;
      drumGlow.emissiveIntensity = dev('drum') ? 1.2 : 0;
      arm.position.x = 0.83 + (dev('disk') ? 0.02 + 0.012 * Math.sin(now / 9e4) : 0.05);
      for (const p of platters) p.rotation.y += dt * 12;
      // the board, a few times a second (and on every step when paused)
      if (board.mesh.visible && (performance.now() - boardAt > 120 || now !== lastNow)) {
        if (performance.now() - boardAt > 60) {
          boardAt = performance.now();
          drawBoard(board.ctx, board.canvas.width, board.canvas.height, model, now);
          board.update();
        }
      }
      if (now === lastNow && performance.now() - hudAt < 300) return;
      lastNow = now;
      if (performance.now() - hudAt < 200) return;
      hudAt = performance.now();
      const tod = sim.timeOfDay();
      setClock(`${tod !== null ? formatTimeOfDay(tod) : ''} ${sim.dateLabel() ?? ''}`);
      const st = model.stats();
      setUsers(`${st.loggedIn} logged in · ${st.ready} ready to run${st.heavy ? ' · HALE computing' : ''}`);
      // a minute's figures need some minutes' worth of time to mean anything
      setCpu(now < 10e6 ? 'measuring…' : `${Math.round(st.util.run * 100)}% users · ${Math.round(st.util.swap * 100)}% swapping · ${Math.round((st.util.idle + st.util.background) * 100)}% spare`);
      setKeys(`${model.seats[model.active].label}${model.seats[model.active].s?.user ? ` (${model.seats[model.active].s!.user})` : ''}`);
      runsBox.textContent = model.seats
        .map((seat, i) => {
          if (!seat.s) return `${seat.label}  no line in 1961`;
          const r = st.lastRun[i];
          return `${seat.label}  ${seat.program.name.padEnd(6)} ${r ? `${((r.ended - r.accepted) / 1e6).toFixed(1).padStart(5)} s / ${(r.cpu / 1e6).toFixed(2)} s` : '      —'}`;
        })
        .join('\n');
      heavyBtn.textContent = model.heavyOn ? 'Stop the heavy user' : 'Add a heavy user';
      carryBtn.textContent = yourOp.scripted ? 'Stop' : 'Send it for me';
      loadSet?.(`${st.others} users`);
      model.seats.forEach((seat, i) => {
        const who = seat.s?.user ? `${seat.s.user}` : seat.s ? 'not logged in' : 'no line in 1961';
        ttyLabels[i].set(`${seat.label}${model.active === i ? ' ⌨' : ''} · ${who}`);
      });
    },
    dispose() {
      keys.dispose();
      for (const o of owned) o.dispose();
    },
  };
}


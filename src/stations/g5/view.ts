/**
 * G5's bench: four Teletype Model 33s across the front (the terminal
 * system's machine), with the people at them; behind them the PDP-11 in its
 * cabinet (the processor's front panel, its disk drives, a disk pack on the
 * table) and a cable from each terminal. Inside, the board stands above it:
 * the processes, their file descriptors as wires, pipes as buffers, and the
 * scheduler, core and swapping.
 *
 * Your keyboard types on one terminal at a time (tty0 to start with; pick
 * another in the HUD or by clicking its paper). Enter is RETURN; | types \!
 * (the Model 33 has no | key); Ctrl+D is EOT, the end of file.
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
import { drawBoard } from './board';
import { ROOT_PASSWORD, USERS, type G5Model } from './model';

const TTY_X = [-0.96, -0.32, 0.32, 0.96];
const TTY_Z = 0.16;
const TTY_YAW = [0.16, 0.05, -0.05, -0.16];
const SEAT_D = 0.42;
const MACHINE_Z = -0.72;

export function buildG5View(ctx: ViewContext, model: G5Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const ed = model.edition;
  const root = new THREE.Group();
  root.name = 'g5 bench';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];

  // ---- the terminals -------------------------------------------------------------------------------------------
  const views: Model33View[] = [];
  model.seats.forEach((seat, i) => {
    const v = buildModel33View({ stage, audio }, seat.tty, { name: i === 3 ? 'console' : seat.label, volume: i === 0 ? 0.6 : 0.22, labels: i === 0 });
    v.object.position.set(TTY_X[i], 0, TTY_Z);
    v.object.rotation.y = TTY_YAW[i];
    root.add(v.object);
    views.push(v);
    owned.push(v);
    stage.interact(v.paper.object, { cursor: 'pointer', onClick: () => setActive(i) });
  });
  const ttyLabels = model.seats.map((seat, i) => stage.label(views[i].object, seat.label, { offset: [0, 0.03, 0.29], className: 'small' }));
  const seatPos = (i: number): [number, number, number] => [TTY_X[i] + Math.sin(TTY_YAW[i]) * SEAT_D, 0, TTY_Z + Math.cos(TTY_YAW[i]) * SEAT_D];

  // ---- the PDP-11 ------------------------------------------------------------------------------------------------
  const disks = [...new Set([model.unix.rootDisk, model.unix.swapDisk])];
  const machine = buildUnixMachineView({ stage, audio }, { kernel: model.kernel, disks, name: 'pdp-11' });
  machine.object.position.set(0, 0, MACHINE_Z);
  root.add(machine.object);
  owned.push(machine);
  stage.label(machine.object, `${model.unix.machine.name} · ${ed.name}`, { offset: [0, 1.0, 0.3] });
  for (const [d, g] of machine.drives) stage.label(g, d.spec.name.replace(' drive', ''), { offset: [0, 0.2, 0.33], className: 'small', inside: true });

  // ---- the cables ----------------------------------------------------------------------------------------------
  const cables: WireRun[] = [];
  model.seats.forEach((seat, i) => {
    const back = new THREE.Vector3(-0.1, 0.03, -0.26).applyAxisAngle(new THREE.Vector3(0, 1, 0), TTY_YAW[i]).add(new THREE.Vector3(TTY_X[i], 0, TTY_Z));
    const end: [number, number, number] = [-0.2 + i * 0.12, 0.06, MACHINE_Z + 0.2];
    const run = new WireRun({
      points: [
        [back.x, back.y, back.z],
        [back.x, 0.01, back.z - 0.08],
        [end[0] + (back.x - end[0]) * 0.4, 0.01, MACHINE_Z + 0.42],
        [end[0], 0.01, MACHINE_Z + 0.34],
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

  // ---- the people --------------------------------------------------------------------------------------------------
  const names = ['you', 'your friend', 'a colleague', 'the operator'];
  const figs = model.seats.map((seat, i) => {
    const f = people.figure({ name: names[i], role: 'seated', position: seatPos(i), scale: 1.35 }) as PersonFigureExt;
    f.face(TTY_YAW[i] + Math.PI, 0);
    f.do('type', { drive: () => (seat.tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
    f.setVisible(seat.present);
    return f;
  });
  const arriving = new Map<number, number>();

  // ---- your keyboard on one terminal at a time -----------------------------------------------------------------------
  // Enter is RETURN alone (the driver echoes the line feed); | is \! in upper-case mode (V4 on), ^ before
  const extra: Record<string, string> = { Enter: '\r' };
  if (ed.lcaseOutput) extra['|'] = '\\!';
  else if (ed.pipes !== 'none') extra['|'] = '^';
  const keys = bindTerminalKeys(stage, sim, () => model.seats[model.active], { extra });
  const setActive = (i: number) => {
    model.active = i;
    hud.toast(`Your keyboard now types on ${model.seats[i].label}${i === 3 ? ', the console' : ''}.`);
  };

  // ---- the board (Inside) --------------------------------------------------------------------------------------------
  const board = stage.surface({ width: 1.86, height: 0.86, pxPerMetre: 820, emissive: true, name: 'process board' });
  board.mesh.position.set(0, 1.38, MACHINE_Z - 0.32);
  board.mesh.rotation.x = -0.12;
  root.add(board.mesh);
  stage.tagPart(board.mesh, 'unix-kernel', () => {
    const v = model.inspect();
    return { processes: v.procs.filter((b) => b.endedAgo === null).length, pipes: v.pipes.length, running: v.running ? `${v.running.pid} ${v.running.args}` : 'idle', scheduler: model.kernel.schedName };
  }, {
    name: 'The kernel’s tables',
    rule: 'Every process is a slot in the process table: its program, its user, its state, its priority, its open files. A shell runs a command by fork (a copy of itself) and exec (the copy becomes the command); a pipe is a buffer in the kernel with one process writing into it and another reading out.',
  });

  // ---- HUD ---------------------------------------------------------------------------------------------------------
  const panelEl = hud.panel({ title: `Unix · ${ed.name} · ${model.unix.machine.name}`, corner: 'tr' });
  const setClock = hud.readout(panelEl, 'Time', '');
  const setUsers = hud.readout(panelEl, 'Logged in', '');
  const setCpu = hud.readout(panelEl, 'Processor', '');
  const setKeys = hud.readout(panelEl, 'Your keyboard', '');
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  const rowC = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB, rowC);
  model.seats.forEach((seat, i) => hud.button(rowA, i === 3 ? 'console' : seat.label, () => setActive(i), { title: `Type on ${seat.label}` }));
  hud.button(rowB, 'Two people log in', () => model.twoLogIn(), { title: 'You and your friend log in; you type who and ps' });
  if (model.pipeCommand) hud.button(rowB, model.pipeCommand.replace('\\!', '|'), () => model.pipeDemo(), { title: `A pipe: ${model.pipeCommand} (watch it Inside)` });
  const you = model.seats[0];
  const carryBtn = hud.button(rowC, 'Send it for me', () => (you.op.scripted ? you.op.stop() : model.adapter.carry?.()), { primary: true, title: `You log in, mail the message to ${USERS.friend.name} and log out; ${USERS.friend.name} reads it later` });
  if (model.answerScript.length) hud.button(rowC, 'Answer while I sleep', () => model.setUpAnswer(), { title: 'Mail the message, write the answering script, ask cron to run it, and log out' });

  const acct = hud.panel({ title: 'At your Model 33', corner: 'bl' });
  const tips: string[] = [`login: ${USERS.you.name}   (your friend: ${USERS.friend.name})`];
  tips.push(ed.pipes === 'none' ? 'who · ls -l · date · ed · cat' : ed.pipes === 'filter' ? `who · ${model.pipeCommand} · ${ed.psPath} · cc hello.c · a.out` : `who · ps a · ${model.pipeCommand.replace('\\!', '|')} · cc hello.c · a.out`);
  tips.push(`mail ${USERS.friend.name} (then the letter, ${ed.mail === 'v7' ? 'a line with .' : '^D'})  ·  write ${USERS.friend.name}`);
  tips.push(`# erases a character, @ the line, RUB OUT interrupts${ed.cron !== 'none' ? ` · su: ${ROOT_PASSWORD}` : ''}`);
  if (ed.lcaseOutput) tips.push('the Model 33 has no | key: type \\! (or ^)');
  acct.append(h('div', { class: 'mono', style: 'font-size:12px; line-height:1.45; white-space:pre-wrap; max-width:440px;' }, tips.join('\n')));

  // ---- camera views ------------------------------------------------------------------------------------------------
  stage.addView('The terminal room', { position: [0.05, 1.75, 2.45], target: [0, 0.3, -0.35] });
  stage.addView('Your terminal', { position: [TTY_X[0] + 0.62, 0.64, TTY_Z + 0.62], target: [TTY_X[0] - 0.02, 0.2, TTY_Z - 0.16] });
  stage.addView('Your paper', { position: [TTY_X[0] + 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[0] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('Your friend’s paper', { position: [TTY_X[1] + 0.04, 0.42, TTY_Z + 0.06], target: [TTY_X[1] - 0.02, 0.25, TTY_Z - 0.2] });
  stage.addView('The PDP-11', { position: [0.55, 0.95, MACHINE_Z + 1.25], target: [0, 0.45, MACHINE_Z] });
  stage.addView('The front panel', { position: [machine.spots.panel.x + 0.05, machine.spots.panel.y + 0.06, MACHINE_Z + machine.spots.panel.z + 0.42], target: [machine.spots.panel.x, machine.spots.panel.y, MACHINE_Z + machine.spots.panel.z] });
  stage.addView('Inside: processes and pipes', { position: [0.2, 1.36, MACHINE_Z + 1.02], target: [0.2, 1.37, MACHINE_Z - 0.32] });
  stage.setView('The terminal room', false);

  // ---- Inside ----------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    for (const v of views) v.setInside(inside);
    for (const c of cables) c.setInside(inside);
    machine.setInside(inside);
    board.mesh.visible = inside;
    acct.style.display = inside ? 'none' : '';
    if (inside && stage.currentView === 'The terminal room') stage.setView('Inside: processes and pipes');
    if (!inside && stage.currentView === 'Inside: processes and pipes') stage.setView('The terminal room');
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  model.wake();

  let hudAt = 0;
  let boardAt = 0;
  let lastNow = -1;
  return {
    frame(dt) {
      keys.frame();
      for (const v of views) v.update(dt);
      for (const c of cables) c.update(dt);
      machine.update(dt);
      const now = sim.now;
      model.seats.forEach((seat, i) => {
        const f = figs[i];
        if (seat.present && !f.object.visible && !arriving.has(i)) {
          const [sx, , sz] = seatPos(i);
          f.setSeated(false);
          f.object.position.set(1.4, 0, sz + 0.05);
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
      if (board.mesh.visible && (performance.now() - boardAt > 120 || now !== lastNow)) {
        if (performance.now() - boardAt > 80) {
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
      setUsers(st.loggedIn.length ? st.loggedIn.join(', ') : 'nobody');
      const k = model.kernel;
      setCpu(k.running ? `running ${k.running.pid} ${k.running.name} · ${st.processes} processes` : `idle · ${st.processes} processes`);
      setKeys(`${model.seats[model.active].label}`);
      carryBtn.textContent = you.op.scripted ? 'Stop' : 'Send it for me';
      model.seats.forEach((seat, i) => {
        const who = seat.uid !== null && k.live.some((p) => p.tty === seat.line && p.uid === seat.uid) ? seat.user : i === 3 ? 'console' : 'not logged in';
        ttyLabels[i].set(`${seat.label}${model.active === i ? ' ⌨' : ''} · ${who}`);
      });
    },
    dispose() {
      keys.dispose();
      for (const o of owned) o.dispose();
    },
  };
}

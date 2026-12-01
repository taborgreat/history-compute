/**
 * D2's bench: the breadboard in the middle (switches left, eight relay mounts,
 * lamps right), the clerk who sets the switches from the telegram's address,
 * and the operator who keys it onto the line whose lamp lit.
 */
import * as THREE from 'three';
import { Sounds } from '../../bench/sound-throttle';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { buildBreadboardView } from '../../parts/breadboard/view';
import { buildKeyView } from '../../parts/key/view';
import { FLOW } from '../../parts/materials';
import { block, buildPoleLine, WireRun } from '../../parts/wire/view';
import type { D2Model } from './model';
import { lineName, type OfficePhase } from './office';
import './d2.css';

const BOARD_Z = -0.06;

export function buildD2View(ctx: ViewContext, model: D2Model): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];

  // ---- the board ------------------------------------------------------------------------------------------
  const board = buildBreadboardView(stage, model.board, {
    onWire: (added) => sounds.play(added ? 'click' : 'clack', { volume: 0.4 }),
    onSwitch: () => sounds.play('key-down', { volume: 0.5 }),
  });
  board.object.position.set(0, 0, BOARD_Z);
  stage.root.add(board.object);
  for (const r of model.board.relays) offs.push(r.relay.magnet.struck.on(() => sounds.play('relay', { volume: 0.22 }, `relay-${r.label}`)));

  // ---- the clerk at the switches, and the telegram on his desk --------------------------------------------------
  const desk = block(0.2, 0.05, 0.13, 'walnut');
  desk.position.set(-0.86, 0, 0.3);
  stage.root.add(desk);
  const form = stage.surface({ width: 0.13, height: 0.095, pxPerMetre: 4200, name: 'telegram form' });
  form.mesh.rotation.x = -Math.PI / 2;
  form.mesh.rotation.z = 0.08;
  form.mesh.position.set(-0.86, 0.0505, 0.3);
  stage.root.add(form.mesh);
  stage.tagPart(form.mesh, 'telegram-form', () => ({ to: model.office.destination, route: model.office.route ?? 'not yet routed' }), {
    name: 'The telegram form',
    rule: 'The address says where it goes. The clerk reads the city and the clock, sets the board’s switches, and the lamp that lights is the line it goes by.',
  });
  const clerk = people.figure({ name: 'the clerk', role: 'clerk', position: [-0.76, 0, 0.0] });
  clerk.object.rotation.y = Math.PI / 2;

  // ---- the operator, his key, and the line leaving the bench -------------------------------------------------------
  const opDesk = block(0.2, 0.045, 0.16, 'walnut');
  opDesk.position.set(0.9, 0, -0.24);
  stage.root.add(opDesk);
  const key = buildKeyView(stage, model.sender.key, { name: 'key', current: () => model.sender.line.current, iRef: 0.05, color: FLOW.current });
  key.object.position.set(0.9, 0.045, -0.24);
  key.object.rotation.y = Math.PI;
  stage.root.add(key.object);
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [1.05, 0, -0.24] });
  operator.setSeated(true);
  operator.object.rotation.y = -Math.PI / 2;
  const poles = buildPoleLine(stage, () => model.sender.line, {
    from: [0.78, 0, -0.52],
    to: [1.24, 0, -0.52],
    poles: 4,
    current: () => model.sender.line.current,
    iRef: 0.05,
    label: 'the line',
  });
  stage.root.add(poles.object);
  stage.root.updateMatrixWorld(true);
  const kb = key.posts.b.getWorldPosition(new THREE.Vector3());
  const toLine = new WireRun({
    points: [[kb.x, kb.y, kb.z], [kb.x, 0.05, kb.z - 0.04], [kb.x, 0.003, kb.z - 0.1], [poles.start.x, 0.003, poles.start.z + 0.02], [poles.start.x, poles.start.y, poles.start.z]],
    current: () => model.sender.line.current,
    iRef: 0.05,
    material: 'rubber',
    radius: 0.0015,
  });
  stage.root.add(toLine.object);

  // ---- labels and camera -------------------------------------------------------------------------------------------
  const lab = (text: string, at: [number, number, number], cls = 'd2-place') => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    stage.root.add(o);
    const l = stage.label(o, text, { className: cls });
    offs.push(() => l.dispose());
    return l;
  };
  lab('eight relays', [0.0, 0.13, BOARD_Z - 0.25]);
  const lineTag = lab('the line', [1.0, 0.36, -0.52], 'd2-line');

  stage.addView('Overview', { position: [0.02, 0.8, 0.88], target: [0.04, 0.0, -0.08] });
  stage.addView('The board', { position: [0, 0.72, 0.42], target: [0, 0.0, BOARD_Z] });
  stage.addView('The relays', { position: [0.02, 0.36, 0.3], target: [0.02, 0.02, BOARD_Z - 0.02] });
  stage.addView('The switches', { position: [-0.52, 0.32, 0.32], target: [-0.52, 0.01, BOARD_Z] });
  stage.addView('The lamps', { position: [0.54, 0.3, 0.3], target: [0.53, 0.02, BOARD_Z] });
  stage.addView('The operator', { position: [0.7, 0.32, 0.25], target: [0.95, 0.05, -0.25] });
  stage.addView('The clerk', { position: [-0.62, 0.32, 0.62], target: [-0.82, 0.06, 0.2] });
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'The routing office', corner: 'br' });
  panel.classList.add('d2-hud');
  const setTelegram = hud.readout(panel, 'Telegram', '');
  const setLamps = hud.readout(panel, 'Lamps', '');
  const setOffice = hud.readout(panel, 'Office', '');
  const routeBtn = hud.button(panel, 'Let the clerk route it', () => model.adapter.carry?.(), { primary: true, title: 'The clerk reads the address and the clock, sets the switches, reads the lamp, and the operator sends it' });
  const help = hud.panel({ title: 'Wiring', corner: 'tr' });
  help.classList.add('d2-help');
  help.append(Object.assign(document.createElement('div'), { className: 'd2-help-text', textContent: 'Drag from post to post to lay a wire. Click a wire to take it away. Click a switch, or press 1, 2, 3.' }));
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="d2-legend">
    <div><span class="dot" style="background:#ffb347"></span>current in the wires (24-volt battery)</div>
    <div><span class="dot" style="background:#9d7bff"></span>the magnetic field of a relay's coil</div>
    <div class="dim">Click a relay, a switch or a lamp for its rule.</div></div>`;
  const onMode = (m: string) => {
    board.setInside(m === 'inside');
    key.setInside(m === 'inside');
    poles.setInside(m === 'inside');
    toLine.setInside(m === 'inside');
    legend.style.display = m === 'inside' ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  const phaseText = (p: OfficePhase): string =>
    ({
      waiting: 'the telegram is on the desk',
      reading: 'the clerk reads the address and the clock',
      setting: 'the clerk sets the switches',
      looking: 'the clerk looks at the lamps',
      'no lamp': 'no lamp lit: the board is not wired for the rule',
      'two lamps': 'two lamps lit: the clerk cannot tell which line',
      held: 'held till the south line opens',
      sending: `the operator keys it on ${model.sender.lineName}`,
      sent: `sent on ${model.sender.lineName}`,
    })[p];

  // ---- the telegram form --------------------------------------------------------------------------------------------
  let formSig = '';
  const drawForm = () => {
    const m = courier.message;
    const sig = `${m?.id}:${model.office.destination}:${model.office.route}:${m?.sent}`;
    if (sig === formSig) return;
    formSig = sig;
    const { ctx: g, canvas } = form;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f2ead6';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#8a7a5a';
    g.lineWidth = 3;
    g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = '#4a3c28';
    g.textAlign = 'center';
    g.font = `bold ${Math.round(H * 0.08)}px Georgia, serif`;
    g.fillText('TELEGRAM', W / 2, H * 0.13);
    g.textAlign = 'left';
    g.font = `${Math.round(H * 0.065)}px Georgia, serif`;
    g.fillText(`To: ${model.office.destination}`, 24, H * 0.26);
    g.font = `italic ${Math.round(H * 0.058)}px Georgia, serif`;
    const words = (m?.text ?? '').split(' ');
    let line = '';
    let y = H * 0.38;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > W - 50 && line) {
        g.fillText(line, 24, y);
        line = w;
        y += H * 0.08;
        if (y > H * 0.78) break;
      } else line = t;
    }
    if (y <= H * 0.78) g.fillText(line, 24, y);
    const r = model.office.route;
    if (r) {
      g.save();
      g.translate(W * 0.7, H * 0.84);
      g.rotate(-0.12);
      g.strokeStyle = g.fillStyle = r === 'hold' ? '#7a4a1a' : '#1f4f8a';
      g.lineWidth = 4;
      g.font = `bold ${Math.round(H * 0.075)}px Georgia, serif`;
      const s = r === 'south' ? 'SOUTH LINE' : r === 'hold' ? 'HOLD: 8:00' : 'OTHER LINE';
      const tw = g.measureText(s).width;
      g.strokeRect(-tw / 2 - 10, -H * 0.07, tw + 20, H * 0.11);
      g.textAlign = 'center';
      g.fillText(s, 0, H * 0.012);
      g.restore();
    }
    form.update();
  };

  // ---- every frame ----------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let clerkDoing = '';
  let opDoing = '';
  const clerkDo = (a: 'read' | 'press' | 'look' | 'idle' | 'write') => {
    if (a === clerkDoing) return;
    clerkDoing = a;
    clerk.do(a);
  };
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      sounds.setRate(dt > 0 ? simDt / dt : 0);
      board.update(Math.min(simDt, dt * 3));
      key.update();
      key.step(Math.min(simDt, dt * 3));
      poles.step(Math.min(simDt, dt * 3));
      toLine.update(Math.min(simDt, dt * 3));
      const p = model.office.phase;
      clerkDo(p === 'reading' ? 'read' : p === 'setting' ? 'press' : p === 'looking' ? 'look' : 'idle');
      const sending = model.sender.sending;
      const want = sending ? 'key' : 'idle';
      if (want !== opDoing) {
        opDoing = want;
        if (sending) operator.do('key', { drive: () => model.sender.key.lever.at() });
        else operator.do('idle');
      }
      drawForm();
      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        const tod = sim.timeOfDay();
        setTelegram(`for ${model.office.destination}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        setLamps(model.board.lamps.map((l, i) => `${model.board.lit(i) ? '●' : '○'} ${l.caption || `lamp ${i + 1}`}`).join('   '));
        setOffice(phaseText(p));
        lineTag.set(model.office.route ? lineName(model.office.route === 'hold' ? 'south' : model.office.route, model.office.destination) : 'the line');
        routeBtn.disabled = model.office.busy || courier.allSent;
      }
    },
    dispose() {
      for (const o of offs) o();
      board.dispose();
      key.dispose();
      poles.dispose();
      toLine.dispose();
    },
  };
}


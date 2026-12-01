/**
 * H5's bench. On the left, home: your VT05 (real size), the telephone (the
 * telephone part's Western Electric 500 desk set, its dial the carried dial,
 * its switch hook the model's), and the acoustic coupler (the modem part).
 * Across the back runs the telephone line, on poles, through a scale model
 * of the exchange, to the right: the computer centre, with the computer and
 * its Bell 103A data set as scale models and the operator's Model 33 console
 * at real size.
 *
 * Use it: click the handset to pick it up (or put it back), click the dial's
 * holes, click the coupler to press the handset into its cups, and type on
 * your keyboard. The tones play through the bench's sound at real speed.
 * Inside: the coupler opens (loudspeaker, microphone, oscillator, filters,
 * detectors), and a meter shows which tones are on the line now.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { LINE_NOISE } from '../../parts/modem';
import { buildCouplerView, ModemSound } from '../../parts/modem/view';
import type { PersonFigureExt } from '../../parts/people';
import { buildDeskSetView } from '../../parts/telephone/desk';
import { bindGlassKeys, buildGlassTerminalView } from '../../systems/terminal/glass/view';
import { buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import { COMPUTER_NUMBER_SHOWN, type H5Model, type NoiseLevel } from './model';
import './h5.css';

defineMaterial('h5-brick', { color: 0x8a4b36, metalness: 0, roughness: 0.9 });
defineMaterial('h5-roof', { color: 0x3a3a3c, metalness: 0.1, roughness: 0.7 });
defineMaterial('h5-cabinet', { color: 0x5d7f9e, metalness: 0.15, roughness: 0.5 });
defineMaterial('h5-dataset', { color: 0x8a8f93, metalness: 0.15, roughness: 0.5 });

const VT = new THREE.Vector3(-0.86, 0, 0.0);
const PHONE = new THREE.Vector3(-0.36, 0, -0.12);
const COUPLER = new THREE.Vector3(-0.36, 0, 0.24);
const EXCHANGE = new THREE.Vector3(0.05, 0, -0.42);
const TTY = new THREE.Vector3(0.78, 0, 0.02);
const COMPUTER = new THREE.Vector3(1.08, 0, -0.46);
const DATASET = new THREE.Vector3(0.62, 0, -0.42);
const LINE_Y = 0.24;
const NOISE_STEPS: NoiseLevel[] = ['quiet', 'crackly', 'noisy', 'storm'];

export function buildModemView(ctx: ViewContext, model: H5Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const root = new THREE.Group();
  root.name = 'h5';
  stage.root.add(root);
  const labels: { dispose(): void }[] = [];
  const disposers: (() => void)[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- home: the VT05 --------------------------------------------------------------------------------------------------------------
  const vt = buildGlassTerminalView({ stage, audio, sim }, model.term, { name: 'vt05', volume: 0.5 });
  vt.object.position.copy(VT);
  root.add(vt.object);
  const keys = bindGlassKeys(stage, sim, model.term);
  disposers.push(() => keys.dispose());
  labels.push(stage.label(vt.object, 'Your VT05 · 300 baud\ntype on your keyboard', { offset: [0, 0.56, -0.2], className: 'h5-place' }));

  // ---- the telephone: a 500 desk set (the telephone part), its dial (the dial part), its switch hook -----------------------------
  // the handset is on its cradle, in the coupler's cups, or (while at your ear) held by you: the hook lifts it away and hides it
  const liftOrHang = () => (model.handset === 'cradle' ? model.liftHandset() : model.hangUp());
  const desk = buildDeskSetView(stage, { hook: model.hook }, { name: 'telephone', dial: model.dial, onDial: (d) => model.dialDigit(d), onHandset: liftOrHang });
  const phone = desk.object;
  phone.position.copy(PHONE);
  root.add(phone);
  labels.push(stage.label(phone, `the telephone\ncall ${COMPUTER_NUMBER_SHOWN}`, { offset: [0, 0.24, 0], className: 'h5-place' }));
  stage.tagPart(phone, 'telephone', () => ({ handset: model.handset, call: model.stage, dialled: model.dialled || '—' }), {
    name: 'Telephone (a Western Electric 500 desk set)',
    rule: 'Lift the handset and the switch hook’s plungers rise: its contact closes the line’s loop, the exchange hears it and sends dial tone. The dial breaks the loop once for each unit of a digit; the exchange counts the breaks. The handset’s mouthpiece turns sound into a varying current, its earpiece the current back into sound: whatever sound it is, a voice or a modem’s tones.',
  });
  stage.interact(phone, { cursor: 'pointer', onClick: liftOrHang });

  // ---- the acoustic coupler ----------------------------------------------------------------------------------------------------------
  const coupler = buildCouplerView(stage, model.line.originate, {
    name: 'coupler',
    onClick: () => {
      if (model.handset === 'coupler') model.liftHandset();
      else model.couple();
    },
  });
  coupler.object.position.copy(COUPLER);
  coupler.object.rotation.y = -0.15;
  root.add(coupler.object);
  labels.push(stage.label(coupler.object, 'acoustic coupler\n(a Bell 103 inside)', { offset: [0, 0.16, 0], className: 'h5-place' }));
  // the coupler's cable to the VT05 (RS-232): start-stop characters, the carried framing
  const rs232 = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(COUPLER.x - 0.13, 0.02, COUPLER.z), v3(-0.5, 0.006, 0.2), v3(VT.x + 0.2, 0.006, VT.z - 0.4), v3(VT.x + 0.15, 0.06, VT.z - 0.55)]), 40, 0.004, 6), mat('rubber'));
  rs232.name = 'rs232';
  root.add(rs232);
  stage.tagPart(rs232, 'start-stop', () => ({ speed: '300 baud', 'a character': 'start · 8 data units, low bit first · stop: 10 units, 33.3 ms', 'line now': model.homeLine.toHost.value ? 'mark (resting)' : 'space' }));

  // ---- the telephone line: home → the exchange → the computer centre ---------------------------------------------------------
  const lineGroup = new THREE.Group();
  lineGroup.name = 'telephone-line';
  const pts = [v3(PHONE.x - 0.05, 0.05, PHONE.z - 0.11), v3(-0.3, LINE_Y, -0.52), v3(-0.12, LINE_Y, -0.55), v3(EXCHANGE.x, 0.17, EXCHANGE.z - 0.02), v3(0.26, LINE_Y, -0.55), v3(0.44, LINE_Y, -0.52), v3(DATASET.x, 0.05, DATASET.z)];
  for (const p of [pts[1], pts[2], pts[4], pts[5]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, LINE_Y + 0.01, 8), mat('pole-wood'));
    pole.position.set(p.x, (LINE_Y + 0.01) / 2, p.z);
    pole.castShadow = true;
    lineGroup.add(pole);
  }
  const lineCurve = new THREE.CatmullRomCurve3(pts);
  const lineMat = new THREE.MeshStandardMaterial({ color: 0x2b2b28, emissive: 0x000000, emissiveIntensity: 1, roughness: 0.7 });
  lineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(lineCurve, 120, 0.0022, 6), lineMat));
  root.add(lineGroup);
  stage.tagPart(lineGroup, 'telephone-line', () => ({ noise: LINE_NOISE[model.noise].label, clicks: model.line.counts.clicks, 'drop-outs': model.line.counts.dropouts, through: model.line.through ? 'yes' : 'no' }), {
    name: 'The telephone line',
    rule: 'A pair of copper wires from your house to the exchange, and from the exchange onward to the computer centre, carrying sound from about 300 to 3,400 Hz. It adds what it picks up: hiss, the clicks of switches, crackle, a moment when the line drops out. The modems’ tones go both ways on it at once.',
  });
  // the exchange: a scale-model building
  const exch = new THREE.Group();
  exch.name = 'exchange';
  const bldg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.12), mat('h5-brick'));
  bldg.position.y = 0.07;
  bldg.castShadow = true;
  exch.add(bldg);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 0.14), mat('h5-roof'));
  roof.position.y = 0.146;
  exch.add(roof);
  for (let i = 0; i < 4; i++) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.002), glowMaterial(0xffe2a0, 0.35));
    win.position.set(-0.075 + i * 0.05, 0.08, 0.061);
    exch.add(win);
  }
  exch.position.copy(EXCHANGE);
  root.add(exch);
  labels.push(stage.label(exch, 'the exchange (scale model)', { offset: [0, 0.2, 0], className: 'h5-place' }));
  stage.tagPart(exch, 'exchange', () => ({ call: model.stage, dialled: model.dialled || '—' }), {
    name: 'The telephone exchange',
    rule: 'Counts the breaks your dial makes in the line’s current, one digit at a time; when the number is complete its switches find the computer centre’s line and ring it; when the data set there answers, it joins the two lines. From then on it carries whatever sound you make.',
  });

  // the noise knob, beside the exchange
  const knob = new THREE.Group();
  knob.name = 'noise-knob';
  const kbox = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.045), mat('h5-roof'));
  kbox.position.y = 0.0225;
  knob.add(kbox);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 20), mat('bakelite'));
  dial.rotation.x = Math.PI / 2;
  dial.position.set(0, 0.025, 0.026);
  knob.add(dial);
  const pointerPivot = new THREE.Group();
  pointerPivot.position.set(0, 0.025, 0.031);
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.013, 0.002), glowMaterial(0xff6b4a, 0.8));
  pointer.position.y = 0.007;
  pointerPivot.add(pointer);
  knob.add(pointerPivot);
  knob.position.set(EXCHANGE.x + 0.2, 0, EXCHANGE.z + 0.16);
  root.add(knob);
  const knobTag = stage.label(knob, '', { offset: [0, 0.08, 0], className: 'h5-knob' });
  labels.push(knobTag);
  const turnKnob = () => {
    const i = NOISE_STEPS.indexOf(model.noise);
    const next = NOISE_STEPS[(i + 1) % NOISE_STEPS.length];
    model.setNoise(next);
    audio.play('ratchet', { volume: 0.3 });
    hud.toast(`Tonight: ${LINE_NOISE[next].label}.`, 2200);
  };
  stage.interact(knob, { cursor: 'pointer', onClick: turnKnob });
  stage.tagPart(knob, 'noise-knob', () => ({ line: LINE_NOISE[model.noise].label }), { name: 'The noise knob (the bench’s own)', rule: 'Sets what the line adds: a quiet line, a crackly one, a noisy one, a thunderstorm. Click to turn it.' });

  // ---- the computer centre: the data set, the computer, the console -------------------------------------------------------------
  const ds = new THREE.Group();
  ds.name = 'data-set';
  const dsBox = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.07), mat('h5-dataset'));
  dsBox.position.y = 0.025;
  dsBox.castShadow = true;
  ds.add(dsBox);
  const dsLamps: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x000000, emissiveIntensity: 1.4 });
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.005, 0.002), m);
    l.position.set(-0.025 + i * 0.02, 0.035, 0.036);
    ds.add(l);
    dsLamps.push(m);
  }
  ds.position.copy(DATASET);
  root.add(ds);
  labels.push(stage.label(ds, 'Bell 103A data set\n(answers the call)', { offset: [0, 0.12, 0], className: 'h5-place' }));
  stage.tagPart(ds, 'modem', () => model.line.answer.stateCard());
  const comp = new THREE.Group();
  comp.name = 'computer';
  for (let k = 0; k < 3; k++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.09), mat(k === 1 ? 'h5-dataset' : 'h5-cabinet'));
    c.position.set((k - 1) * 0.075, 0.13, 0);
    c.castShadow = true;
    comp.add(c);
  }
  comp.position.copy(COMPUTER);
  root.add(comp);
  labels.push(stage.label(comp, 'the computer (scale model)', { offset: [0, 0.33, 0], className: 'h5-place' }));
  stage.tagPart(comp, 'computer', () => ({ messages: model.messages.length, 'last message': model.messages[model.messages.length - 1] ?? '—' }), {
    name: 'The computer and its message program (a stand-in)',
    rule: 'Its serial port reads the start-stop characters the data set decodes. The program echoes each one back, so what you see is what it got; it keeps your lines until an empty one, files the message, and prints it on the operator’s console.',
  });
  root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(DATASET.x + 0.045, 0.02, DATASET.z), v3(0.85, 0.006, -0.4), v3(COMPUTER.x - 0.1, 0.03, COMPUTER.z)]), 20, 0.0025, 6), mat('rubber')));
  const tty = buildModel33View({ stage, audio }, model.console, { name: 'console', interactive: false, volume: 0.35 });
  tty.object.position.copy(TTY);
  tty.object.rotation.y = -0.12;
  root.add(tty.object);
  labels.push(stage.label(tty.object, 'the operator’s console: a Model 33', { offset: [0, 0.5, -0.15], className: 'h5-place' }));
  root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(TTY.x + 0.1, 0.006, TTY.z - 0.25), v3(1.0, 0.006, -0.3), v3(COMPUTER.x, 0.03, COMPUTER.z + 0.05)]), 20, 0.0025, 6), mat('rubber')));

  // ---- the tones on the line now (Inside) --------------------------------------------------------------------------------------
  const meter = stage.surface({ width: 0.26, height: 0.11, pxPerMetre: 1600, emissive: true, name: 'tone-meter' });
  meter.mesh.position.set(COUPLER.x + 0.27, 0.16, COUPLER.z - 0.02);
  meter.mesh.rotation.set(-0.45, -0.2, 0);
  root.add(meter.mesh);
  const drawMeter = () => {
    const { ctx: g, canvas } = meter;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = 'rgba(10,14,18,0.94)';
    g.fillRect(0, 0, W, H);
    g.font = '15px ui-monospace, Consolas, monospace';
    g.fillStyle = '#cfe8ff';
    g.fillText('on the line now', 8, 18);
    const o = model.line.originate.tone.value;
    const a = model.line.answer.tone.value;
    const bars: [number, string, boolean][] = [
      [1070, 'yours 0', o === 1070],
      [1270, 'yours 1', o === 1270],
      [2025, 'its 0', a === 2025],
      [2225, 'its 1', a === 2225],
    ];
    bars.forEach(([f, name, on], i) => {
      const x = 14 + i * ((W - 28) / 4);
      const bw = (W - 28) / 4 - 14;
      g.fillStyle = on ? (f < 2000 ? '#6fd3ff' : '#7ee081') : '#2a3138';
      g.fillRect(x, 30, bw, H - 70);
      g.fillStyle = '#cfe8ff';
      g.fillText(`${f}`, x + 2, H - 24);
      g.fillStyle = '#8d9aa6';
      g.fillText(name, x + 2, H - 6);
    });
    meter.update();
  };
  const onMode = (m: string) => {
    const inside = m === 'inside';
    meter.mesh.visible = inside;
    coupler.setInside(inside);
    desk.setInside(inside);
    vt.setInside(inside);
    tty.setInside(inside);
  };
  disposers.push(stage.onMode(onMode));
  onMode(stage.mode);

  // ---- people ---------------------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'seated handset', position: [VT.x - 0.16, 0, VT.z + 0.6], scale: 1.4 }) as PersonFigureExt;
  you.setSeated(true, 'chair');
  you.object.rotation.y = Math.PI + 0.2;
  const friend = people.figure({ name: 'your friend, the operator', role: 'operator seated', position: [TTY.x + 0.12, 0, TTY.z + 0.56], scale: 1.4 }) as PersonFigureExt;
  friend.setSeated(true, 'chair');
  friend.object.rotation.y = Math.PI + 0.1;
  let youDoing = '';
  let friendDoing = '';
  let msgsSeen = 0;

  // ---- sound ------------------------------------------------------------------------------------------------------------------------
  const sound = new ModemSound(audio, model.line, 0.3);

  // ---- cameras -----------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [-0.05, 1.2, 1.85], target: [-0.05, 0.12, -0.05] });
  stage.addView('Home', { position: [-0.62, 0.75, 1.0], target: [-0.6, 0.18, -0.05] });
  stage.addView('The coupler', { position: [-0.3, 0.42, 0.62], target: [-0.36, 0.08, 0.15] });
  stage.addView('The telephone', { position: [PHONE.x + 0.06, 0.27, PHONE.z + 0.36], target: [PHONE.x, 0.06, PHONE.z] });
  stage.addView('Your screen', { position: [VT.x, 0.42, VT.z + 0.62], target: [VT.x, 0.3, VT.z - 0.1] });
  stage.addView('The exchange and the line', { position: [0.1, 0.5, 0.35], target: [0.08, 0.12, -0.45] });
  stage.addView('The computer centre', { position: [0.82, 0.75, 0.95], target: [0.82, 0.2, -0.15] });
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Calling the computer', corner: 'tr', className: 'h5-panel' });
  const setHandset = hud.readout(panel, 'Handset', '');
  const setCall = hud.readout(panel, 'Call', '');
  const setCarrier = hud.readout(panel, 'Carrier', '');
  const setLine = hud.readout(panel, 'Line', '');
  const setGarble = hud.readout(panel, 'Garbled', '');
  const row1 = h('div', { class: 'h5-row' });
  const liftBtn = h('button', { class: 'btn small', onclick: () => (model.handset === 'cradle' ? model.liftHandset() : model.hangUp()) }, 'Pick up');
  const dialBtn = h('button', { class: 'btn small', title: `Dial ${COMPUTER_NUMBER_SHOWN} at a person's pace`, onclick: () => model.dialNumber() }, `Dial ${COMPUTER_NUMBER_SHOWN}`);
  const cupBtn = h('button', { class: 'btn small', title: 'Press the handset into the coupler’s cups', onclick: () => (model.handset === 'coupler' ? model.liftHandset() : model.couple()) }, 'Into the coupler');
  row1.append(liftBtn, dialBtn, cupBtn);
  const row2 = h('div', { class: 'h5-row' });
  const sendBtn = h('button', { class: 'btn small primary', title: 'Do it all: dial, couple, type your message', onclick: () => model.adapter.carry?.() }, 'Send your message');
  const noiseBtn = h('button', { class: 'btn small', onclick: turnKnob }, 'Line noise ↻');
  const hearBtn = h('button', { class: 'btn small', title: 'Hear the line (at real speed)', onclick: () => (sound.enabled = !sound.enabled) }, 'Sound: on');
  row2.append(sendBtn, noiseBtn, hearBtn);
  panel.append(row1, row2, h('div', { class: 'h5-hint' }, 'Pick up, dial, and wait for the computer’s whistle; then press the handset into the coupler and type. Listen at 1× speed: the tones are the bits. Slow the clock to watch the Wire lens.'));

  // ---- every frame --------------------------------------------------------------------------------------------------------------
  let place = '';
  let hudAt = 0;
  let meterAt = 0;
  return {
    frame(dt) {
      keys.frame();
      vt.update();
      tty.update(dt);
      coupler.update();
      sound.update(ctx.clock);
      // the handset: in the coupler's cups, or the desk set's (on its cradle, or lifted away to your ear as its hook says)
      if (model.handset !== place) {
        place = model.handset;
        if (place === 'coupler') coupler.seat(desk.handset.object);
        else desk.cradle();
      }
      desk.update();
      desk.step(dt);
      // you: on the telephone while the handset is at your ear; typing while the line is up
      const yNow = model.handset === 'ear' ? 'phone' : model.stage === 'connected' && model.typist.busy ? 'type' : 'idle';
      if (yNow !== youDoing) {
        youDoing = yNow;
        if (yNow === 'phone') you.do('phone', { drive: () => 0 });
        else you.do(yNow as 'type' | 'idle');
      }
      const fNow = model.messages.length ? 'read' : 'idle';
      if (fNow !== friendDoing) {
        friendDoing = fNow;
        friend.do(fNow as 'read' | 'idle');
      }
      if (model.messages.length > msgsSeen) {
        msgsSeen = model.messages.length;
        friend.say('A message off the line!', 2400);
      }
      // the line glows while the tones are on it
      const up = model.line.through;
      lineMat.emissive.setHex(up ? (model.line.up ? 0x1d4f6e : 0x3a2a10) : 0x000000);
      dsLamps[0].emissive.setHex(model.line.onLine.answer ? 0x3fe06a : 0x000000);
      dsLamps[1].emissive.setHex(model.line.answer.carrier.value ? 0x3fe06a : 0x000000);
      dsLamps[2].emissive.setHex(model.line.answer.sending && !model.farLine.toTerminal.value ? 0xffb347 : 0x000000);
      pointerPivot.rotation.z = 1.9 - NOISE_STEPS.indexOf(model.noise) * 1.25;

      const now = performance.now();
      if (stage.mode === 'inside' && now - meterAt > 60) {
        meterAt = now;
        drawMeter();
      }
      if (now - hudAt > 150) {
        hudAt = now;
        setHandset(model.handset === 'cradle' ? 'on its cradle' : model.handset === 'ear' ? 'at your ear' : 'in the coupler');
        setCall(model.stage + (model.dialled ? ` · ${model.dialled.replace(/^(\d{3})(\d+)/, '$1-$2')}` : ''));
        setCarrier(`yours ${model.line.originate.carrier.value ? 'on' : 'off'} · theirs ${model.line.answer.carrier.value ? 'on' : 'off'}`);
        setLine(LINE_NOISE[model.noise].label);
        const s = model.stats();
        setGarble(`${s.garbledOut} going · ${s.garbledEcho} coming back`);
        knobTag.set(`line: ${model.noise === 'storm' ? 'thunderstorm' : model.noise}`);
        liftBtn.textContent = model.handset === 'cradle' ? 'Pick up' : 'Hang up';
        cupBtn.textContent = model.handset === 'coupler' ? 'Out of the coupler' : 'Into the coupler';
        hearBtn.textContent = sound.enabled ? 'Sound: on' : 'Sound: off';
        dialBtn.disabled = model.stage !== 'idle' && model.stage !== 'dial tone';
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const l of labels) l.dispose();
      sound.dispose();
      vt.dispose();
      tty.dispose();
      coupler.dispose();
      desk.dispose();
    },
  };
}

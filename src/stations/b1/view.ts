/**
 * B1's bench:
 *
 *   You (left)                         the line on its poles (back)                 Your friend (right)
 *   battery · desk set · bell box  ─────────────────────────────────────────  bell box · desk set · armchair
 *                      the transmitter, opened        the receiver, opened (front)
 *
 * Everything is posed from the model every frame: the hook, the receiver, the
 * crank, the bell's clapper, the transmitter's diaphragm and granules, the
 * receiver's diaphragm. Inside: the talking current in amber, the ringing
 * current in blue, the magnets' fields.
 *
 * Sound: the far earpiece plays through the Bench's one AudioContext, at real
 * speed only. The microphone opens only when you ask for it, and closes when
 * you leave or turn it off.
 */
import * as THREE from 'three';
import { Sounds } from '../../bench/sound-throttle';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonFigure } from '../../contracts/view';
import { sec } from '../../core/time';
import { buildBatteryView, type BatteryView } from '../../parts/battery/view';
import { FLOW, mat } from '../../parts/materials';
import { EarpiecePlayer, MicError, MicMouthpiece, micProblemText } from '../../parts/telephone/audio-io';
import { buildBellBoxView, buildCandlestickView, buildReceiverCutaway, buildTransmitterCutaway, type BellBoxView, type CandlestickView, type CutawayView } from '../../parts/telephone/view';
import { buildEarthPlate, buildPoleLine, WireRun, type PoleLineView, type V3 } from '../../parts/wire/view';
import { h } from '../../ui/dom';
import type { TelephoneLineModel } from './model';
import './b1.css';

// where things stand
const YOU_PHONE: V3 = [-0.8, 0, 0.1];
const YOU_BELL: V3 = [-1.0, 0, -0.2];
const YOU_BATTERY: V3 = [-1.04, 0, 0.32];
const YOU_SEAT: V3 = [-0.6, 0, 0.3];
const FRIEND_PHONE: V3 = [0.8, 0, 0.1];
const FRIEND_BELL: V3 = [1.0, 0, -0.2];
const FRIEND_CHAIR: V3 = [1.14, 0, 0.44];
const FRIEND_AT_PHONE: V3 = [0.6, 0, 0.3];
const FRIEND_DOOR: V3 = [1.36, 0, 0.66];
const TX_OPEN: V3 = [-0.24, 0, 0.3];
const RX_OPEN: V3 = [0.26, 0, 0.3];
const POLES_FROM = -0.68;
const POLES_TO = 0.68;
const POLES_Z = -0.44;
const EARTH_YOU: V3 = [-1.18, 0, -0.42];
const EARTH_FRIEND: V3 = [1.18, 0, -0.42];
const Y = 0.003;
/** Earpiece sound: 1 (what 1 mA of voice current makes) to this much of full scale. */
const EAR_SCALE = 0.11;
const tmp = new THREE.Vector3();

export function buildTelephoneView(ctx: ViewContext, model: TelephoneLineModel): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const root = new THREE.Group();
  root.name = 'telephone-bench';
  stage.root.add(root);
  // the shared throttle, one for each shortest gap between two sounds of a kind (wall ms); none sound while the clock runs fast
  const sounds = { bell: new Sounds(audio, 85), hook: new Sounds(audio, 30), crank: new Sounds(audio, 40) };
  const offs: (() => void)[] = [];
  const labels: { dispose(): void }[] = [];
  const iRef = Math.max(0.01, model.workingCurrent());

  // ---- the two telephones -------------------------------------------------------------------------------
  const place = <T extends { object: THREE.Object3D }>(v: T, at: V3, rotY = 0): T => {
    v.object.position.set(...at);
    v.object.rotation.y = rotY;
    root.add(v.object);
    return v;
  };
  const yourPhone: CandlestickView = place(
    buildCandlestickView(stage, model.you, { name: 'your-telephone', scale: 0.9, onReceiver: () => model.toggleHook(), liftedAt: [0.1, 0.27, 0.08], liftedTilt: -0.7, iRef }),
    YOU_PHONE,
  );
  const yourBell: BellBoxView = place(buildBellBoxView(stage, model.you, { name: 'your-bell', onCrank: (d) => model.crank(d), iRef: 0.04 }), YOU_BELL, 0.35);
  const friendPhone: CandlestickView = place(
    buildCandlestickView(stage, model.friend, { name: 'friend-telephone', scale: 0.9, liftedAt: [-0.1, 0.27, 0.08], liftedTilt: 0.7, iRef }),
    FRIEND_PHONE,
  );
  const friendBell: BellBoxView = place(buildBellBoxView(stage, model.friend, { name: 'friend-bell', iRef: 0.04 }), FRIEND_BELL, -0.35);
  const battery: BatteryView = place(
    buildBatteryView(stage, model.battery, { name: 'battery', title: 'your battery (Leclanché cells)', maxWidth: 0.24, maxDepth: 0.16, iRef, labelAlways: false }),
    YOU_BATTERY,
  );
  const txOpen: CutawayView = place(buildTransmitterCutaway(stage, model.you.transmitter, { name: 'transmitter-opened', scale: 1.25, title: 'Your transmitter, opened', iRef }), TX_OPEN);
  const rxOpen: CutawayView = place(buildReceiverCutaway(stage, model.friend.receiver, { name: 'receiver-opened', scale: 1.2, title: 'Your friend’s receiver, opened', iRef }), RX_OPEN);
  const parts = [yourPhone, yourBell, friendPhone, friendBell, battery, txOpen, rxOpen];

  // ---- the line on its poles; a second wire for a metallic circuit; earth plates for an earth return -------
  const lineLabel = () => `${model.config.miles} miles · ${model.kind.short} · ${Math.round(model.line.ohms)} Ω`;
  const talkI = () => (model.loopClosed ? model.lineCurrent.value : 0);
  const lineI = () => talkI() + model.ringLine.current;
  const poles: PoleLineView = buildPoleLine(stage, () => null, { from: [POLES_FROM, 0, POLES_Z], to: [POLES_TO, 0, POLES_Z], poles: 8, current: lineI, iRef, label: lineLabel() });
  root.add(poles.object);
  stage.tagPart(poles.object, 'wire', () => ({
    line: model.kind.name,
    length: `${model.config.miles} miles`,
    resistance: `${Math.round(model.line.ohms)} Ω (${model.kind.loopOhmsPerMile} Ω a mile of line)`,
    current: `${(talkI() * 1000).toFixed(1)} mA`,
    'return path': model.kind.earthReturn ? 'the earth' : 'the second wire',
  }));
  // the second wire of a metallic circuit, on insulators beside the first
  const second = new THREE.Group();
  root.add(second);
  const pts2: V3[] = [];
  const poleH = 0.26;
  for (let i = 0; i < 8; i++) {
    const x = POLES_FROM + ((POLES_TO - POLES_FROM) * i) / 7;
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 0.01, 10), mat('insulator-glass'));
    ins.position.set(x, poleH - 0.01, POLES_Z + 0.02);
    second.add(ins);
  }
  for (let i = 0; i < 7; i++) {
    for (let s = 0; s < 8; s++) {
      const u = s / 8;
      const x = POLES_FROM + ((POLES_TO - POLES_FROM) * (i + u)) / 7;
      pts2.push([x, poleH - 0.005 - 0.012 * 4 * u * (1 - u), POLES_Z + 0.02]);
    }
  }
  pts2.push([POLES_TO, poleH - 0.005, POLES_Z + 0.02]);
  const wire2 = new WireRun({ points: pts2, current: () => -lineI(), iRef, radius: 0.0008, material: 'copper', smooth: true });
  second.add(wire2.object);
  const earths = new THREE.Group();
  root.add(earths);
  for (const at of [EARTH_YOU, EARTH_FRIEND]) {
    const e = buildEarthPlate();
    e.position.set(...at);
    earths.add(e);
  }

  // ---- hookup wires ------------------------------------------------------------------------------------------------
  root.updateMatrixWorld(true);
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const wires: WireRun[] = [];
  const run = (pts: V3[], current: () => number, o: { color?: number; material?: string | null; ref?: number } = {}) => {
    const w = new WireRun({ points: pts, current, iRef: o.ref ?? iRef, radius: 0.0016, material: o.material === undefined ? 'wire-insulated' : o.material, color: o.color ?? FLOW.current });
    root.add(w.object);
    wires.push(w);
    return w;
  };
  const flat = (a: THREE.Vector3, via: [number, number][], b: THREE.Vector3): V3[] => [
    [a.x, a.y, a.z],
    [a.x, Y, a.z],
    ...via.map(([x, z]) => [x, Y, z] as V3),
    [b.x, Y, b.z],
    [b.x, b.y, b.z],
  ];
  const yourT = W(yourPhone.terminal);
  const yourB = W(yourBell.terminal);
  const frT = W(friendPhone.terminal);
  const frB = W(friendBell.terminal);
  const p0 = poles.start;
  const p1 = poles.end;
  // battery + → your desk set → your bell box → the line
  run(flat(W(battery.plus), [[YOU_BATTERY[0] + 0.16, YOU_BATTERY[2]]], yourT), talkI);
  run(flat(yourT, [[YOU_PHONE[0] - 0.08, yourT.z]], yourB), talkI);
  run([[yourB.x, yourB.y, yourB.z], [yourB.x, 0.22, yourB.z - 0.04], [p0.x, p0.y, p0.z]], lineI);
  // the line → your friend's bell box → their desk set
  run([[p1.x, p1.y, p1.z], [frB.x, 0.22, frB.z - 0.04], [frB.x, frB.y, frB.z]], lineI);
  run(flat(frB, [[FRIEND_PHONE[0] + 0.08, frB.z]], frT), talkI);
  // the return: the earth plates (earth return) or the second wire
  const ret = new THREE.Group();
  root.add(ret);
  const retEarth: WireRun[] = [];
  const retWire: WireRun[] = [];
  {
    const a = run(flat(frT, [[EARTH_FRIEND[0], frT.z]], new THREE.Vector3(EARTH_FRIEND[0], 0.004, EARTH_FRIEND[2])), talkI);
    const b = run(flat(new THREE.Vector3(EARTH_YOU[0], 0.004, EARTH_YOU[2]), [[EARTH_YOU[0], W(battery.minus).z]], W(battery.minus)), talkI);
    // the earth carries it back: along the table's edge in the Inside lens
    const e = run(
      [
        [EARTH_FRIEND[0], 0.004, EARTH_FRIEND[2]],
        [1.3, -0.02, EARTH_FRIEND[2]],
        [1.3, -0.02, 0.69],
        [-1.3, -0.02, 0.69],
        [-1.3, -0.02, EARTH_YOU[2]],
        [EARTH_YOU[0], 0.004, EARTH_YOU[2]],
      ],
      talkI,
      { material: null },
    );
    retEarth.push(a, b, e);
    const end2: V3 = [POLES_TO, poleH - 0.005, POLES_Z + 0.02];
    const st2: V3 = [POLES_FROM, poleH - 0.005, POLES_Z + 0.02];
    const c = run([[frT.x, frT.y, frT.z], [frT.x + 0.03, Y, frT.z + 0.02], [FRIEND_BELL[0] - 0.1, Y, POLES_Z + 0.06], end2], talkI, { material: 'copper' });
    const d = run([st2, [YOU_BELL[0] + 0.1, Y, POLES_Z + 0.06], [W(battery.minus).x + 0.03, Y, W(battery.minus).z], [W(battery.minus).x, W(battery.minus).y, W(battery.minus).z]], talkI, { material: 'copper' });
    retWire.push(c, d);
  }
  const earthTag = stage.label(earths.children[0], 'earth plate', { offset: [0, 0.03, 0], inside: true, className: 'tel-tag' });
  labels.push(earthTag);
  const showReturn = () => {
    const earth = model.kind.earthReturn;
    earths.visible = earth;
    second.visible = !earth;
    for (const w of retEarth) w.object.visible = earth;
    for (const w of retWire) w.object.visible = !earth;
  };
  showReturn();

  // ---- labels ---------------------------------------------------------------------------------------------------------
  const tag = (at: V3, text: string, className = 'b1-place', inside = false) => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    root.add(o);
    labels.push(stage.label(o, text, { className, inside }));
  };
  tag([-0.86, 0.42, -0.08], 'You');
  tag([0.86, 0.42, -0.08], 'Your friend');
  const crankTag = stage.label(yourBell.object, 'crank · hold space', { offset: [0.12, 0.08, 0], className: 'b1-hint' });
  const hookTag = stage.label(yourPhone.object, 'click the receiver · H', { offset: [-0.11, 0.33, 0], className: 'b1-hint' });
  labels.push(crankTag, hookTag);
  tag([0, 0.3, 0.42], 'the talking circuit: one loop through both telephones', 'b1-circuit', true);

  // ---- people ---------------------------------------------------------------------------------------------------------
  const youFig = people.figure({ name: 'you', role: 'seated', position: YOU_SEAT });
  youFig.setSeated(true);
  youFig.object.rotation.y = -Math.PI / 2;
  const friendFig = people.figure({ name: 'your friend', role: 'seated', color: '#7a4f6d', position: model.friendState === 'out' ? FRIEND_DOOR : FRIEND_CHAIR });
  friendFig.setSeated(model.friendState !== 'out');
  friendFig.object.rotation.y = -Math.PI * 0.8;
  friendFig.setVisible(model.friendState !== 'out');
  let youDoing = '';
  let friendDoing = '';
  /** Start an action once (figures loop an action until another starts). */
  const act = (key: string, now: string, fn: () => void) => {
    if (key === now) return now;
    fn();
    return key;
  };
  const onFriend = (s: string) => {
    if (s === 'coming to the phone') {
      friendFig.setVisible(true);
      friendFig.setSeated(false);
      friendFig.do('walk');
      friendFig.walkTo(FRIEND_AT_PHONE[0], FRIEND_AT_PHONE[2], sec(3.2));
    } else if (s === 'on the line') {
      friendFig.setSeated(false);
      friendFig.object.position.set(FRIEND_AT_PHONE[0], 0, FRIEND_AT_PHONE[2]);
      friendFig.object.rotation.y = Math.PI / 2;
    } else if (s === 'at home') {
      friendFig.setVisible(true);
      friendFig.walkTo(FRIEND_CHAIR[0], FRIEND_CHAIR[2], sec(2.5));
    } else if (s === 'going out') {
      friendFig.setVisible(true);
      friendFig.say('I’m off out for the evening!', 2600);
      friendFig.walkTo(FRIEND_DOOR[0], FRIEND_DOOR[2], sec(4));
    } else if (s === 'out') friendFig.setVisible(false);
    friendDoing = '';
  };
  offs.push(model.friendChanged.on(onFriend));
  // speech bubbles: the words of each utterance as they are said
  const bubble = (fig: PersonFigure) => (e: { utterance: { words: { text: string }[] }; index: number }) => {
    const words = e.utterance.words.slice(0, e.index + 1).map((w) => w.text);
    fig.say(words.slice(-9).join(' '), 2200);
  };
  model.talkerYou.said.on(bubble(youFig));
  model.talkerFriend.said.on(bubble(friendFig));

  // ---- sounds ---------------------------------------------------------------------------------------------------------
  for (const set of [model.you, model.friend]) {
    set.ringer?.struck.on((g) => sounds.bell.play('bell', { volume: 0.22, pitch: g === 'left' ? 1 : 1.06 }, `bell-${set.name}`));
    set.hook.changed.on((off) => sounds.hook.play(off ? 'key-up' : 'key-down', { volume: 0.45, pitch: 0.8 }, `hook-${set.name}`));
  }
  const ear = new EarpiecePlayer(audio);
  let hearFar = true;
  let readAt = model.earpiece.written;

  // ---- the microphone (only when you ask) -------------------------------------------------------------------------------
  let mic: MicMouthpiece | null = null;
  let micBusy = false;
  const consent = hud.panel({ title: 'Speak into the mouthpiece', corner: 'tr', className: 'b1-consent' });
  consent.append(
    h('p', null, 'The Bench will ask your browser for the microphone. Your voice goes only into this pretend telephone, to move its diaphragm: nothing is recorded or sent anywhere.'),
    h('p', { class: 'dim' }, 'Headphones are best: with speakers, the far earpiece can reach the microphone again.'),
  );
  const consentRow = h('div', { class: 'b1-row' });
  consent.append(consentRow);
  consent.style.display = 'none';
  const closeMic = () => {
    mic?.close();
    mic = null;
  };
  const openMic = async () => {
    consent.style.display = 'none';
    if (micBusy) return;
    micBusy = true;
    try {
      mic = await MicMouthpiece.open(audio, (s) => model.pushMic(s));
      if (!model.you.offHook) model.lift();
      hud.toast('Speak into your microphone: watch the Wire lens, and listen at the far earpiece.', 4200);
    } catch (err) {
      const text = err instanceof MicError ? err.message : micProblemText('error');
      hud.toast(`${text} The test voice will speak instead.`, 5200);
      model.testVoice();
    } finally {
      micBusy = false;
    }
  };
  hud.button(consentRow, 'Use my microphone', () => void openMic(), { primary: true });
  hud.button(consentRow, 'Use the test voice', () => {
    consent.style.display = 'none';
    model.testVoice();
  });
  hud.button(consentRow, 'Not now', () => (consent.style.display = 'none'));

  // ---- HUD -------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Your telephone', corner: 'br', className: 'b1-hud' });
  const promptBox = h('div', { class: 'b1-prompt' });
  panel.append(promptBox);
  const setLine = hud.readout(panel, 'Line', '');
  const setFriend = hud.readout(panel, 'Your friend', '');
  const setHeard = hud.readout(panel, 'Heard', '');
  const row1 = h('div', { class: 'b1-row' });
  const row2 = h('div', { class: 'b1-row' });
  panel.append(row1, row2);
  const liftBtn = hud.button(row1, 'Lift the receiver', () => model.toggleHook(), { title: 'Lift your receiver off the hook, or hang it up (H)' });
  const ringBtn = hud.button(row1, 'Ring (hold)', () => undefined, { title: 'Turn the crank while you hold it (space bar)' });
  ringBtn.addEventListener('pointerdown', () => model.crank(true));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) ringBtn.addEventListener(ev, () => model.you.generator?.turning && model.crank(false));
  const sayBtn = hud.button(row1, 'Say your news', () => model.sayMessage(), { title: 'You read the message aloud into the mouthpiece' });
  const micBtn = hud.button(row2, 'Speak (microphone)', () => {
    if (mic) {
      closeMic();
      hud.toast('Microphone off.', 1600);
    } else consent.style.display = '';
  });
  hud.button(row2, 'Test voice', () => model.testVoice(), { title: '“Mister Watson, come here, I want to see you.”' });
  const autoBtn = hud.button(row2, 'Make the whole call', () => (model.autoRunning ? model.stopAuto() : model.callAndTell()), {
    primary: true,
    title: 'You lift, ring, wait for an answer, tell your news, say goodbye and hang up',
  });
  const earRow = h('label', { class: 'b1-ear' });
  const earBox = h('input', { type: 'checkbox' }) as HTMLInputElement;
  earBox.checked = true;
  earBox.addEventListener('change', () => (hearFar = earBox.checked));
  const meter = h('span', { class: 'b1-meter' }, h('span', { class: 'b1-meter-bar' }));
  earRow.append(earBox, ' hear the far earpiece', meter);
  panel.append(earRow);
  const speedNote = h('div', { class: 'b1-note' });
  panel.append(speedNote);

  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="b1-legend">
    <div><span class="dot" style="background:#ffb347"></span>the talking current: one loop through both telephones</div>
    <div><span class="dot" style="background:#6fd3ff"></span>the ringing current (and your friend’s bell)</div>
    <div><span class="dot" style="background:#9d7bff"></span>the magnetic field of a coil</div>
    <div class="dim">Click any part for its rule. Slow the clock to watch a diaphragm move.</div></div>`;

  // keys: space turns the crank, H lifts or hangs up
  stage.keys.on(' ', { down: (e) => !e.repeat && model.crank(true), up: () => model.crank(false) });
  for (const k of ['h', 'H']) stage.keys.on(k, { down: (e) => !e.repeat && model.toggleHook() });

  const onMode = (m: string) => {
    const inside = m === 'inside';
    for (const p of parts) p.setInside(inside);
    poles.setInside(inside);
    wire2.setInside(inside);
    for (const w of wires) w.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);
  offs.push(model.changed.on(() => {
    poles.setLabel(lineLabel());
    showReturn();
  }));

  // ---- cameras -------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.86, 1.28], target: [0, 0.04, -0.04] });
  stage.addView('Your telephone', { position: [-0.55, 0.34, 0.66], target: [-0.86, 0.12, -0.02] });
  stage.addView('The transmitter, opened', { position: [-0.24, 0.3, 0.66], target: [-0.24, 0.1, 0.28] });
  stage.addView('The receiver, opened', { position: [0.26, 0.3, 0.66], target: [0.26, 0.09, 0.28] });
  stage.addView('The line', { position: [0.0, 0.45, 0.5], target: [0, 0.16, -0.42] });
  stage.addView('Your friend’s telephone', { position: [0.55, 0.34, 0.66], target: [0.86, 0.12, -0.02] });
  stage.setView('Overview', false);

  // ---- every frame -----------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let crankTurns = 0;
  const describeFriend: Record<string, string> = {
    out: 'out for the evening',
    'at home': 'at home',
    'coming to the phone': 'coming to the telephone',
    'on the line': 'on the line',
    'going out': 'going out',
  };
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      const rate = dt > 0 ? simDt / dt : 0;
      for (const s of Object.values(sounds)) s.setRate(rate);
      const step = Math.min(simDt, dt * 3);
      for (const p of parts) {
        p.update();
        p.step(step);
      }
      poles.step(step);
      wire2.update(step);
      for (const w of wires) w.update(step);
      // the opened instruments name their parts only when you are close enough to read them
      for (const c of [txOpen, rxOpen]) c.setDetail(stage.camera.position.distanceTo(c.object.getWorldPosition(tmp)) < 0.8);

      // the earpiece: real speed only (a voice can't be heard slowed down or sped up)
      const real = dt > 0 && Math.abs(rate - 1) < 0.12;
      const { samples, next } = model.earpiece.read(readAt);
      readAt = next;
      if (real && hearFar) ear.push(samples, EAR_SCALE);
      else ear.reset();

      // the crank's whirr
      const gen = model.you.generator!;
      if (gen.turning) {
        const turns = Math.floor(gen.crankAngle() / (Math.PI * 2));
        if (turns !== crankTurns) sounds.crank.play('ratchet', { volume: 0.12, pitch: 0.7 });
        crankTurns = turns;
      }

      // you: crank, listen, or sit. On the line you both listen with a hand to the ear, not 'phone': the
      // full-size desk sets stand beside the figurines, and a figurine-sized telephone in hand would be a second one
      if (gen.turning) youDoing = act('crank', youDoing, () => youFig.do('crank', { drive: () => gen.crankAngle() }));
      else if (model.you.offHook) youDoing = act('listen', youDoing, () => youFig.do('listen'));
      else youDoing = act('idle', youDoing, () => youFig.do('idle'));
      // your friend
      const fs = model.friendState;
      if (fs === 'on the line') friendDoing = act('listen', friendDoing, () => friendFig.do('listen'));
      else if (fs === 'at home' && !friendFig.walking) {
        friendDoing = act('read', friendDoing, () => {
          friendFig.setSeated(true);
          friendFig.object.rotation.y = -Math.PI * 0.8;
          friendFig.do('read');
        });
      }

      const now = performance.now();
      if (now - hudAt > 90) {
        hudAt = now;
        const m = courier.message;
        const cs = m ? Array.from(m.text) : [];
        const sent = m?.sent ?? 0;
        promptBox.replaceChildren(
          h('span', { class: 'b1-prompt-label' }, cs.length && sent >= cs.length ? 'All said.' : 'Your news:'),
          h('span', { class: 'sent' }, cs.slice(Math.max(0, sent - 24), sent).join('')),
          h('span', { class: 'next' }, cs.slice(sent, sent + 48).join('')),
        );
        setLine(model.loopClosed ? `${(model.lineCurrent.value * 1000).toFixed(1)} mA · circuit closed` : gen.turning ? 'ringing' : model.you.offHook ? 'no current: circuit open' : 'receiver on the hook');
        setFriend(describeFriend[fs] ?? fs);
        const heard = m?.received ?? '';
        setHeard(heard ? '…' + heard.slice(-26) : '—');
        liftBtn.textContent = model.you.offHook ? 'Hang up' : 'Lift the receiver';
        ringBtn.classList.toggle('on', gen.turning);
        micBtn.textContent = mic ? 'Microphone off' : 'Speak (microphone)';
        micBtn.classList.toggle('on', !!mic);
        autoBtn.textContent = model.autoRunning ? 'Stop' : 'Make the whole call';
        sayBtn.disabled = !m || sent >= cs.length;
        const bar = meter.firstElementChild as HTMLElement;
        meter.style.display = mic ? '' : 'none';
        bar.style.width = `${Math.min(100, Math.round((mic?.level ?? 0) * 400))}%`;
        speedNote.textContent = real || simDt === 0 ? '' : 'The earpiece plays at real speed only.';
        crankTag.el.style.display = stage.mode === 'use' ? '' : 'none';
        hookTag.el.style.display = stage.mode === 'use' && !model.you.offHook ? '' : 'none';
      }
    },
    dispose() {
      closeMic();
      ear.dispose();
      for (const off of offs) off();
      for (const p of parts) p.dispose();
      poles.dispose();
      wire2.dispose();
      for (const w of wires) w.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

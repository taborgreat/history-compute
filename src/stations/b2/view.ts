/**
 * B2's bench: the exchange in one room, a little town around it.
 *
 *          grocer (13)            the switchboard (back)              the mill (14)
 *   the common battery                  operator                          ringing machine
 *          you (12)                                                    your friend (15)
 *
 * Everything moves from the model: lamps from the solver, plugs gliding on the
 * sim clock as the operator's hand moves them, the keys, the relays behind
 * the panel (Inside), the bells. You hear your own earpiece (or, in the
 * operator's seat, her headset) at real speed.
 */
import * as THREE from 'three';
import { Sounds } from '../../bench/sound-throttle';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonFigure } from '../../contracts/view';
import { FLOW, mat } from '../../parts/materials';
import { buildSwitchboardView } from '../../parts/switchboard/view';
import { EarpiecePlayer, MicError, MicMouthpiece, micProblemText } from '../../parts/telephone/audio-io';
import { buildBellBoxView, buildCandlestickView, type BellBoxView, type CandlestickView } from '../../parts/telephone/view';
import { block, WireRun, type V3 } from '../../parts/wire/view';
import { h } from '../../ui/dom';
import { FRIEND, SUBSCRIBERS, YOU } from './common';
import type { ExchangeModel } from './model';
import './b2.css';

const BOARD_AT: V3 = [0, 0, -0.3];
const OPERATOR_AT: V3 = [-0.12, 0, 0.0];
const EAR_SCALE = 0.11;
/** Telephones on the bench: line index → where the desk set, the bell box and the person are. */
const PLACES: { k: number; phone: V3; bell: V3; seat: V3; bellRot: number; faceRot: number; color: string }[] = [
  { k: YOU, phone: [-0.86, 0, 0.26], bell: [-1.04, 0, 0.04], seat: [-0.68, 0, 0.44], bellRot: 0.4, faceRot: -Math.PI / 2, color: '#6b4f3a' },
  { k: FRIEND, phone: [0.9, 0, -0.06], bell: [1.08, 0, -0.24], seat: [0.72, 0, 0.1], bellRot: -0.4, faceRot: Math.PI / 2, color: '#7a4f6d' },
  { k: 2, phone: [-0.84, 0, -0.5], bell: [-1.04, 0, -0.58], seat: [-0.66, 0, -0.38], bellRot: 0.4, faceRot: -Math.PI / 2, color: '#4f6a3a' },
  { k: 3, phone: [0.84, 0, -0.5], bell: [1.04, 0, -0.58], seat: [0.66, 0, -0.38], bellRot: -0.4, faceRot: Math.PI / 2, color: '#3a4f6a' },
];

export function buildExchangeView(ctx: ViewContext, model: ExchangeModel): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const root = new THREE.Group();
  root.name = 'exchange-bench';
  stage.root.add(root);
  // the shared throttle, one for each shortest gap between two sounds of a kind (wall ms); none sound while the clock runs fast
  const sounds = { bell: new Sounds(audio, 85), click: new Sounds(audio, 30) };
  const offs: (() => void)[] = [];
  const labels: { dispose(): void; el?: HTMLElement }[] = [];
  const board = model.board;

  // ---- the switchboard ---------------------------------------------------------------------------------
  const sb = buildSwitchboardView(stage, board, sim, {
    name: 'switchboard',
    onPlug: (pair, end, jack) => {
      if (model.config.operator !== 'you') {
        hud.toast('Take the operator’s seat first (in the Code lens, or the button below) to work the board.', 3600);
        return false;
      }
      const ok = model.plug(pair, end, jack);
      if (!ok) hud.toast('That jack already has a plug in it.', 2200);
      return ok;
    },
    onListen: (pair, on) => {
      if (model.config.operator !== 'you') return void hud.toast('Take the operator’s seat to throw her keys.', 2600);
      model.setListening(pair, on);
    },
    onRing: (pair, on) => {
      if (model.config.operator !== 'you') return;
      model.setRinging(pair, on);
    },
  });
  sb.object.position.set(...BOARD_AT);
  root.add(sb.object);

  // ---- the telephones -----------------------------------------------------------------------------------
  const phones: { k: number; stand: CandlestickView; bell: BellBoxView }[] = [];
  for (const pl of PLACES) {
    const set = model.phones[pl.k];
    const stand = buildCandlestickView(stage, set, {
      name: pl.k === YOU ? 'your-telephone' : pl.k === FRIEND ? 'friend-telephone' : `telephone-${SUBSCRIBERS[pl.k].number}`,
      scale: 0.8,
      onReceiver: pl.k === YOU ? () => model.toggleHook() : undefined,
      liftedAt: pl.faceRot < 0 ? [0.1, 0.27, 0.08] : [-0.1, 0.27, 0.08],
      liftedTilt: pl.faceRot < 0 ? -0.7 : 0.7,
      iRef: 0.06,
    });
    stand.object.position.set(...pl.phone);
    root.add(stand.object);
    const bell = buildBellBoxView(stage, set, { name: `bell-${SUBSCRIBERS[pl.k].number}`, scale: 0.85, iRef: 0.04 });
    bell.object.position.set(...pl.bell);
    bell.object.rotation.y = pl.bellRot;
    root.add(bell.object);
    phones.push({ k: pl.k, stand, bell });
    const o = new THREE.Object3D();
    o.position.set(pl.phone[0], 0.36, pl.phone[2] - 0.08);
    root.add(o);
    labels.push(stage.label(o, `${SUBSCRIBERS[pl.k].number} · ${SUBSCRIBERS[pl.k].label}`, { className: pl.k === YOU || pl.k === FRIEND ? 'b2-place' : 'b2-place minor' }));
  }

  // ---- the common battery and the ringing machine (one each, for the whole exchange) ----------------------
  const battery = new THREE.Group();
  battery.name = 'common-battery';
  battery.position.set(-0.6, 0, -0.18);
  battery.add(block(0.26, 0.01, 0.1, 'wood'));
  for (let i = 0; i < 11; i++) {
    const jar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.05), mat('glass'));
    jar.position.set(-0.11 + i * 0.022, 0.04, 0);
    const plates = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.04), mat('iron-dark'));
    plates.position.copy(jar.position);
    battery.add(jar, plates);
  }
  root.add(battery);
  stage.tagPart(battery, 'common-battery', () => ({ volts: `${board.volts} V`, feeds: 'every line on the board, the lamps and the operator’s set' }), {
    name: 'The common battery',
    rule: 'One battery at the exchange (storage cells, kept at 24 volts) feeds every subscriber’s telephone through the line relays and the cords, and lights the lamps. Before it, every telephone had its own cells and a crank.',
  });
  labels.push(stage.label(battery, 'common battery · 24 V', { offset: [0, 0.1, 0], className: 'b2-tag' }));
  const machine = new THREE.Group();
  machine.name = 'ringing-machine';
  machine.position.set(0.56, 0, -0.2);
  machine.add(block(0.18, 0.012, 0.1, 'iron-dark'));
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 20), mat('enamel-green'));
  body.rotation.z = Math.PI / 2;
  body.position.set(-0.02, 0.05, 0);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 6), mat('iron'));
  wheel.rotation.z = Math.PI / 2;
  wheel.position.set(0.05, 0.05, 0);
  machine.add(body, wheel);
  root.add(machine);
  stage.tagPart(machine, 'ringing-machine', () => ({ running: board.machineRunning, makes: `${board.ringingVolts} V at ${board.ringingHz.toFixed(1)} Hz` }), {
    name: 'The ringing machine',
    rule: 'A motor turns a generator that makes the alternating ringing current, about 80 volts at 16⅔ cycles a second. The operator\'s ringing key puts it on the called line, and that subscriber\'s bell rings while she holds the key.',
  });
  labels.push(stage.label(machine, 'ringing machine', { offset: [0, 0.11, 0], className: 'b2-tag' }));

  // ---- the lines: from each telephone to its jack, the loop current in Inside ---------------------------------
  root.updateMatrixWorld(true);
  const wires: WireRun[] = [];
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  for (const ph of phones) {
    const a = W(ph.stand.terminal);
    const b = W(ph.bell.terminal);
    const e = sb.lineEntry(ph.k);
    const k = ph.k;
    const cur = () => (model.phones[k].offHook ? board.loopCurrent(k) : 0);
    const y = 0.003;
    const run = (pts: V3[]) => {
      const w = new WireRun({ points: pts, current: cur, iRef: 0.06, radius: 0.0016, material: 'wire-insulated', color: FLOW.current });
      root.add(w.object);
      wires.push(w);
    };
    run([[a.x, a.y, a.z], [a.x, y, a.z], [b.x, y, a.z], [b.x, y, b.z], [b.x, b.y, b.z]]);
    const midZ = BOARD_AT[2] - 0.12;
    run([[b.x, b.y, b.z], [b.x, y, b.z - 0.04], [b.x * 0.75, y, midZ], [e.x, y, midZ], [e.x, e.y, e.z]]);
  }
  // the two lines with no telephone on the bench run off the table
  for (const k of [0, 5]) {
    const e = sb.lineEntry(k);
    const x = k === 0 ? -0.36 : 0.36;
    const w = new WireRun({ points: [[e.x, e.y, e.z], [e.x, 0.003, -0.6], [x, 0.003, -0.64], [x, 0.003, -0.7]], current: () => (model.phones[k].offHook ? board.loopCurrent(k) : 0), iRef: 0.06, radius: 0.0016, material: 'wire-insulated' });
    root.add(w.object);
    wires.push(w);
    const o = new THREE.Object3D();
    o.position.set(x, 0.02, -0.69);
    root.add(o);
    labels.push(stage.label(o, `to ${SUBSCRIBERS[k].number} · ${SUBSCRIBERS[k].label}`, { className: 'b2-tag' }));
  }

  // ---- people ---------------------------------------------------------------------------------------------------
  // her role gives her the operator's set (the head receiver and the breastplate transmitter); clicking her in
  // Inside shows its card
  const opFig = people.figure({ name: 'the operator', role: 'seated telephone-operator', color: '#2f3a52', position: OPERATOR_AT });
  opFig.setSeated(true);
  opFig.object.rotation.y = Math.PI;
  stage.tagPart(opFig.object, 'operator-set', () => ({ 'on the line': model.operator.on !== null ? `cord ${model.operator.on + 1}` : 'no' }));
  const figs = new Map<number, PersonFigure>();
  for (const pl of PLACES) {
    const f = people.figure({ name: SUBSCRIBERS[pl.k].label, role: 'seated', color: pl.color, position: pl.seat });
    f.setSeated(true);
    f.object.rotation.y = pl.faceRot;
    figs.set(pl.k, f);
  }
  const bubble = (fig: PersonFigure) => (e: { utterance: { words: { text: string }[] }; index: number }) => {
    fig.say(e.utterance.words.slice(0, e.index + 1).map((w) => w.text).slice(-9).join(' '), 2200);
  };
  for (const [k, f] of figs) model.talkers[k].said.on(bubble(f));
  model.opTalker.said.on(bubble(opFig));
  const doing = new Map<object, string>();
  const act = (fig: PersonFigure, key: string, fn: () => void) => {
    if (doing.get(fig) === key) return;
    doing.set(fig, key);
    fn();
  };

  // ---- sounds ----------------------------------------------------------------------------------------------------
  model.phones.forEach((set, k) => {
    set.ringer?.struck.on((g) => sounds.bell.play('bell', { volume: k === YOU || k === FRIEND ? 0.22 : 0.12, pitch: g === 'left' ? 1 : 1.06 }, `bell-${k}`));
    set.hook.changed.on((off) => sounds.click.play(off ? 'key-up' : 'key-down', { volume: 0.4, pitch: 0.8 }, `hook-${k}`));
  });
  offs.push(
    board.changed.on((e) => {
      if (e.kind === 'plug') sounds.click.play(e.jack === null ? 'key-up' : 'relay', { volume: 0.5, pitch: 0.7 }, 'plug');
      else if (e.kind === 'listen' || e.kind === 'ring') sounds.click.play('key-down', { volume: 0.35, pitch: 1.2 }, 'key');
    }),
  );
  const ear = new EarpiecePlayer(audio);
  let readYou = model.earpiece.written;
  let readOp = model.opEarpiece.written;

  // ---- the microphone (only when you ask) -------------------------------------------------------------------------
  let mic: MicMouthpiece | null = null;
  const consent = hud.panel({ title: 'Speak into your mouthpiece', corner: 'tr', className: 'b2-consent' });
  consent.append(
    h('p', null, 'The Bench will ask your browser for the microphone. Your voice goes only into this pretend telephone (number 12): nothing is recorded or sent anywhere. The operator hears it whenever she is on your line.'),
    h('p', { class: 'dim' }, 'Headphones are best.'),
  );
  const consentRow = h('div', { class: 'b2-row' });
  consent.append(consentRow);
  consent.style.display = 'none';
  const openMic = async () => {
    consent.style.display = 'none';
    try {
      mic = await MicMouthpiece.open(audio, (s) => model.pushMic(s));
      if (!model.phones[YOU].offHook) model.lift();
      hud.toast('Speak into your microphone.', 3000);
    } catch (err) {
      hud.toast(`${err instanceof MicError ? err.message : micProblemText('error')} Use “Say your news” instead.`, 5200);
    }
  };
  hud.button(consentRow, 'Use my microphone', () => void openMic(), { primary: true });
  hud.button(consentRow, 'Not now', () => (consent.style.display = 'none'));

  // ---- HUD ---------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Your telephone · 12', corner: 'br', className: 'b2-hud' });
  const setEx = hud.readout(panel, 'At the exchange', '');
  const setOp = hud.readout(panel, 'The operator', '');
  const setFriend = hud.readout(panel, 'Your friend · 15', '');
  const setHeard = hud.readout(panel, 'Heard', '');
  const row1 = h('div', { class: 'b2-row' });
  const row2 = h('div', { class: 'b2-row' });
  panel.append(row1, row2);
  const liftBtn = hud.button(row1, 'Lift the receiver', () => model.toggleHook(), { title: 'Lift your receiver, or hang up (H)' });
  const askBtn = hud.button(row1, 'Ask for 15', () => model.askFor(FRIEND), { title: '“Fifteen, please.”' });
  const sayBtn = hud.button(row1, 'Say your news', () => model.sayMessage());
  const micBtn = hud.button(row2, 'Speak (microphone)', () => {
    if (mic) {
      mic.close();
      mic = null;
    } else consent.style.display = '';
  });
  const autoBtn = hud.button(row2, 'Make the whole call', () => (model.autoRunning ? model.stopAuto() : model.callAndTell()), { primary: true });
  const seatBtn = hud.button(row2, 'Take her seat', () => model.configure({ operator: model.config.operator === 'auto' ? 'you' : 'auto' }), {
    title: 'Work the board yourself: drag plugs into jacks, throw the listening key, hold the ringing key',
  });
  const note = h('div', { class: 'b2-note' });
  panel.append(note);
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="b2-legend">
    <div><span class="dot" style="background:#ffb347"></span>each subscriber’s loop current, from the common battery</div>
    <div><span class="dot" style="background:#6fd3ff"></span>the ringing current</div>
    <div>Behind the panel: each line’s line relay and cut-off relay; under the shelf: the cords’ supervisory relays.</div>
    <div class="dim">Click any part for its rule.</div></div>`;
  for (const k of ['h', 'H']) stage.keys.on(k, { down: (e) => !e.repeat && model.toggleHook() });

  const onMode = (m: string) => {
    const inside = m === 'inside';
    sb.setInside(inside);
    for (const p of phones) {
      p.stand.setInside(inside);
      p.bell.setInside(inside);
    }
    for (const w of wires) w.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- cameras --------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.0, 0.92, 1.3], target: [0, 0.1, -0.12] });
  stage.addView('The switchboard', { position: [0.18, 0.42, 0.52], target: [0, 0.24, -0.32] });
  stage.addView('The keyshelf', { position: [0.05, 0.42, 0.22], target: [0, 0.1, -0.24] });
  stage.addView('Your telephone', { position: [-0.62, 0.36, 0.86], target: [-0.9, 0.12, 0.18] });
  stage.addView('Your friend’s telephone', { position: [0.6, 0.36, 0.56], target: [0.94, 0.12, -0.1] });
  stage.setView('Overview', false);

  // ---- every frame -------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      const rate = dt > 0 ? simDt / dt : 0;
      for (const s of Object.values(sounds)) s.setRate(rate);
      const step = Math.min(simDt, dt * 3);
      sb.update();
      sb.step(step);
      for (const p of phones) {
        p.stand.update();
        p.stand.step(step);
        p.bell.update();
        p.bell.step(step);
      }
      for (const w of wires) w.update(step);
      wheelSpin(step);

      // what you hear: your own earpiece, or the operator's headset when you sit in her seat
      const real = dt > 0 && Math.abs(rate - 1) < 0.12;
      const you = model.earpiece.read(readYou);
      readYou = you.next;
      const op = model.opEarpiece.read(readOp);
      readOp = op.next;
      const src = model.config.operator === 'you' ? op.samples : you.samples;
      if (real) ear.push(src, EAR_SCALE);
      else ear.reset();

      // the operator: reaching for a plug, on a cord through her set (speaking or listening, both hands
      // left free at the board), or waiting
      const reachNow = model.operator.reach && sim.now < model.operator.reach.until;
      if (reachNow) act(opFig, 'hand-over', () => opFig.do('hand-over'));
      else if (model.operator.on !== null) act(opFig, 'phone', () => opFig.do('phone', { drive: () => (model.opTalker.busy ? 1 : 0) }));
      else act(opFig, 'idle', () => opFig.do('idle'));
      // the subscribers: on the line, or not. Each has a full-size desk set beside them already, so they
      // listen with a hand to the ear rather than lift a second, figurine-sized telephone
      for (const [k, f] of figs) {
        if (model.phones[k].offHook) act(f, 'listen', () => f.do('listen'));
        else act(f, 'idle', () => f.do('idle'));
      }

      const now = performance.now();
      if (now - hudAt > 90) {
        hudAt = now;
        const yourOff = model.phones[YOU].offHook;
        const lit = board.lineLampLit(YOU);
        const conn = board.connected(YOU, FRIEND);
        setEx(!yourOff ? 'your receiver is on the hook' : lit ? 'your lamp is lit: waiting for the operator' : conn ? 'connected to 15' : board.lines[YOU].plugged ? 'the operator’s cord is in your jack' : '—');
        setOp(model.config.operator === 'you' ? 'you are in her seat' : `${model.operator.doing}${model.operator.on !== null ? ` · on cord ${model.operator.on + 1}` : ''}`);
        setFriend(model.subs[FRIEND].state);
        const heard = courier.message?.received ?? '';
        setHeard(heard ? '…' + heard.slice(-26) : '—');
        liftBtn.textContent = yourOff ? 'Hang up' : 'Lift the receiver';
        autoBtn.textContent = model.autoRunning ? 'Stop' : 'Make the whole call';
        seatBtn.textContent = model.config.operator === 'you' ? 'Give her back her seat' : 'Take her seat';
        micBtn.textContent = mic ? 'Microphone off' : 'Speak (microphone)';
        askBtn.disabled = conn;
        sayBtn.disabled = !courier.message || courier.allSent;
        const opOnYou = model.groupOf(YOU).includes('op') && yourOff;
        note.textContent = opOnYou ? 'The operator is on your line: she hears every word.' : real || simDt === 0 ? '' : 'Earpieces play at real speed only.';
        note.classList.toggle('warn', opOnYou);
      }
    },
    dispose() {
      mic?.close();
      ear.dispose();
      for (const off of offs) off();
      sb.dispose();
      for (const p of phones) {
        p.stand.dispose();
        p.bell.dispose();
      }
      for (const w of wires) w.dispose();
      for (const l of labels) l.dispose();
    },
  };

  function wheelSpin(step: number): void {
    if (board.machineRunning) wheel.rotation.x += step * 40;
  }
}

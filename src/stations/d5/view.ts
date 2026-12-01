/**
 * D5's bench. Front, left to right: the opened tube on its stand (knob and
 * meter); the flag, Eccles and Jordan's pair of triodes with its SET, TRIGGER
 * and RESET buttons; the counter of four flip-flops; the gate stand, showing
 * one gate as relays, tubes or the symbol. Back: the far office's teleprinter,
 * the line on its poles, and your friend's desk with the printing teleprinter,
 * the READ button and the message-waiting lamp. Inside: the electrons in every
 * tube, the currents, the carries.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { AudioEngine, SoundName } from '../../contracts/view';
import { formatTimeOfDay } from '../../core/time';
import { buildCounterView } from '../../parts/flip-flop/view';
import { buildFlipFlopView } from '../../parts/flip-flop/view';
import { drawGate } from '../../parts/logic/symbol';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import { buildRelayView, contactSetsOf, type RelayView } from '../../parts/relay/view';
import { buildTubeView, type TubeView } from '../../parts/tube/view';
import { block, buildPoleLine, WireRun, type V3 } from '../../parts/wire/view';
import type { FaceName } from './faces';
import type { D5Model, FlagSource } from './model';
import './d5.css';

defineMaterial('d5-board', { color: 0x6e4b2e, metalness: 0, roughness: 0.7 });
defineMaterial('d5-red', { color: 0xa8261f, metalness: 0.1, roughness: 0.45 });
defineMaterial('d5-black', { color: 0x1a1a1c, metalness: 0.2, roughness: 0.4 });

const TUBE_AT: V3 = [-0.9, 0, 0.14];
const FLAG_AT: V3 = [-0.36, 0, 0.16];
const COUNTER_AT: V3 = [0.33, 0, 0.18];
const GATES_AT: V3 = [0.58, 0, -0.33];
const DESK_AT: V3 = [-0.12, 0, -0.38];
const FAR_AT: V3 = [-0.95, 0, -0.44];

class Sounds {
  private last = new Map<string, number>();
  quiet = false;
  constructor(private readonly audio: AudioEngine) {}
  play(name: SoundName, opts?: { volume?: number; pitch?: number }, key: string = name): void {
    if (this.quiet) return;
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < 12) return;
    this.last.set(key, now);
    this.audio.play(name, opts);
  }
}

/** A round push button on a small block; returns the cap (pressed down by the view). */
function pushButton(color: string): { group: THREE.Group; cap: THREE.Mesh } {
  const g = new THREE.Group();
  g.add(block(0.03, 0.01, 0.03, 'bakelite'));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.007, 16), mat(color));
  cap.position.y = 0.0135;
  cap.castShadow = true;
  g.add(cap);
  return { group: g, cap };
}

/** A toggle switch: lever forward (on) or back (off). */
function toggleSwitch(): { group: THREE.Group; pivot: THREE.Group } {
  const g = new THREE.Group();
  g.add(block(0.032, 0.008, 0.03, 'bakelite'));
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.012, 0);
  const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.026, 8), mat('nickel'));
  lever.position.y = 0.013;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), mat('bakelite'));
  knob.position.y = 0.026;
  pivot.add(lever, knob);
  g.add(pivot);
  return { group: g, pivot };
}

export function buildD5View(ctx: ViewContext, model: D5Model): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const m = model;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];
  const runs: WireRun[] = [];
  const labels: ReturnType<typeof stage.label>[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'd5-tag', inside = false) => {
    const l = stage.label(obj, text, { offset, className, inside });
    labels.push(l);
    return l;
  };
  const press = (cap: THREE.Mesh) => {
    cap.position.y = 0.011;
    setTimeout(() => (cap.position.y = 0.0135), 160);
  };

  // ---- the opened tube on its stand -----------------------------------------------------------------------
  const tubeG = new THREE.Group();
  tubeG.name = 'opened-tube';
  tubeG.position.set(...TUBE_AT);
  stage.root.add(tubeG);
  tubeG.add(block(0.3, 0.02, 0.2, 'walnut'));
  const bigTube = buildTubeView(stage, m.demo.tube, { name: 'opened tube', scale: 3.2, cutaway: true, labels: true, electrons: 140, iRef: 0.012 });
  bigTube.object.position.set(-0.04, 0.02, -0.02);
  tubeG.add(bigTube.object);
  // the knob (grid bias) and the heater switch on the front of the stand
  const knob = new THREE.Group();
  knob.position.set(0.075, 0.02, 0.055);
  const knobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.014, 24), mat('bakelite'));
  knobBody.position.y = 0.007;
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.014), mat('brass'));
  pointer.position.set(0, 0.0145, -0.007);
  knob.add(knobBody, pointer);
  tubeG.add(knob);
  label(knob, 'grid ↑ ↓', [0, 0.04, 0.012]);
  stage.interact(knob, {
    cursor: 'ew-resize',
    onDrag: (e) => m.demo.setGrid(m.demo.gridVolts + e.dx * 0.05),
    onClick: (e) => m.demo.setGrid(m.demo.gridVolts + (e.point.x > knob.getWorldPosition(new THREE.Vector3()).x ? 0.5 : -0.5)),
  });
  stage.tagPart(knob, 'tube', () => m.demo.state(), { name: 'The grid knob', rule: 'A battery whose voltage you set, from 0 to −20 volts, between the grid and the cathode. The more negative the grid, the more electrons it turns back; past cut-off it turns them all back.' });
  const heatSw = toggleSwitch();
  heatSw.group.position.set(0.075, 0.02, -0.03);
  tubeG.add(heatSw.group);
  label(heatSw.group, 'heater · H', [0, 0.045, 0]);
  stage.interact(heatSw.group, { cursor: 'pointer', onClick: () => m.demo.setHeater(!m.demo.tube.heater) });
  // the meter: a dial drawn on a surface standing up
  const meter = stage.surface({ width: 0.11, height: 0.075, pxPerMetre: 3000, name: 'plate meter' });
  meter.mesh.position.set(0.08, 0.075, -0.07);
  meter.mesh.rotation.x = -0.25;
  tubeG.add(meter.mesh);
  const meterBack = block(0.116, 0.081, 0.008, 'd5-black');
  meterBack.position.set(0.08, 0.035, -0.075);
  meterBack.rotation.x = -0.25;
  tubeG.add(meterBack);
  label(tubeG, 'a triode, opened', [-0.04, 0.32, 0], 'd5-title');

  // ---- the flag -------------------------------------------------------------------------------------------------------
  const flagG = new THREE.Group();
  flagG.name = 'flag';
  flagG.position.set(...FLAG_AT);
  stage.root.add(flagG);
  const flagView = buildFlipFlopView(stage, m.flag, { name: 'flag-pair', twin: false, scale: 1.9, neonLabels: ['A', 'B'], labels: false });
  flagG.add(flagView.object);
  label(flagG, 'Eccles and Jordan’s pair: one bit', [0, 0.24, -0.06], 'd5-title');
  const flagButtons = (['set', 'trigger', 'reset'] as const).map((input, i) => {
    const b = pushButton(input === 'trigger' ? 'brass' : 'd5-black');
    b.group.position.set((i - 1) * 0.09, 0, 0.13);
    flagG.add(b.group);
    label(b.group, `${input.toUpperCase()} · ${input === 'set' ? 'S' : input === 'reset' ? 'R' : 'T'}`, [0, 0.03, 0.01]);
    stage.interact(b.group, {
      cursor: 'pointer',
      onClick: () => {
        m.pulse(input);
        press(b.cap);
        sounds.play('key-down', { volume: 0.4 });
      },
    });
    return b;
  });
  for (const [k, input] of [
    ['s', 'set'],
    ['r', 'reset'],
    ['t', 'trigger'],
  ] as const)
    stage.keys.on(k, {
      down: (e) => {
        if (e.repeat) return;
        m.pulse(input);
        press(flagButtons[input === 'set' ? 0 : input === 'trigger' ? 1 : 2].cap);
      },
    });

  // ---- the counter ---------------------------------------------------------------------------------------------------
  const counterG = new THREE.Group();
  counterG.name = 'counter';
  counterG.position.set(...COUNTER_AT);
  stage.root.add(counterG);
  const counterView = buildCounterView(stage, m.counter, { name: 'counter', scale: 1.05, gap: 0.025 });
  counterG.add(counterView.object);
  label(counterG, 'a counter: four flip-flops', [0, 0.17, -0.06], 'd5-title');
  const countBtn = pushButton('brass');
  countBtn.group.position.set(0.36, 0, 0.09);
  counterG.add(countBtn.group);
  label(countBtn.group, 'COUNT · C', [0, 0.03, 0.01]);
  stage.interact(countBtn.group, { cursor: 'pointer', onClick: () => (m.count(), press(countBtn.cap)) });
  stage.keys.on('c', { down: (e) => !e.repeat && (m.count(), press(countBtn.cap)) });
  const clearBtn = pushButton('d5-black');
  clearBtn.group.position.set(0.36, 0, -0.02);
  counterG.add(clearBtn.group);
  label(clearBtn.group, 'CLEAR', [0, 0.03, 0.01]);
  stage.interact(clearBtn.group, { cursor: 'pointer', onClick: () => (m.clearCounter(), press(clearBtn.cap)) });

  // ---- the gates -----------------------------------------------------------------------------------------------------
  const gatesG = new THREE.Group();
  gatesG.name = 'gates';
  gatesG.position.set(...GATES_AT);
  stage.root.add(gatesG);
  gatesG.add(block(0.38, 0.014, 0.34, 'd5-board'));
  const gateTitle = label(gatesG, '', [0, 0.2, -0.12], 'd5-title');
  const switches = [0, 1].map((i) => {
    const t = toggleSwitch();
    t.group.position.set(-0.15, 0.014, 0.06 + i * 0.07);
    gatesG.add(t.group);
    label(t.group, `${'AB'[i]} · ${'ab'[i]}`, [0, 0.045, 0]);
    stage.interact(t.group, { cursor: 'pointer', onClick: () => (m.faces.setInput(i as 0 | 1, !m.faces.inputs[i].value), sounds.play('key-down', { volume: 0.4 })) });
    stage.keys.on('ab'[i], { down: (e) => !e.repeat && m.faces.setInput(i as 0 | 1, !m.faces.inputs[i].value) });
    return t;
  });
  stage.keys.on('f', { down: (e) => !e.repeat && m.faces.setShown(({ relay: 'tube', tube: 'symbol', symbol: 'relay' } as Record<FaceName, FaceName>)[m.faces.shown]) });
  // the output lamp (a 24 V bulb for the relays; a neon for the tubes)
  const outMat = glowMaterial(0xffc861, 0);
  outMat.color.setHex(0x8a7a5a);
  const outLamp = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), outMat);
  outLamp.position.set(0.15, 0.04, 0.1);
  gatesG.add(outLamp);
  const outSock = block(0.022, 0.026, 0.022, 'brass-dark');
  outSock.position.set(0.15, 0.027, 0.1);
  gatesG.add(outSock);
  const outLabel = label(outLamp, 'out', [0, 0.03, 0]);
  const timeLabel = label(gatesG, '', [0.05, 0.06, 0.16], 'd5-tag');
  let faceObj: THREE.Group | null = null;
  let faceRelays: RelayView[] = [];
  let faceTubes: TubeView[] = [];
  let faceSurface: CanvasSurface | null = null;
  let faceKey = '';
  let inside = stage.mode === 'inside';
  const buildFace = () => {
    const key = `${m.faces.kind}/${m.faces.shown}`;
    if (key === faceKey) return;
    faceKey = key;
    if (faceObj) {
      gatesG.remove(faceObj);
      for (const r of faceRelays) r.dispose();
      for (const t of faceTubes) t.dispose();
      faceObj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
    }
    faceRelays = [];
    faceTubes = [];
    faceSurface = null;
    const g = new THREE.Group();
    g.name = `gate-${m.faces.shown}`;
    g.position.set(0.0, 0.014, -0.04);
    const f = m.faces;
    if (f.shown === 'relay') {
      f.relay.relays.forEach((r, i) => {
        const n = Math.max(1, contactSetsOf(r).length);
        const rv = buildRelayView(stage, r, { style: 'telephone', contactSets: n, scale: 1.25, labels: false, coilRef: 0.06, contactRef: 0.12, name: `gate-relay-${i}` });
        rv.object.position.set((i - (f.relay.relays.length - 1) / 2) * 0.17, 0, 0.01);
        g.add(rv.object);
        faceRelays.push(rv);
        rv.setInside(inside);
      });
    } else if (f.shown === 'tube') {
      const ts = f.tube.tubes;
      const bottles = Math.ceil(ts.length / 2);
      for (let k = 0; k < bottles; k++) {
        const pair = ts.slice(2 * k, 2 * k + 2);
        const tv = buildTubeView(stage, pair, { scale: 1.5, name: `gate-tube-${k}`, electrons: 40 });
        const cols = Math.min(4, bottles);
        tv.object.position.set(((k % cols) - (cols - 1) / 2) * 0.07, 0, Math.floor(k / cols) * 0.07 - 0.02);
        g.add(tv.object);
        faceTubes.push(tv);
        tv.setInside(inside);
      }
    } else {
      const s = stage.surface({ width: 0.24, height: 0.13, pxPerMetre: 2400, emissive: true, name: 'gate symbol' });
      s.mesh.rotation.x = -Math.PI / 2 + 0.5;
      s.mesh.position.set(0, 0.06, 0);
      g.add(s.mesh);
      faceSurface = s;
    }
    gatesG.add(g);
    faceObj = g;
    stage.applyCasings();
  };
  let symSig = '';
  const drawSymbol = () => {
    if (!faceSurface) return;
    const f = m.faces;
    const ins = f.inputs.slice(0, f.arity).map((s) => s.value);
    const sig = `${f.kind}${ins.join()}${f.outs.symbol.value}`;
    if (sig === symSig) return;
    symSig = sig;
    const { ctx: c, canvas } = faceSurface;
    c.fillStyle = '#16140f';
    c.fillRect(0, 0, canvas.width, canvas.height);
    drawGate(c, f.kind, { x: canvas.width * 0.22, y: canvas.height * 0.2, size: canvas.height * 0.6, inputs: f.arity, lit: ins, out: f.outs.symbol.value, label: true, lineWidth: 5 });
    c.fillStyle = '#e8e2d4';
    c.font = `${Math.round(canvas.height * 0.1)}px sans-serif`;
    c.fillText(f.kind, canvas.width * 0.04, canvas.height * 0.14);
    faceSurface.update();
  };

  // ---- the far office, the line, your friend's desk ------------------------------------------------------------------
  const farG = new THREE.Group();
  farG.name = 'far-office';
  farG.position.set(...FAR_AT);
  stage.root.add(farG);
  farG.add(block(0.26, 0.05, 0.16, 'walnut'));
  const farTp = block(0.13, 0.06, 0.1, 'enamel-grey');
  farTp.position.set(0, 0.05 + 0.03, 0);
  farTp.userData.casing = true;
  farG.add(farTp);
  label(farG, 'the far office', [0, 0.16, 0], 'd5-title');
  const operator = people.figure({ name: 'the far operator', role: 'operator', position: [FAR_AT[0], 0, FAR_AT[2] + 0.16], label: false });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI;
  const poles = buildPoleLine(stage, () => null, { from: [-0.8, 0, -0.62], to: [-0.33, 0, -0.62], poles: 4, current: () => (m.line.line.value ? 0.06 : 0), iRef: 0.06, label: 'the teleprinter line' });
  stage.root.add(poles.object);
  const deskG = new THREE.Group();
  deskG.name = 'desk';
  deskG.position.set(...DESK_AT);
  stage.root.add(deskG);
  deskG.add(block(0.42, 0.05, 0.2, 'walnut'));
  const tp = new THREE.Group();
  tp.position.set(-0.07, 0.05, -0.01);
  const tpBody = block(0.15, 0.065, 0.11, 'enamel-grey');
  tpBody.userData.casing = true;
  tp.add(tpBody);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 16), mat('paper'));
  roll.rotation.z = Math.PI / 2;
  roll.position.set(0, 0.075, -0.02);
  tp.add(roll);
  deskG.add(tp);
  const paperS = stage.surface({ width: 0.15, height: 0.1, pxPerMetre: 4000, name: 'the printed telegram' });
  paperS.mesh.position.set(-0.07, 0.165, -0.03);
  paperS.mesh.rotation.x = -0.3;
  deskG.add(paperS.mesh);
  label(tp, 'teleprinter', [0, 0.13, 0.03]);
  const readBtn = pushButton('d5-red');
  readBtn.group.position.set(0.09, 0.05, 0.05);
  deskG.add(readBtn.group);
  label(readBtn.group, 'READ', [0, 0.03, 0.01]);
  stage.interact(readBtn.group, { cursor: 'pointer', onClick: () => (m.pressRead(), press(readBtn.cap), sounds.play('key-down', { volume: 0.4 })) });
  // the message-waiting lamp: a neon on a little stand
  const deskLampG = new THREE.Group();
  deskLampG.position.set(0.15, 0.05, -0.04);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.05, 10), mat('brass-dark'));
  stem.position.y = 0.025;
  const lampMat = glowMaterial(0xff5a1f, 0);
  lampMat.color.setHex(0x8a7466);
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 12), lampMat);
  lampBulb.position.y = 0.062;
  lampBulb.scale.y = 1.3;
  const lampLight = new THREE.PointLight(0xff5a1f, 0, 0.35, 2);
  lampLight.position.y = 0.062;
  deskLampG.add(stem, lampBulb, lampLight);
  deskG.add(deskLampG);
  const lampTag = label(deskLampG, 'message waiting', [0, 0.1, 0], 'd5-tag');
  stage.tagPart(deskLampG, 'flip-flop', () => ({ lamp: m.lampOn ? 'lit: a telegram is waiting' : 'dark', 'wired to': `the neon of tube ${m.wiring.lamp ? 'B' : 'A'}`, ...m.flag.state() }), { name: 'The message-waiting lamp', rule: 'A neon lamp across one tube’s plate resistor: it glows while that tube conducts. Which tube conducts is the bit the flip-flop holds.' });
  const friend = people.figure({ name: 'your friend', role: 'clerk', position: [DESK_AT[0] + 0.02, 0, DESK_AT[2] + 0.2] });
  friend.setSeated(true);
  friend.object.rotation.y = Math.PI;
  label(deskG, 'your friend’s desk', [0, 0.25, -0.05], 'd5-title');
  // a box where the line comes in, with its "a telegram is starting" pulse
  const watcher = block(0.04, 0.025, 0.03, 'd5-black');
  watcher.position.set(-0.2, 0.05 + 0.0125, -0.08);
  deskG.add(watcher);
  stage.tagPart(watcher, 'wire', () => ({ line: m.line.line.value ? 'mark (resting, current on)' : 'space', telegrams: m.line.calls }), { name: 'The line watcher', rule: 'When the line has been quiet for a second and a start unit arrives, a telegram is beginning: it sends one pulse out, to whatever it is wired to (the flag, the counter).' });

  // ---- the flag's wiring, drawn: the line watcher and READ to the flag's terminals; the neon to the lamp ---------------
  stage.root.updateMatrixWorld(true);
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  let wireRuns: WireRun[] = [];
  let wireSig = '';
  const lastPulse = { line: -1e18, read: -1e18 };
  m.line.incoming.on((t) => (lastPulse.line = t));
  const pulseFlash = (src: 'line' | 'read') => () => (sim.now - lastPulse[src] < 3 ? 1 : 0);
  const drawWiring = () => {
    const sig = `${m.wiring.set}/${m.wiring.reset}/${m.wiring.lamp}`;
    if (sig === wireSig) return;
    wireSig = sig;
    for (const r of wireRuns) {
      stage.root.remove(r.object);
      r.dispose();
    }
    wireRuns = [];
    const from: Record<Exclude<FlagSource, 'none'>, THREE.Vector3> = { line: W(watcher).add(new THREE.Vector3(0, 0.013, 0.015)), read: W(readBtn.group).add(new THREE.Vector3(0, 0.01, 0.015)) };
    const to = { set: W(flagView.inputs.set), reset: W(flagView.inputs.reset) };
    const add = (a: THREE.Vector3, b: THREE.Vector3, current: () => number, color: THREE.ColorRepresentation, lift = 0.05) => {
      const mid = a.clone().lerp(b, 0.5);
      const r = new WireRun({ points: [[a.x, a.y, a.z], [a.x, lift, a.z + 0.05], [mid.x, lift + 0.02, mid.z], [b.x, lift, b.z - 0.03], [b.x, b.y, b.z]], current, iRef: 1, material: 'wire-insulated', radius: 0.0012, color, spacing: 0.02, smooth: true });
      stage.root.add(r.object);
      r.setInside(inside);
      wireRuns.push(r);
    };
    for (const input of ['set', 'reset'] as const) {
      const src = m.wiring[input];
      if (src === 'none') continue;
      add(from[src], to[input], pulseFlash(src), FLOW.mark);
    }
    // the lamp's leads: from the wired tube's neon across to the desk
    const neon = W(flagView.neons[m.wiring.lamp]);
    add(neon, W(deskLampG).add(new THREE.Vector3(0, 0.01, 0)), () => (m.lampOn ? 0.5 : 0), FLOW.current, 0.07);
  };

  // ---- cameras ----------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.02, 1.05, 1.12], target: [0.02, 0.0, -0.1] });
  stage.addView('The tube', { position: [-0.74, 0.36, 0.62], target: [-0.92, 0.14, 0.1] });
  stage.addView('The flip-flop', { position: [-0.36, 0.34, 0.56], target: [-0.36, 0.06, 0.14] });
  stage.addView('Your friend’s desk', { position: [-0.15, 0.42, 0.18], target: [-0.12, 0.08, -0.38] });
  stage.addView('The counter', { position: [0.33, 0.4, 0.68], target: [0.33, 0.04, 0.16] });
  stage.addView('The gates', { position: [0.58, 0.3, 0.08], target: [0.58, 0.05, -0.35] });
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Message waiting', corner: 'tr' });
  panel.classList.add('d5-hud');
  const setLamp = hud.readout(panel, 'Lamp', '');
  const setFlag = hud.readout(panel, 'Flag', '');
  const setTelegram = hud.readout(panel, 'Telegram', '');
  const setFriend = hud.readout(panel, 'Your friend', '');
  const sendBtn = hud.button(panel, 'The far office sends the telegram', () => m.adapter.carry?.(), { primary: true, title: 'The far operator types it; it comes in on the teleprinter at your friend’s desk' });
  hud.button(panel, 'Your friend reads it now', () => m.readNow(), { title: 'Your friend comes back to the desk, reads what has come in and presses READ' });
  const panel2 = hud.panel({ title: 'Counter and gate', corner: 'br' });
  panel2.classList.add('d5-hud');
  const setCount = hud.readout(panel2, 'Count', '');
  const setGate = hud.readout(panel2, 'Gate', '');
  const setTimes = hud.readout(panel2, 'Followed in', '');
  const setTube = hud.readout(panel2, 'Opened tube', '');
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="d5-legend">
    <div><span class="dot" style="background:#6fd3ff"></span>electrons, cathode to plate (turned back by a negative grid)</div>
    <div><span class="dot" style="background:#ffb347"></span>current from B+ through the plate resistors</div>
    <div><span class="dot" style="background:#7ee081"></span>a pulse, a carry</div>
    <div class="dim">Watch a flip-flop change over at 1/1000000×.</div></div>`;

  const allTubes = (): { update(): void; step(dt: number): void; setInside(on: boolean): void }[] => [bigTube, flagView, counterView, ...faceTubes];
  const onMode = (mode: string) => {
    inside = mode === 'inside';
    for (const v of allTubes()) v.setInside(inside);
    for (const r of faceRelays) r.setInside(inside);
    for (const r of [...runs, ...wireRuns]) r.setInside(inside);
    poles.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  buildFace();
  drawWiring();
  onMode(stage.mode);
  offs.push(m.changed.on(() => {
    buildFace();
    drawWiring();
  }));
  offs.push(m.line.printed.on(() => sounds.play('typebar', { volume: 0.25 })));

  // ---- drawing helpers -------------------------------------------------------------------------------------------------------
  let paperSig = '';
  const drawPaper = () => {
    const text = m.line.text;
    const sig = `${text.length}`;
    if (sig === paperSig) return;
    paperSig = sig;
    const { ctx: c, canvas } = paperS;
    c.fillStyle = '#f2ead6';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#2a2418';
    c.font = `${Math.round(canvas.height * 0.085)}px "Courier New", monospace`;
    const perLine = 22;
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += perLine) lines.push(text.slice(i, i + perLine));
    const shown = lines.slice(-8);
    shown.forEach((ln, i) => c.fillText(ln, canvas.width * 0.05, canvas.height * (0.14 + i * 0.105)));
    paperS.update();
  };
  let meterSig = '';
  const drawMeter = () => {
    const ia = m.demo.tube.plateCurrent * 1000;
    const sig = `${ia.toFixed(2)}`;
    if (sig === meterSig) return;
    meterSig = sig;
    const { ctx: c, canvas } = meter;
    const Wd = canvas.width;
    const Hd = canvas.height;
    c.fillStyle = '#efe6cf';
    c.fillRect(0, 0, Wd, Hd);
    const cx = Wd / 2;
    const cy = Hd * 0.92;
    const r = Hd * 0.72;
    c.strokeStyle = '#3a3020';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(cx, cy, r, Math.PI * 1.15, Math.PI * 1.85);
    c.stroke();
    c.fillStyle = '#3a3020';
    c.font = `${Math.round(Hd * 0.1)}px sans-serif`;
    c.textAlign = 'center';
    for (let v = 0; v <= 20; v += 5) {
      const a = Math.PI * 1.15 + (v / 20) * Math.PI * 0.7;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      c.lineTo(cx + Math.cos(a) * (r - Hd * 0.07), cy + Math.sin(a) * (r - Hd * 0.07));
      c.stroke();
      c.fillText(String(v), cx + Math.cos(a) * (r - Hd * 0.17), cy + Math.sin(a) * (r - Hd * 0.17));
    }
    c.fillText('mA, plate', cx, Hd * 0.6);
    const a = Math.PI * 1.15 + (Math.min(20, ia) / 20) * Math.PI * 0.7;
    c.strokeStyle = '#a8261f';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
    c.stroke();
    meter.update();
  };

  // ---- every frame ------------------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let opDoing = '';
  let friendShown = true;
  const bin = (n: number) => n.toString(2).padStart(4, '0');
  const fmtT = (t: number | null) => (t === null ? '—' : t < 1000 ? `${t.toFixed(1)} µs` : `${(t / 1000).toFixed(1)} ms`);
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      const running = sim.now !== lastSim;
      lastSim = sim.now;
      sounds.quiet = dt > 0 && simDt / dt > 3;
      const step = Math.min(simDt, dt * 3);
      const eStep = running ? dt : 0; // electrons: a picture, moving at wall speed while the clock runs
      bigTube.update();
      bigTube.step(eStep);
      flagView.update();
      flagView.step(eStep);
      counterView.update();
      counterView.step(eStep);
      for (const t of faceTubes) {
        t.update();
        t.step(eStep);
      }
      for (const r of faceRelays) {
        r.update();
        r.step(step);
      }
      for (const r of [...runs, ...wireRuns]) r.update(step);
      poles.step(step);
      knob.rotation.y = -(m.demo.gridVolts / 20) * Math.PI * 1.4;
      heatSw.pivot.rotation.x = m.demo.tube.heater ? 0.55 : -0.55;
      switches.forEach((s, i) => (s.pivot.rotation.x = m.faces.inputs[i].value ? 0.55 : -0.55));
      switches[1].group.visible = m.faces.arity > 1;
      // the gate's output lamp: the shown face's output
      const out = m.faces.outs[m.faces.shown].value;
      outMat.emissiveIntensity = out ? 3 : 0;
      outMat.color.setHex(out ? 0xffd27a : 0x8a7a5a);
      drawSymbol();
      // the desk lamp
      const lit = m.lampOn;
      lampMat.emissiveIntensity = lit ? 3.2 : 0;
      lampMat.color.setHex(lit ? 0xff7a3a : 0x8a7466);
      lampLight.intensity = lit ? 0.12 : 0;
      drawPaper();
      drawMeter();
      // people
      const od = m.line.typing ? 'type' : 'idle';
      if (od !== opDoing) {
        opDoing = od;
        operator.do(od as 'type' | 'idle');
      }
      const here = m.friend.phase !== 'away';
      if (here !== friendShown) {
        friendShown = here;
        friend.setVisible(here);
      }
      if (here) friend.do(m.friend.phase === 'reading' ? 'read' : 'idle');
      const now = performance.now();
      if (now - hudAt > 120) {
        hudAt = now;
        setLamp(lit ? 'LIT: a telegram is waiting' : 'dark');
        lampTag.set(lit ? 'MESSAGE WAITING' : 'message waiting');
        lampTag.el.classList.toggle('d5-lamp-on', lit);
        setFlag(`${m.flag.value} · tube ${m.flag.conductingSide ? 'B' : 'A'} conducts · SET ← ${m.wiring.set}, RESET ← ${m.wiring.reset}`);
        const tod = sim.timeOfDay();
        setTelegram(`${m.line.typing ? 'coming in' : m.line.busy ? 'printing' : m.line.text ? `printed (${m.line.text.length} letters)` : 'none yet'}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        const back = m.friend.returnsAt;
        const tl = back !== null && m.friend.phase === 'away' ? Math.max(0, Math.round((back - sim.now) / 6e7)) : null;
        setFriend(m.friend.phase === 'away' ? `away${tl !== null ? `: back in ${tl} min` : ''}` : m.friend.phase);
        sendBtn.disabled = m.line.typing || courier.allSent;
        setCount(`${m.counter.value} (${bin(m.counter.value)})${m.counter.lastRipple !== null ? ` · rippled in ${m.counter.lastRipple.toFixed(1)} µs` : ''}`);
        const f = m.faces;
        setGate(`${f.kind} as ${f.shown === 'relay' ? 'relays' : f.shown === 'tube' ? 'tubes' : 'the symbol'} · in ${f.inputs.slice(0, f.arity).map((s) => +s.value).join(' ')} → ${+f.outs[f.shown].value}`);
        setTimes(`relays ${fmtT(f.followed.relay)} · tubes ${fmtT(f.followed.tube)}`);
        setTube(`${m.demo.gridVolts.toFixed(1)} V on the grid · ${(m.demo.tube.plateCurrent * 1000).toFixed(2)} mA${m.demo.tube.heater ? '' : ' · heater off'}`);
        gateTitle.set(`one ${f.kind} gate, as ${f.shown === 'relay' ? 'relays' : f.shown === 'tube' ? 'tubes' : 'the symbol'} · F`);
        outLabel.set(`out ${+out}`);
        timeLabel.set(f.shown === 'relay' ? `relays follow in ${fmtT(f.followed.relay)}` : f.shown === 'tube' ? `tubes follow in ${fmtT(f.followed.tube)}` : 'the rule: at once');
      }
    },
    dispose() {
      for (const o of offs) o();
      bigTube.dispose();
      flagView.dispose();
      counterView.dispose();
      for (const t of faceTubes) t.dispose();
      for (const r of faceRelays) r.dispose();
      for (const r of [...runs, ...wireRuns]) r.dispose();
      for (const l of labels) l.dispose();
      poles.dispose();
      outMat.dispose();
      lampMat.dispose();
    },
  };
}

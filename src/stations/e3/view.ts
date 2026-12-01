/**
 * E3's bench. Front, left to right: the opened transistor on its stand (the
 * cut-open n-p-n, a real-size can, the knob, the meters, the collector lamp)
 * and a model of the first transistor of 1947; the NAND stand, one gate three
 * ways at real size (two telephone relays, two twin-triode bottles, a chip)
 * fed by the same switches A and B; the chip zoom (the SN7400 on a pedestal,
 * its die magnified, one gate's schematic, live). Back: the far office and the
 * teleprinter line, your friend's desk (teleprinter, READ, the line watcher)
 * and the three message-waiting flags: a relay holding itself in, a pair of
 * triodes, a pair of transistors, with the wires each was given.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { AudioEngine, SoundName } from '../../contracts/view';
import { formatTimeOfDay } from '../../core/time';
import { buildFlipFlopView } from '../../parts/flip-flop/view';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import { buildRelayView, contactSetsOf, type RelayView } from '../../parts/relay/view';
import { buildDipChip, buildPointContactTransistor, buildTransistorCan, buildTransistorSection, drawTtlDie, drawTtlGate } from '../../parts/transistor/view';
import { buildTubeView, type TubeView } from '../../parts/tube/view';
import { block, buildPoleLine, WireRun, type V3 } from '../../parts/wire/view';
import type { FlagSource, RelayFlag, TransistorFlag, TubeFlag } from './flags';
import type { E3Model } from './model';
import { TECHS, TECH_NAME, type Tech } from './nand';
import './e3.css';

defineMaterial('e3-board', { color: 0x6e4b2e, metalness: 0, roughness: 0.7 });
defineMaterial('e3-pcb', { color: 0x2f5a3a, metalness: 0.05, roughness: 0.6 });
defineMaterial('e3-black', { color: 0x1a1a1c, metalness: 0.2, roughness: 0.4 });
defineMaterial('e3-red', { color: 0xa8261f, metalness: 0.1, roughness: 0.45 });
defineMaterial('e3-resistor', { color: 0xc8b48a, metalness: 0, roughness: 0.6 });

const TRANSISTOR_AT: V3 = [-0.98, 0, 0.18];
const NAND_AT: V3 = [-0.26, 0, 0.24];
const CHIP_AT: V3 = [0.66, 0, 0.02];
const FAR_AT: V3 = [-1.08, 0, -0.45];
const DESK_AT: V3 = [-0.52, 0, -0.45];
const FLAG_AT: Record<Tech, V3> = { relay: [-0.12, 0, -0.44], tube: [0.12, 0, -0.44], transistor: [0.34, 0, -0.44] };
const ZOOM = ['The chip', 'The die', 'One gate', 'The transistor'] as const;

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

/** A small bulb on a socket, its own glowing material. */
function bulb(color: number, r = 0.008): { group: THREE.Group; set(level: number): void; dispose(): void } {
  const g = new THREE.Group();
  const sock = block(r * 1.6, r * 1.8, r * 1.6, 'brass-dark');
  g.add(sock);
  const m = glowMaterial(color, 0);
  m.color.setHex(0x8a7a5a);
  const b = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m);
  b.position.y = r * 1.8 + r * 0.85;
  g.add(b);
  return {
    group: g,
    set(level) {
      m.emissiveIntensity = level * 3;
      m.color.setHex(level > 0.05 ? color : 0x8a7a5a);
    },
    dispose() {
      m.dispose();
    },
  };
}

/** A carbon resistor lying on a board between two points, as a bead on its leads. */
function resistorOn(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  const len = a.distanceTo(b);
  const dir = b.clone().sub(a).normalize();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.00025, 0.00025, len, 5), mat('copper'));
  lead.position.copy(mid);
  lead.quaternion.copy(q);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, Math.min(0.0065, len * 0.6), 10), mat('e3-resistor'));
  body.position.copy(mid);
  body.quaternion.copy(q);
  parent.add(lead, body);
}

export function buildE3View(ctx: ViewContext, model: E3Model): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const m = model;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];
  const labels: ReturnType<typeof stage.label>[] = [];
  const disposers: (() => void)[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'e3-tag', inside = false) => {
    // a label hides while a machine stands between it and you (the stage's occlusion)
    const l = stage.label(obj, text, { offset, className, inside, occlude: true });
    labels.push(l);
    return l;
  };
  const press = (cap: THREE.Mesh) => {
    cap.position.y = 0.011;
    setTimeout(() => (cap.position.y = 0.0135), 160);
  };
  let inside = stage.mode === 'inside';

  // ---- the opened transistor ------------------------------------------------------------------------------------------------
  const trG = new THREE.Group();
  trG.name = 'opened-transistor';
  trG.position.set(...TRANSISTOR_AT);
  stage.root.add(trG);
  trG.add(block(0.34, 0.02, 0.22, 'walnut'));
  const section = buildTransistorSection(stage, m.demo.transistor, { width: 0.18, name: 'transistor section', iRef: 0.025 });
  section.object.position.set(-0.065, 0.02, -0.03);
  trG.add(section.object);
  label(trG, 'a transistor, cut open (an n-p-n, enlarged)', [-0.065, 0.2, -0.03], 'e3-title');
  // the real thing beside it, at real size
  const can = buildTransistorCan(stage, m.demo.transistor, { name: 'transistor can' });
  can.object.position.set(0.145, 0.02, 0.085);
  trG.add(can.object);
  label(can.object, 'real size: a 2N706 in its can', [0, 0.03, 0.006], 'e3-tag', true);
  // the knob
  const knob = new THREE.Group();
  knob.position.set(0.13, 0.02, 0.025);
  const knobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.014, 24), mat('bakelite'));
  knobBody.position.y = 0.007;
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.014), mat('brass'));
  pointer.position.set(0, 0.0145, -0.007);
  knob.add(knobBody, pointer);
  trG.add(knob);
  label(knob, 'base knob ↑ ↓', [0, 0.04, 0.012]);
  stage.interact(knob, {
    cursor: 'ew-resize',
    onDrag: (e) => m.demo.setDrive(m.demo.driveVolts + e.dx * 0.01),
    onClick: (e) => m.demo.setDrive(m.demo.driveVolts + (e.point.x > knob.getWorldPosition(new THREE.Vector3()).x ? 0.25 : -0.25)),
  });
  stage.tagPart(knob, 'transistor', () => m.demo.state(), { name: 'The base knob', rule: 'A battery whose voltage you set, from 0 to 5 volts, feeding the transistor’s base through 4.7 kΩ: the base current. A few tens of microamps into the base let tens of milliamps through the collector and the lamp.' });
  stage.keys.on('ArrowUp', { down: () => m.demo.setDrive(m.demo.driveVolts + 0.1) });
  stage.keys.on('ArrowDown', { down: () => m.demo.setDrive(m.demo.driveVolts - 0.1) });
  // the collector lamp
  const demoLamp = bulb(0xffd27a, 0.01);
  demoLamp.group.position.set(0.07, 0.02, 0.08);
  trG.add(demoLamp.group);
  disposers.push(demoLamp.dispose);
  label(demoLamp.group, 'the lamp in the collector', [0, 0.05, 0], 'e3-tag', true);
  // the meters: base current and collector current
  const meter = stage.surface({ width: 0.11, height: 0.07, pxPerMetre: 3000, name: 'transistor meters' });
  meter.mesh.position.set(0.105, 0.075, -0.09);
  meter.mesh.rotation.x = -0.25;
  trG.add(meter.mesh);
  const meterBack = block(0.116, 0.076, 0.008, 'e3-black');
  meterBack.position.set(0.105, 0.037, -0.095);
  meterBack.rotation.x = -0.25;
  trG.add(meterBack);
  // the first transistor, 1947 (a model)
  const pc = buildPointContactTransistor(1.4);
  pc.position.set(-0.74, 0, 0.36);
  const plinth = block(0.06, 0.012, 0.06, 'walnut');
  plinth.position.set(-0.74, 0, 0.36);
  stage.root.add(plinth);
  pc.position.y = 0.012;
  stage.root.add(pc);
  stage.tagPart(pc, 'transistor', undefined, { name: 'The first transistor (a model)', rule: 'Bell Labs, 16 December 1947: John Bardeen and Walter Brattain pressed two gold contacts, a hair apart, on a slab of germanium, held by a plastic wedge and a spring. A small current at one contact controlled a larger current at the other: the point-contact transistor.' });
  label(pc, 'the first transistor, 1947 (a model)', [0, 0.075, 0]);

  // ---- the NAND, three ways -----------------------------------------------------------------------------------------------------------
  const nandG = new THREE.Group();
  nandG.name = 'nand-gates';
  nandG.position.set(...NAND_AT);
  stage.root.add(nandG);
  nandG.add(block(0.78, 0.014, 0.3, 'e3-board'));
  label(nandG, 'one NAND gate, three ways, real size', [0, 0.2, -0.12], 'e3-title');
  const switches = [0, 1].map((i) => {
    const t = toggleSwitch();
    t.group.position.set(-0.35, 0.014, 0.03 + i * 0.07);
    nandG.add(t.group);
    label(t.group, `${'AB'[i]} · ${'ab'[i]}`, [0, 0.045, 0]);
    stage.interact(t.group, { cursor: 'pointer', onClick: () => (m.nand.setInput(i as 0 | 1, !m.nand.inputs[i].value), sounds.play('key-down', { volume: 0.4 })) });
    stage.keys.on('ab'[i], { down: (e) => !e.repeat && m.nand.setInput(i as 0 | 1, !m.nand.inputs[i].value) });
    return t;
  });
  // relays
  const relayG = new THREE.Group();
  relayG.name = 'nand-relays';
  relayG.position.set(-0.18, 0.014, -0.02);
  nandG.add(relayG);
  const nandRelays: RelayView[] = m.nand.relay.relays.map((r, i) => {
    const n = Math.max(1, contactSetsOf(r).length);
    const rv = buildRelayView(stage, r, { style: 'telephone', contactSets: n, scale: 1, labels: false, coilRef: 0.06, contactRef: 0.12, name: `nand-relay-${i}` });
    rv.object.position.set((i - 0.5) * 0.085, 0, 0);
    rv.object.rotation.y = Math.PI / 2;
    relayG.add(rv.object);
    return rv;
  });
  // tubes: four triodes in two bottles
  const tubeG = new THREE.Group();
  tubeG.name = 'nand-tubes';
  tubeG.position.set(0.08, 0.014, -0.02);
  nandG.add(tubeG);
  const chassis = block(0.11, 0.012, 0.07, 'enamel-grey');
  tubeG.add(chassis);
  const nandTubes: TubeView[] = [0, 1].map((k) => {
    const tv = buildTubeView(stage, m.nand.tube.tubes.slice(2 * k, 2 * k + 2), { scale: 1, name: `nand-tube-${k}`, electrons: 30 });
    tv.object.position.set((k - 0.5) * 0.045, 0.012, 0);
    tubeG.add(tv.object);
    return tv;
  });
  // the chip: one of its four gates
  const chipG = new THREE.Group();
  chipG.name = 'nand-chip';
  chipG.position.set(0.27, 0.014, -0.02);
  nandG.add(chipG);
  const pcb = block(0.05, 0.003, 0.03, 'e3-pcb');
  chipG.add(pcb);
  const nandChip = buildDipChip(stage, { name: 'nand chip', label: 'SN7400N', state: () => m.nand.transistor.state() });
  nandChip.object.position.y = 0.003;
  chipG.add(nandChip.object);
  disposers.push(() => nandChip.dispose());
  // the outputs
  const outLamps = TECHS.map((t, i) => {
    const b = bulb(t === 'tube' ? 0xff6a2a : 0xffd27a, t === 'transistor' ? 0.005 : 0.008);
    b.group.position.set([-0.18, 0.08, 0.27][i], 0.014, 0.1);
    nandG.add(b.group);
    disposers.push(b.dispose);
    return b;
  });
  const faceTags = TECHS.map((t, i) => label(nandG, '', [[-0.18, 0.08, 0.27][i], 0.13, 0.04]));
  // wires from the switches to each face (drawn, with the current in Inside)
  const swWires: WireRun[] = [];
  for (let i = 0; i < 2; i++) {
    for (const x of [-0.18, 0.08, 0.27]) {
      const z0 = 0.03 + i * 0.07;
      const r = new WireRun({
        points: [[-0.335, 0.02, z0], [-0.3, 0.02, z0], [x - 0.02 + i * 0.01, 0.02, z0], [x - 0.02 + i * 0.01, 0.02, 0.03]],
        current: () => (m.nand.inputs[i].value ? 0.05 : 0),
        iRef: 0.05,
        material: 'wire-insulated',
        radius: 0.0008,
        color: FLOW.signal,
        spacing: 0.02,
      });
      nandG.add(r.object);
      swWires.push(r);
    }
  }

  // ---- the chip zoom: the package, the die, one gate ----------------------------------------------------------------------------------
  const zoomG = new THREE.Group();
  zoomG.name = 'chip';
  zoomG.position.set(...CHIP_AT);
  stage.root.add(zoomG);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.02, 24), mat('walnut'));
  pedestal.position.set(-0.16, 0.01, 0.26);
  zoomG.add(pedestal);
  const bigChip = buildDipChip(stage, { name: 'the chip', label: 'SN7400N', state: () => m.nand.transistor.state() });
  bigChip.object.position.set(-0.16, 0.02, 0.26);
  bigChip.object.rotation.y = 0.5;
  zoomG.add(bigChip.object);
  disposers.push(() => bigChip.dispose());
  label(bigChip.object, 'the chip, real size: an SN7400 (1964)', [0, 0.025, 0], 'e3-tag');
  const panel = (w: number, h: number, px: number, name: string) => {
    const s = stage.surface({ width: w, height: h, pxPerMetre: px, emissive: true, name });
    const frame = block(w + 0.01, h + 0.01, 0.008, 'e3-black');
    frame.position.y = -(h + 0.01) / 2;
    const g = new THREE.Group();
    g.add(frame);
    s.mesh.position.set(0, 0, 0.0042);
    g.add(s.mesh);
    return { s, g };
  };
  const die = panel(0.2, 0.2, 5000, 'the die, magnified');
  die.g.position.set(0.12, 0.13, -0.12);
  die.g.rotation.set(-0.1, -0.45, 0, 'YXZ');
  zoomG.add(die.g);
  const dieStand = block(0.02, 0.03, 0.02, 'e3-black');
  dieStand.position.set(0.12, 0, -0.12);
  zoomG.add(dieStand);
  stage.tagPart(die.g, 'integrated-circuit', () => m.nand.transistor.state(), { name: 'The die (magnified)', rule: 'The chip itself: a sliver of silicon in which the transistors, the resistors and the diode of four NAND gates were made together, through masks, and wired by a layer of aluminium printed over the oxide. Gold wires join its pads to the 14 pins. Gate 1 here is the one wired to the switches.' });
  label(die.g, 'its die, magnified: four gates (gate 1 wired to A and B)', [0, 0.115, 0]);
  const gateP = panel(0.24, 0.168, 4200, 'one gate');
  gateP.g.position.set(0.4, 0.11, 0.1);
  gateP.g.rotation.set(-0.1, -0.85, 0, 'YXZ');
  zoomG.add(gateP.g);
  const gateStand = block(0.02, 0.026, 0.02, 'e3-black');
  gateStand.position.set(0.4, 0, 0.1);
  zoomG.add(gateStand);
  stage.tagPart(gateP.g, 'gate', () => m.nand.transistor.state(), { name: 'One NAND gate of the chip', rule: 'Q1 has one emitter for each input. Any input at 0 draws Q1’s base current out through its emitter, Q2 stays off, and Q3 and the diode pull the output up: 1. Both inputs at 1: the current turns into Q2’s base, Q2 lifts Q4’s base, Q4 pulls the output to ground: 0. NAND.' });
  label(gateP.g, 'one gate: its transistors lit as they conduct', [0, 0.1, 0]);

  // ---- the far office, the line, your friend's desk ------------------------------------------------------------------------------------
  const farG = new THREE.Group();
  farG.name = 'far-office';
  farG.position.set(...FAR_AT);
  stage.root.add(farG);
  farG.add(block(0.24, 0.05, 0.16, 'walnut'));
  const farTp = block(0.13, 0.06, 0.1, 'enamel-grey');
  farTp.position.set(0, 0.05, 0);
  farTp.userData.casing = true;
  farG.add(farTp);
  label(farG, 'the far office', [0, 0.16, 0], 'e3-title');
  const operator = people.figure({ name: 'the far operator', role: 'operator', position: [FAR_AT[0], 0, FAR_AT[2] + 0.16], label: false });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI;
  const poles = buildPoleLine(stage, () => null, { from: [-0.95, 0, -0.64], to: [-0.68, 0, -0.64], poles: 3, current: () => (m.line.line.value ? 0.06 : 0), iRef: 0.06, label: 'the teleprinter line' });
  stage.root.add(poles.object);
  const deskG = new THREE.Group();
  deskG.name = 'desk';
  deskG.position.set(...DESK_AT);
  stage.root.add(deskG);
  deskG.add(block(0.36, 0.05, 0.2, 'walnut'));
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
  const readBtn = pushButton('e3-red');
  readBtn.group.position.set(0.08, 0.05, 0.05);
  deskG.add(readBtn.group);
  label(readBtn.group, 'READ', [0, 0.03, 0.01]);
  stage.interact(readBtn.group, { cursor: 'pointer', onClick: () => (m.pressRead(), press(readBtn.cap), sounds.play('key-down', { volume: 0.4 })) });
  const watcher = block(0.04, 0.025, 0.03, 'e3-black');
  watcher.position.set(0.12, 0.05, -0.06);
  deskG.add(watcher);
  label(watcher, 'line watcher', [0, 0.04, 0]);
  stage.tagPart(watcher, 'wire', () => ({ line: m.line.line.value ? 'mark (resting, current on)' : 'space', telegrams: m.line.calls }), { name: 'The line watcher', rule: 'When the line has been quiet for a second and a start unit arrives, a telegram is beginning: it sends one pulse out, to whatever it is wired to.' });
  const friend = people.figure({ name: 'your friend', role: 'clerk', position: [DESK_AT[0] + 0.02, 0, DESK_AT[2] + 0.2] });
  friend.setSeated(true);
  friend.object.rotation.y = Math.PI;
  label(deskG, 'your friend’s desk', [0, 0.25, -0.05], 'e3-title');

  // ---- the three flags ---------------------------------------------------------------------------------------------------------------------
  const flagsG = new THREE.Group();
  flagsG.name = 'flags';
  stage.root.add(flagsG);
  const flagGroups = {} as Record<Tech, THREE.Group>;
  const terminals = {} as Record<Tech, { set: THREE.Object3D; reset: THREE.Object3D }>;
  const flagLamps = {} as Record<Tech, (lit: boolean) => void>;
  for (const t of TECHS) {
    const g = new THREE.Group();
    g.name = `flag-${t}`;
    g.position.set(...FLAG_AT[t]);
    flagsG.add(g);
    flagGroups[t] = g;
  }
  // relays: the relay that holds itself in, its lamp, its SET and RESET terminals
  const rf = m.flags.flags.relay as RelayFlag;
  flagGroups.relay.add(block(0.2, 0.012, 0.16, 'e3-board'));
  const flagRelay = buildRelayView(stage, rf.relay, { style: 'telephone', contactSets: Math.max(1, contactSetsOf(rf.relay).length), scale: 1, labels: false, coilRef: 0.06, contactRef: 0.12, name: 'flag-relay' });
  flagRelay.object.position.set(-0.02, 0.012, -0.01);
  flagGroups.relay.add(flagRelay.object);
  const relayLamp = bulb(0xffd27a, 0.01);
  relayLamp.group.position.set(0.075, 0.012, -0.03);
  flagGroups.relay.add(relayLamp.group);
  disposers.push(relayLamp.dispose);
  flagLamps.relay = (lit) => relayLamp.set(lit ? 1 : 0);
  // tubes: the flip-flop part
  const tubeFlagView = buildFlipFlopView(stage, (m.flags.flags.tube as TubeFlag).ff, { name: 'flag-tubes', twin: true, scale: 1.2, labels: false, neonLabels: ['A', 'B'] });
  tubeFlagView.object.position.set(0, 0, -0.02);
  flagGroups.tube.add(tubeFlagView.object);
  flagLamps.tube = () => {};
  // transistors: a small hand-wired board, three cans, the resistors, the lamp
  const xf = (m.flags.flags.transistor as TransistorFlag).ff;
  const xBoard = new THREE.Group();
  xBoard.position.set(0, 0, -0.02);
  flagGroups.transistor.add(xBoard);
  xBoard.add(block(0.08, 0.004, 0.05, 'e3-board'));
  [...xf.transistors, xf.driver!].forEach((tr, i) => {
    const c = buildTransistorCan(stage, tr, { name: `flag-transistor-${i}`, leads: 0.006 });
    c.object.position.set([-0.02, 0.012, 0.03][i], 0.004, [0.004, 0.004, -0.012][i]);
    xBoard.add(c.object);
  });
  for (const [a, b] of [
    [[-0.035, 0.0045, -0.018], [-0.035, 0.0045, 0.0]],
    [[0.027, 0.0045, -0.018], [0.027, 0.0045, 0.0]],
    [[-0.028, 0.0045, 0.016], [0.02, 0.0045, 0.016]],
    [[-0.028, 0.0045, 0.021], [0.02, 0.0045, 0.021]],
    [[-0.03, 0.0045, -0.006], [-0.03, 0.0045, 0.012]],
    [[0.018, 0.0045, -0.006], [0.018, 0.0045, 0.012]],
    [[0.006, 0.0045, -0.02], [0.03, 0.0045, -0.02]],
  ] as [V3, V3][])
    resistorOn(xBoard, new THREE.Vector3(...a), new THREE.Vector3(...b));
  const xLamp = bulb(0xffd27a, 0.004);
  xLamp.group.position.set(0.032, 0.004, 0.012);
  xBoard.add(xLamp.group);
  disposers.push(xLamp.dispose);
  flagLamps.transistor = (lit) => xLamp.set(lit ? 1 : 0);
  stage.tagPart(xBoard, 'flip-flop', () => xf.state(), { name: 'The flag of transistors', rule: 'Eccles and Jordan’s pair with two transistors in place of the two tubes: each collector feeds the other’s base through a resistor, so the one that conducts holds the other off. A pulse to ground on A’s base stores 1; on B’s base, 0. A third transistor lights the lamp while it holds 1. Every part soldered by hand.' });
  // the terminals: SET and RESET posts at each flag's front
  for (const t of TECHS) {
    const g = flagGroups[t];
    const mk = (x: number, name: string) => {
      const p = block(0.012, 0.012, 0.012, name === 'SET' ? 'brass' : 'brass-dark');
      p.position.set(x, 0, 0.075);
      g.add(p);
      label(p, name, [0, 0.025, 0.005], 'e3-tag', true);
      return p;
    };
    terminals[t] = { set: mk(-0.035, 'SET'), reset: mk(0.035, 'RESET') };
    label(g, `flag: ${TECH_NAME[t]}`, [0, t === 'tube' ? 0.15 : 0.12, -0.04], 'e3-title');
  }
  const flagTags = TECHS.map((t) => label(flagGroups[t], '', [0, 0.09, 0.06]));

  // ---- the flags' wiring, drawn ---------------------------------------------------------------------------------------------------------------
  stage.root.updateMatrixWorld(true);
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  let wireRuns: WireRun[] = [];
  let wireSig = '';
  const lastPulse = { line: -1e18, read: -1e18 };
  m.line.incoming.on((t) => (lastPulse.line = t));
  const drawWiring = () => {
    const sig = TECHS.map((t) => `${m.flags.wiring[t].set}/${m.flags.wiring[t].reset}`).join('|');
    if (sig === wireSig) return;
    wireSig = sig;
    for (const r of wireRuns) {
      stage.root.remove(r.object);
      r.dispose();
    }
    wireRuns = [];
    const from: Record<Exclude<FlagSource, 'none'>, THREE.Vector3> = {
      line: W(watcher).add(new THREE.Vector3(0.02, 0.012, 0)),
      read: W(readBtn.group).add(new THREE.Vector3(0.015, 0.01, 0)),
    };
    TECHS.forEach((t, k) => {
      for (const input of ['set', 'reset'] as const) {
        const src = m.flags.wiring[t][input];
        if (src === 'none') continue;
        const a = from[src];
        const b = W(terminals[t][input]).add(new THREE.Vector3(0, 0.006, 0));
        const lift = 0.04 + k * 0.012 + (input === 'reset' ? 0.006 : 0);
        const zMid = 0.07 + k * 0.012;
        const r = new WireRun({
          points: [[a.x, a.y, a.z], [a.x, lift, a.z + 0.04], [a.x + 0.05, lift, DESK_AT[2] + zMid], [b.x, lift, DESK_AT[2] + zMid], [b.x, b.y, b.z]],
          current: () => (sim.now - lastPulse[src] < 3e5 ? 1 : 0),
          iRef: 1,
          material: 'wire-insulated',
          radius: 0.0011,
          color: FLOW.mark,
          spacing: 0.02,
          smooth: true,
        });
        stage.root.add(r.object);
        r.setInside(inside);
        wireRuns.push(r);
      }
    });
  };
  offs.push(m.flags.pulsed.on((p) => p.from === 'read' && (lastPulse.read = sim.now)));

  // ---- cameras --------------------------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.0, 1.05, 1.2], target: [0.0, 0.0, -0.08] });
  stage.addView('The transistor', { position: [-0.93, 0.19, 0.45], target: [-1.0, 0.06, 0.15] });
  stage.addView('The gates', { position: [-0.24, 0.34, 0.72], target: [-0.24, 0.05, 0.22] });
  stage.addView('The chip', { position: [CHIP_AT[0] - 0.172, 0.052, CHIP_AT[2] + 0.3], target: [CHIP_AT[0] - 0.16, 0.024, CHIP_AT[2] + 0.26] });
  stage.addView('The die', { position: [CHIP_AT[0] - 0.02, 0.17, CHIP_AT[2] + 0.2], target: [CHIP_AT[0] + 0.12, 0.125, CHIP_AT[2] - 0.12] });
  stage.addView('One gate', { position: [CHIP_AT[0] + 0.18, 0.15, CHIP_AT[2] + 0.33], target: [CHIP_AT[0] + 0.4, 0.105, CHIP_AT[2] + 0.1] });
  stage.addView('The flags', { position: [0.1, 0.3, 0.05], target: [0.1, 0.04, -0.44] });
  stage.addView('Your friend’s desk', { position: [-0.52, 0.4, 0.18], target: [-0.52, 0.08, -0.45] });
  stage.setView('Overview', false);
  let zoomStep = -1;
  const zoomIn = () => {
    zoomStep = (zoomStep + 1) % ZOOM.length;
    stage.setView(ZOOM[zoomStep]);
  };
  stage.keys.on('z', { down: (e) => !e.repeat && zoomIn() });

  // ---- HUD ----------------------------------------------------------------------------------------------------------------------------------------------
  const p1 = hud.panel({ title: 'One NAND, three ways', corner: 'tr', className: 'e3-hud' });
  const setIn = hud.readout(p1, 'Inputs', '');
  const setFaces = TECHS.map((t) => hud.readout(p1, TECH_NAME[t], ''));
  hud.button(p1, 'Throw A', () => m.nand.setInput(0, !m.nand.inputs[0].value), { title: 'Switch A (or press a)' });
  hud.button(p1, 'Throw B', () => m.nand.setInput(1, !m.nand.inputs[1].value), { title: 'Switch B (or press b)' });
  hud.button(p1, 'Zoom into the chip (Z)', zoomIn, { title: 'The chip, its die, one gate, one transistor' });
  const p2 = hud.panel({ title: 'Message waiting', corner: 'br', className: 'e3-hud' });
  const setLamps = hud.readout(p2, 'Lamps', '');
  const setTelegram = hud.readout(p2, 'Telegram', '');
  const setFriend = hud.readout(p2, 'Your friend', '');
  const sendBtn = hud.button(p2, 'The far office sends the telegram', () => m.adapter.carry?.(), { primary: true });
  hud.button(p2, 'Your friend reads it now', () => m.readNow());
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="e3-legend">
    <div><span class="dot" style="background:#6fd3ff"></span>electrons crossing the base, emitter to collector</div>
    <div><span class="dot" style="background:#ffb347"></span>current: the base current, and in the relays' coils and contacts</div>
    <div><span class="dot" style="background:#7ee081"></span>a pulse into a flag</div>
    <div class="dim">Slow the clock to 10 ns/s to watch the chip's gate switch.</div></div>`;

  const onMode = (mode: string) => {
    inside = mode === 'inside';
    for (const r of [...nandRelays, flagRelay]) r.setInside(inside);
    for (const t of nandTubes) t.setInside(inside);
    tubeFlagView.setInside(inside);
    for (const r of [...swWires, ...wireRuns]) r.setInside(inside);
    poles.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  drawWiring();
  onMode(stage.mode);
  offs.push(m.changed.on(drawWiring));
  offs.push(m.line.printed.on(() => sounds.play('typebar', { volume: 0.25 })));
  offs.push(m.nand.relay.relays[0].operated.on(() => sounds.play('relay', { volume: 0.3 })));
  offs.push(m.nand.relay.relays[1].operated.on(() => sounds.play('relay', { volume: 0.3 })));
  offs.push(rf.relay.operated.on(() => sounds.play('relay', { volume: 0.35 })));

  // ---- drawing helpers ---------------------------------------------------------------------------------------------------------------------------------
  let paperSig = '';
  const drawPaper = () => {
    const text = m.line.text;
    if (`${text.length}` === paperSig) return;
    paperSig = `${text.length}`;
    const { ctx: c, canvas } = paperS;
    c.fillStyle = '#f2ead6';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#2a2418';
    c.font = `${Math.round(canvas.height * 0.085)}px "Courier New", monospace`;
    const perLine = 22;
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += perLine) lines.push(text.slice(i, i + perLine));
    lines.slice(-8).forEach((ln, i) => c.fillText(ln, canvas.width * 0.05, canvas.height * (0.14 + i * 0.105)));
    paperS.update();
  };
  let meterSig = '';
  const drawMeters = () => {
    const tr = m.demo.transistor;
    const ib = Math.max(0, tr.ib * 1e6);
    const ic = Math.max(0, tr.ic * 1e3);
    const sig = `${ib.toFixed(1)}|${ic.toFixed(2)}`;
    if (sig === meterSig) return;
    meterSig = sig;
    const { ctx: c, canvas } = meter;
    const Wd = canvas.width;
    const Hd = canvas.height;
    c.fillStyle = '#efe6cf';
    c.fillRect(0, 0, Wd, Hd);
    const bar = (y: number, value: number, max: number, color: string, text: string) => {
      c.fillStyle = '#d8ccae';
      c.fillRect(Wd * 0.06, y, Wd * 0.88, Hd * 0.16);
      c.fillStyle = color;
      c.fillRect(Wd * 0.06, y, Wd * 0.88 * Math.min(1, value / max), Hd * 0.16);
      c.fillStyle = '#2a2418';
      c.font = `${Math.round(Hd * 0.12)}px sans-serif`;
      c.fillText(text, Wd * 0.06, y - Hd * 0.04);
    };
    bar(Hd * 0.28, ib, 1000, '#ffb347', `base ${ib.toFixed(ib < 10 ? 1 : 0)} µA`);
    bar(Hd * 0.72, ic, 25, '#3c6fb0', `collector ${ic.toFixed(2)} mA (× ${tr.region === 'active' && ib > 0.01 ? (ic * 1000 / ib).toFixed(0) : '—'})`);
    meter.update();
  };
  let dieSig = '';
  const drawDie = () => {
    const ins = m.nand.inputs.map((s) => s.value);
    const out = m.nand.outs.transistor.value;
    const sig = `${ins.join()}${out}`;
    if (sig === dieSig) return;
    dieSig = sig;
    const { ctx: c, canvas } = die.s;
    drawTtlDie(c, canvas.width, canvas.height, [
      { inputs: ins, out, active: true },
      { inputs: [false, false], out: true },
      { inputs: [false, false], out: true },
      { inputs: [false, false], out: true },
    ]);
    die.s.update();
  };
  let gateSig = '';
  const drawGate = () => {
    const st = m.nand.transistor.stages[0];
    const cc = m.nand.ttlCircuit;
    const v = (n: number) => cc.voltage(n);
    const ins = st.inputs.map((q) => ({ volts: v(q.emitter), high: v(q.emitter) > 1.4 }));
    const levels = {
      inputs: ins,
      out: { volts: v(st.out), high: v(st.out) > 1.4 },
      q1: st.inputs.some((q) => q.region === 'saturated' || q.region === 'active'),
      q2: st.q2.conducting,
      q3: st.q3.conducting,
      q4: st.q4.conducting,
      b1: v(st.inputs[0].base),
      b2: v(st.q2.base),
      c2: v(st.q2.collector),
      e2: v(st.q2.emitter),
      mW: m.nand.transistor.power() * 1000,
    };
    const sig = `${ins.map((i) => i.volts.toFixed(2)).join()}|${levels.out.volts.toFixed(2)}|${levels.q2}${levels.q3}${levels.q4}`;
    if (sig === gateSig) return;
    gateSig = sig;
    const { ctx: c, canvas } = gateP.s;
    drawTtlGate(c, canvas.width, canvas.height, levels);
    gateP.s.update();
  };

  // ---- every frame --------------------------------------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let opDoing = '';
  let friendShown = true;
  const fmtT = (t: number | null) => (t === null ? '—' : t >= 1000 ? `${(t / 1000).toFixed(1)} ms` : t >= 1 ? `${t.toFixed(2)} µs` : `${(t * 1000).toFixed(0)} ns`);
  const fmtW = (w: number) => (w >= 1 ? `${w.toFixed(1)} W` : `${(w * 1000).toFixed(1)} mW`);
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      const running = sim.now !== lastSim;
      lastSim = sim.now;
      sounds.quiet = dt > 0 && simDt / dt > 3;
      const step = Math.min(simDt, dt * 3);
      const eStep = running ? dt : 0;
      section.step(eStep || dt * 0.3);
      for (const r of [...nandRelays, flagRelay]) {
        r.update();
        r.step(step);
      }
      for (const t of nandTubes) {
        t.update();
        t.step(eStep);
      }
      tubeFlagView.update();
      tubeFlagView.step(eStep);
      for (const r of [...swWires, ...wireRuns]) r.update(step);
      poles.step(step);
      knob.rotation.y = -(m.demo.driveVolts / 5) * Math.PI * 1.4;
      switches.forEach((s, i) => (s.pivot.rotation.x = m.nand.inputs[i].value ? 0.55 : -0.55));
      demoLamp.set(m.demo.lamp.brightness);
      outLamps[0].set(m.nand.outs.relay.value ? Math.max(0.3, m.nand.relayLamp.brightness) : 0);
      outLamps[1].set(m.nand.outs.tube.value ? 1 : 0);
      outLamps[2].set(m.nand.outs.transistor.value ? 1 : 0);
      for (const t of TECHS) flagLamps[t](m.flags.lit(t));
      drawPaper();
      drawMeters();
      drawDie();
      drawGate();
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
        const n = m.nand;
        setIn(`A ${+n.inputs[0].value} · B ${+n.inputs[1].value} → the rule says ${+n.expected}`);
        const w = n.watts();
        TECHS.forEach((t, i) => {
          const txt = `out ${+n.outs[t].value} · followed in ${fmtT(n.followed[t])} · ${fmtW(w[t])}`;
          setFaces[i](txt);
          faceTags[i].set(`${TECH_NAME[t]}: ${fmtT(n.followed[t])} · ${fmtW(w[t])}`);
        });
        setLamps(TECHS.map((t) => `${TECH_NAME[t]} ${m.flags.lit(t) ? 'LIT' : 'dark'}`).join(' · '));
        TECHS.forEach((t, i) => {
          const r = m.flags.records[t];
          flagTags[i].set(m.flags.lit(t) ? `LIT${r.setTook !== null ? ` in ${fmtT(r.setTook)}` : ''}` : m.flags.wiring[t].set === 'none' ? 'not wired' : 'dark');
          flagTags[i].el.classList.toggle('e3-lit', m.flags.lit(t));
        });
        const tod = sim.timeOfDay();
        setTelegram(`${m.line.typing ? 'coming in' : m.line.busy ? 'printing' : m.line.text ? `printed (${m.line.text.length} letters)` : 'none yet'}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        const back = m.friend.returnsAt;
        const tl = back !== null && m.friend.phase === 'away' ? Math.max(0, Math.round((back - sim.now) / 6e7)) : null;
        setFriend(m.friend.phase === 'away' ? `away${tl !== null ? `: back in ${tl} min` : ''}` : m.friend.phase);
        sendBtn.disabled = m.line.typing || courier.allSent;
      }
    },
    dispose() {
      for (const o of offs) o();
      section.dispose();
      can.dispose();
      for (const r of [...nandRelays, flagRelay]) r.dispose();
      for (const t of nandTubes) t.dispose();
      tubeFlagView.dispose();
      for (const r of [...swWires, ...wireRuns]) r.dispose();
      for (const l of labels) l.dispose();
      for (const d of disposers) d();
      poles.dispose();
    },
  };
}


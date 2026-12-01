/**
 * J3 on the bench: the Altair 8800 at full size, its front panel built from
 * the front-panel part (born at F1) in the Altair's style, a Teletype Model 33
 * ASR on its right with the BASIC tape, the memory as bytes in front, and a
 * person at the switches. Click a switch to throw it; push a control switch up
 * or down (where you press it). Your keyboard types on the Teletype.
 *
 * The LEDs follow the bus: each glows at the share of the frame its line was
 * high, from every machine cycle the 8080 ran. Inside, the cover goes
 * see-through: the 88-CPU, the memory board and the 88-SIO in the card cage.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { buildByteStripView } from '../../parts/byte/view';
import { LampRow } from '../../parts/front-panel/model';
import { buildFrontPanelView, type PanelDef } from '../../parts/front-panel/view';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { Typist } from '../../systems/terminal/typist';
import { bindModel33Keys, buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import { ALTAIR_KEYS, STATUS_LIGHTS, type LampDuty } from './altair';
import type { J3Model } from './model';
import { basicTape, oct } from './programs';
import './j3.css';

defineMaterial('altair-cover', { color: 0x8ea2b2, metalness: 0.25, roughness: 0.45 });
defineMaterial('altair-base', { color: 0x2b3440, metalness: 0.3, roughness: 0.5 });
defineMaterial('altair-card', { color: 0x2b6b45, metalness: 0.1, roughness: 0.55 });
defineMaterial('altair-transformer', { color: 0x3a3c40, metalness: 0.6, roughness: 0.45 });

/** The cabinet: 17 × 7 × 18 inches. */
const CAB = { w: 0.432, h: 0.178, d: 0.457 };
const ALTAIR_AT = new THREE.Vector3(-0.12, 0, -0.18);
const TTY_AT = new THREE.Vector3(0.52, 0, -0.12);
const STRIP_AT = new THREE.Vector3(-0.12, 0.003, 0.2);

// the panel, metres from its top-left: 0.43 × 0.16
const PW = 0.43;
const PH = 0.16;
const P = 0.0168; // LED and switch pitch
const XA = 0.142; // A15's column
const colA = (i: number) => XA + i * P;
const Y_STATUS = 0.04;
const Y_ADDR = 0.072;
const Y_SW = 0.105;
const Y_KEYS = 0.142;

export function buildJ3View(ctx: ViewContext, model: J3Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { altair, operator } = model;
  const { tty } = altair;
  const root = new THREE.Group();
  root.name = 'j3';
  stage.root.add(root);

  // ---- the cabinet ---------------------------------------------------------------------------------------------
  const cab = new THREE.Group();
  cab.name = 'altair';
  cab.position.copy(ALTAIR_AT);
  root.add(cab);
  const base = new THREE.Mesh(new THREE.BoxGeometry(CAB.w, 0.02, CAB.d), mat('altair-base'));
  base.position.y = 0.01;
  base.castShadow = true;
  base.receiveShadow = true;
  cab.add(base);
  const cover = new THREE.Group();
  cover.userData.casing = true;
  cab.add(cover);
  const coverTop = new THREE.Mesh(new THREE.BoxGeometry(CAB.w, 0.004, CAB.d - 0.01), mat('altair-cover'));
  coverTop.position.set(0, CAB.h - 0.002, -0.005);
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.004, CAB.h - 0.02, CAB.d - 0.01), mat('altair-cover'));
  sideL.position.set(-CAB.w / 2 + 0.002, CAB.h / 2 + 0.01, -0.005);
  const sideR = sideL.clone();
  sideR.position.x = CAB.w / 2 - 0.002;
  const back = new THREE.Mesh(new THREE.BoxGeometry(CAB.w, CAB.h - 0.02, 0.004), mat('altair-cover'));
  back.position.set(0, CAB.h / 2 + 0.01, -CAB.d / 2 + 0.002);
  for (const m of [coverTop, sideL, sideR, back]) {
    m.castShadow = true;
    m.receiveShadow = true;
    cover.add(m);
  }

  // inside: the card cage (the S-100 boards stand on the motherboard, front to back) and the power supply
  const cards = new THREE.Group();
  cards.name = 'cards';
  cab.add(cards);
  const boardNames = ['88-CPU: the 8080', '4K memory board', '88-SIO: the Teletype'];
  boardNames.forEach((nm, i) => {
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.0016, 0.13, 0.25), mat('altair-card'));
    card.position.set(-0.12 + i * 0.03, 0.09, -0.02);
    card.castShadow = true;
    cards.add(card);
    for (let k = 0; k < 6; k++) {
      const chip = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.02), mat('enamel-black'));
      chip.position.set(card.position.x + 0.003, 0.06 + (k % 3) * 0.03, -0.1 + Math.floor(k / 3) * 0.12);
      cards.add(chip);
    }
    stage.label(card, nm, { offset: [0, 0.085, 0], className: 'j3-tag dim', inside: true });
  });
  const mother = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.004, 0.3), mat('altair-card'));
  mother.position.set(-0.08, 0.024, -0.02);
  cards.add(mother);
  const xfmr = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.08), mat('altair-transformer'));
  xfmr.position.set(0.14, 0.065, -0.14);
  xfmr.castShadow = true;
  cards.add(xfmr);
  stage.label(xfmr, 'power supply', { offset: [0, 0.07, 0], className: 'j3-tag dim', inside: true });
  stage.tagPart(cards, 'altair-cards', () => ({ boards: boardNames.join(' · '), memory: `${model.memoryBytes.toLocaleString('en-GB')} bytes`, '88-SIO status': altair.sio.status().toString(2).padStart(8, '0') }), {
    name: 'The card cage (the S-100 bus)',
    rule: 'The Altair is a box of cards on one bus of 100 lines (later called the S-100 bus): the 88-CPU card with the 8080 and its clock, memory cards, and I/O cards such as the 88-SIO for a Teletype. Each card sees every address and data line; the front panel watches them too.',
  });

  // ---- the front panel (the front-panel part, Altair style) ---------------------------------------------------------------
  let duty: LampDuty = altair.lampDuty();
  const dutyRow = (get: (d: LampDuty) => number[]) => {
    const n = get(duty).length;
    return new LampRow(n, () => get(duty).reduce((v, x, i) => v | ((x > 0.5 ? 1 : 0) << (n - 1 - i)), 0), { kind: 'led' });
  };
  const statusRow = dutyRow((d) => d.status);
  const dataRow = dutyRow((d) => d.data);
  const addrRow = dutyRow((d) => d.address);
  const waitRow = dutyRow((d) => [d.wait]);
  const hldaRow = dutyRow((d) => [d.hlda]);
  const rows = new Map<LampRow, () => number[]>([
    [statusRow, () => duty.status],
    [dataRow, () => duty.data],
    [addrRow, () => duty.address],
    [waitRow, () => [duty.wait]],
    [hldaRow, () => [duty.hlda]],
  ]);
  // a row's samples for this frame: each lamp lit in as many of K samples as its share of the time
  const K = 32;
  const samplesFor = (row: LampRow): number[] | undefined => {
    const get = rows.get(row);
    if (!get) return undefined;
    const d = get();
    const n = d.length;
    const out = new Array<number>(K).fill(0);
    for (let i = 0; i < n; i++) {
      const lit = Math.round(Math.max(0, Math.min(1, d[i])) * K);
      for (let k = 0; k < lit; k++) out[k] |= 1 << (n - 1 - i);
    }
    return out;
  };

  const octalRules = (y0: number, y1: number) =>
    [1, 4, 7, 10, 13].map((i) => {
      const x = colA(i) - P / 2;
      return { x0: x, y0, x1: x, y1, color: '#dfe6ee', width: 0.0006 };
    });
  const def: PanelDef = {
    width: PW,
    height: PH,
    style: 'altair',
    name: 'front panel',
    background: '#1d2d4a',
    regions: [
      { x: 0.012, y: 0.012, w: 0.112, h: 0.012, color: '#dfe6ee', radius: 0.002 },
    ],
    legends: [
      { text: 'MITS  ALTAIR 8800', x: 0.068, y: 0.0182, size: 0.0042, color: '#1d2d4a', bold: true },
      { text: 'COMPUTER', x: 0.068, y: 0.029, size: 0.0028 },
      { text: 'SENSE SW.', x: (colA(0) + colA(7)) / 2, y: Y_SW - 0.0185, size: 0.0026 },
      { text: 'DATA', x: (colA(8) + colA(15)) / 2, y: Y_SW - 0.0185, size: 0.0026 },
      { text: 'ADDRESS', x: (colA(0) + colA(15)) / 2, y: Y_ADDR - 0.012, size: 0.0026 },
      { text: 'STATUS', x: 0.09, y: Y_STATUS - 0.0175, size: 0.0026 },
      { text: 'DATA', x: (colA(8) + colA(15)) / 2, y: Y_STATUS - 0.0175, size: 0.0026 },
      { text: 'OFF', x: 0.03, y: Y_KEYS + 0.0135, size: 0.0021 },
      { text: 'ON', x: 0.03, y: Y_KEYS - 0.0135, size: 0.0021 },
      ...[...Array(16)].map((_, i) => ({ text: String(15 - i), x: colA(i), y: Y_SW + 0.0135, size: 0.0021 })),
    ],
    rules: [...octalRules(Y_ADDR - 0.006, Y_SW + 0.008), ...[1, 4].map((i) => ({ x0: colA(8 + i) + P / 2, y0: Y_STATUS - 0.006, x1: colA(8 + i) + P / 2, y1: Y_STATUS + 0.006, color: '#dfe6ee', width: 0.0006 }))],
    lamps: [
      { row: statusRow, x: 0.016, y: Y_STATUS, pitch: 0.0112, labels: STATUS_LIGHTS.map((s) => s), name: 'status lights', state: () => ({ status: STATUS_LIGHTS.filter((_, i) => duty.status[i] > 0.5).join(' ') || 'none' }) },
      { row: dataRow, x: colA(8), y: Y_STATUS, pitch: P, labels: ['D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], name: 'data lights', state: () => ({ data: oct(altair.cpu.busData), hex: altair.cpu.busData.toString(16).toUpperCase().padStart(2, '0') }) },
      { row: waitRow, x: 0.016, y: Y_ADDR, pitch: P, labels: ['WAIT'], name: 'wait light' },
      { row: hldaRow, x: 0.016 + 0.0112, y: Y_ADDR, pitch: P, labels: ['HLDA'], name: 'hlda light' },
      { row: addrRow, x: colA(0), y: Y_ADDR, pitch: P, labels: [...Array(16)].map((_, i) => `A${15 - i}`), name: 'address lights', state: () => ({ address: oct(altair.cpu.busAddr, 6), hex: altair.cpu.busAddr.toString(16).toUpperCase().padStart(4, '0') }) },
    ],
    switches: [
      { bank: altair.switches, x: colA(0), y: Y_SW, pitch: P, name: 'address switches', state: () => ({ switches: oct(altair.switches.value, 6), 'sense switches (A15–A8)': oct(altair.switches.value >> 8) }) },
      { bank: altair.power, x: 0.03, y: Y_KEYS, pitch: P, name: 'power switch' },
    ],
    keys: ALTAIR_KEYS.map((k, i) => ({ key: altair.keys[k.id], x: 0.075 + i * 0.044, y: Y_KEYS, label: k.up, labelDown: k.down || undefined, name: k.id })),
  };
  const panel = buildFrontPanelView(stage, def, { audio });
  panel.object.position.set(0, 0.02 + PH / 2, CAB.d / 2 + 0.0005);
  cab.add(panel.object);
  const controls = new THREE.Group();
  controls.name = 'control switches';
  cab.add(controls);
  stage.label(cab, 'MITS Altair 8800 (1975), full size', { offset: [0, CAB.h + 0.04, 0], className: 'j3-tag' });

  // ---- the Teletype ------------------------------------------------------------------------------------------------
  const threadTape = () => {
    if (tty.readerRunning) return hud.toast('The reader is sending: its lever to STOP first.');
    operator.threadTape(basicTape());
    hud.toast('The BENCH BASIC tape goes into the reader (lever FREE, tape in, lever STOP).', 3500);
  };
  const tv = buildModel33View({ stage, audio }, tty, { name: 'teletype', volume: 0.6, onReaderClick: threadTape });
  tv.object.position.copy(TTY_AT);
  tv.object.rotation.y = -0.55;
  root.add(tv.object);
  stage.label(tv.object, 'Teletype Model 33 ASR, on the 88-SIO', { offset: [0, 0.52, -0.2], className: 'j3-tag' });
  const typist = new Typist(sim, tty, { cps: 10 });
  const keys = bindModel33Keys(stage, sim, tty, typist);

  // ---- the memory, as bytes ------------------------------------------------------------------------------------------
  const strip = buildByteStripView(stage, {
    source: { read: (a) => altair.cpu.peek(a) },
    count: 8,
    width: 0.3,
    height: 0.06,
    pxPerMetre: 2400,
    name: 'memory bytes',
    addressDigits: 4,
    group: 0,
  });
  strip.object.position.copy(STRIP_AT);
  strip.mesh.rotation.x = -1.15;
  root.add(strip.object);
  stage.label(strip.object, 'memory at the address on the lights, a byte at each address', { offset: [0, 0.05, -0.03], className: 'j3-tag dim' });

  // ---- the person at the switches ------------------------------------------------------------------------------------
  const fig = people.figure({ name: 'you, at the panel', role: 'operator', position: [ALTAIR_AT.x - 0.4, 0, ALTAIR_AT.z + 0.16], scale: 1.25 }) as PersonFigureExt;
  fig.face(1.1, 0);
  const handOn = (): THREE.Vector3 | null => {
    const hd = operator.hand;
    if (!hd) return null;
    if (hd.kind === 'switch') return panel.switchHandle(0, hd.i)?.getWorldPosition(new THREE.Vector3()) ?? null;
    if (hd.kind === 'key') return panel.keyHandle(hd.id)?.getWorldPosition(new THREE.Vector3()) ?? null;
    return null;
  };
  let lastDoing = '';
  let lastSaid = 0;

  // ---- camera views ---------------------------------------------------------------------------------------------------
  const A = ALTAIR_AT;
  const front = A.z + CAB.d / 2;
  stage.addView('The Altair and its Teletype', { position: [0.05, 0.5, 0.82], target: [0.06, 0.1, -0.12] });
  stage.addView('The front panel', { position: [A.x, 0.17, front + 0.42], target: [A.x, 0.1, front] });
  stage.addView('The lights', { position: [A.x + 0.03, 0.16, front + 0.24], target: [A.x + 0.03, 0.13, front] });
  stage.addView('The switches', { position: [A.x + 0.01, 0.15, front + 0.23], target: [A.x + 0.01, 0.07, front] });
  const tapeW = tv.object.localToWorld(tv.spots.tape.clone());
  stage.addView('The tape reader', { position: [tapeW.x + 0.05, tapeW.y + 0.28, tapeW.z + 0.35], target: [tapeW.x, tapeW.y, tapeW.z] });
  const paperW = tv.object.localToWorld(tv.spots.paper.clone());
  stage.addView('The Teletype’s paper', { position: [paperW.x + 0.08, paperW.y + 0.2, paperW.z + 0.46], target: [paperW.x, paperW.y + 0.02, paperW.z] });
  stage.addView('Inside: the cards', { position: [A.x + 0.35, 0.5, A.z + 0.45], target: [A.x - 0.05, 0.08, A.z] });
  stage.addView('The memory, byte by byte', { position: [STRIP_AT.x, 0.2, STRIP_AT.z + 0.24], target: [STRIP_AT.x, 0.01, STRIP_AT.z] });
  stage.setView('The Altair and its Teletype', false);

  // ---- the HUD -----------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'Altair 8800 · 1975', corner: 'tr', className: 'j3-hud' });
  const rAddr = hud.readout(p, 'address · data (octal)', '');
  const rStat = hud.readout(p, 'status', '');
  const rCount = hud.readout(p, 'instructions', '0');
  const rOp = hud.readout(p, 'you', '');
  const rOut = hud.readout(p, 'Teletype', '');
  const row1 = h('div', { class: 'hud-row' });
  const row2 = h('div', { class: 'hud-row' });
  p.append(row1, row2);
  hud.button(row1, 'Toggle in the lights', () => model.toggleIn('lights'), { title: 'The person toggles the light show in by the switches (byte by byte, in octal), then RESET and RUN' });
  hud.button(row1, 'Toggle in HELLO', () => model.toggleIn('hello'), { title: 'The person toggles in a program that prints HELLO, then RESET and RUN' });
  const basicBtn = hud.button(row2, 'Load BASIC from tape', () => model.loadBasic(), { title: 'The bootstrap loader by the switches, the BASIC tape in the reader, RESET, RUN, the reader to START: ten rows a second' });
  const msgBtn = hud.button(row2, 'Print the message', () => (operator.busy ? operator.cancel() : model.adapter.carry?.()), { primary: true, title: 'With BASIC in: type PRINT "…". Without: the message’s codes by the switches behind a print program.' });
  const tip = h('div', { class: 'j3-tip' });
  p.append(tip);

  // ---- speed decides how much is written down ---------------------------------------------------------------------------
  // at a fast clock the 8080 runs up to 2 ms ahead between events; when the clock is slowed, the clock
  // catches up with it at once (or a slowed clock would take minutes to reach where the 8080 already is)
  let lastSpeed = ctx.clock.speed;
  const watch = (_dt: number) => {
    const sp = ctx.clock.speed;
    if (sp < lastSpeed && altair.runner.time > sim.now) sim.runUntil(altair.runner.time);
    lastSpeed = sp;
    model.setDetail(ctx.clock.running && sp > 0.001 ? 'quiet' : 'full');
  };

  // ---- Inside ---------------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    panel.setInside(inside);
    tv.setInside(inside);
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  return {
    frame(dt) {
      watch(dt);
      keys.frame();
      duty = altair.lampDuty();
      panel.update(dt, samplesFor);
      tv.update(dt);
      const a = altair.cpu.busAddr;
      strip.show(Math.max(0, a - 3), { from: a, to: a + 1 });
      if (operator.doing !== lastDoing) {
        lastDoing = operator.doing;
        const hd = operator.hand;
        fig.do(!hd ? 'idle' : hd.kind === 'listing' ? 'read' : hd.kind === 'teletype' ? 'type' : 'press');
        fig.reach(hd && (hd.kind === 'switch' || hd.kind === 'key') ? handOn : null, 'right');
        if (operator.doing && performance.now() - lastSaid > 900 && !/^A\d/.test(operator.doing)) {
          lastSaid = performance.now();
          fig.say(operator.doing, 1200);
        }
      }
      if (performance.now() - hudAt < 120) return;
      hudAt = performance.now();
      rAddr(`${oct(altair.cpu.busAddr, 6)} · ${oct(altair.cpu.busData)}`);
      rStat(altair.powered ? (altair.running ? 'running' : altair.cpu.halted ? 'HLT: halted (WAIT)' : 'stopped (WAIT)') : 'power off');
      rCount(altair.runner.count.toLocaleString('en-GB'));
      rOp(operator.doing || 'idle');
      const lines = tty.paperText().split('\n');
      rOut(lines[lines.length - 1].slice(-28) || lines[lines.length - 2]?.slice(-28) || '—');
      basicBtn.disabled = operator.busy;
      msgBtn.textContent = operator.busy ? 'Stop the person' : 'Print the message';
      tip.textContent = model.basicReady
        ? 'BENCH BASIC is in: type on your keyboard (the Teletype), e.g. PRINT "HELLO" and RETURN.'
        : altair.running
          ? 'Running. STOP (push the STOP/RUN switch up) to use the panel.'
          : 'Stopped. Set an address on the switches and push EXAMINE up; set a byte on the right eight and push DEPOSIT up (DEPOSIT NEXT: down).';
    },
    dispose() {
      keys.dispose();
      typist.dispose();
      panel.dispose();
      tv.dispose();
      strip.dispose();
    },
  };
}

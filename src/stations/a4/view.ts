/**
 * A4's bench: Paris on the left, Bordeaux on the right, one line between.
 *
 *   back:   Paris distributor ── poles of the line ── Bordeaux relay · Bordeaux distributor
 *   front:  clerks 4 3 2 · your keyboard · code card       printers 1 2 3 4 with their strips
 *
 * Your keyboard (sector 1) faces you: D F J K L are keys V IV I II III, or
 * click the keys. Hold the chord through the click of the cadence.
 */
import * as THREE from 'three';
import { MAP_D } from '../../parts/people';
import type { PersonFigureExt } from '../../parts/people';
import type { ViewContext, StationView } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { FLOW, mat } from '../../parts/materials';
import { buildDistributorView, type DistributorRing } from '../../parts/distributor/view';
import { buildRelayView } from '../../parts/relay/view';
import { buildPoleLine, WireRun, type V3 } from '../../parts/wire/view';
import { FieldLines } from '../../parts/relay/view';
import { BAUDOT } from '../../codes';
import { drawCodeCard } from './card';
import {
  cadenceSegment,
  CONTACT_FROM,
  CONTACT_TO,
  CORR_COLOR,
  CORR_MINUS,
  CORR_PLUS,
  KEY_NAMES,
  MOVABLE_FROM,
  roleOf,
  SECTOR_COLORS,
  SECTORS,
  SEGMENTS,
  SPARE_COLOR,
  UNITS,
} from './common';
import { buildKeyboardView, type KeyboardView } from './keyboard-view';
import type { BaudotModel } from './model';
import { buildPrinterView, type PrinterView } from './printer-view';

/** Keyboards from your end inward: yours (sector 1) nearest the middle. */
const KB_X = [-0.25, -0.53, -0.81, -1.09];
const KB_Z = 0.2;
const PR_X = [0.25, 0.53, 0.81, 1.09];
const PR_Z = 0.14;
const PARIS: V3 = [-0.62, 0, -0.3];
const BORDEAUX: V3 = [0.66, 0, -0.3];
const HOME_KEYS = ['j', 'k', 'l', 'f', 'd'];
const CAP_TEXT = ['I · J', 'II · K', 'III · L', 'IV · F', 'V · D'];

export function buildBaudotView(ctx: ViewContext, m: BaudotModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const root = stage.root;
  const offs: (() => void)[] = [];

  // ---- the distributors --------------------------------------------------------------------------
  const turn = (seg: number, a: number, b: number) => ({ from: (seg + a) / SEGMENTS, to: (seg + b) / SEGMENTS });
  const segColor = (k: number) => {
    const r = roleOf(k);
    return r.kind === 'key' ? SECTOR_COLORS[r.sector] : r.kind === 'correct' ? CORR_COLOR : SPARE_COLOR;
  };
  const parisRings: DistributorRing[] = [
    { radius: 0.104, width: 0.02, arcs: Array.from({ length: SEGMENTS }, (_, k) => ({ ...turn(k, 0, 1), color: segColor(k) })) },
    { radius: 0.076, width: 0.01 },
    { radius: 0.054, width: 0.008, arcs: Array.from({ length: SECTORS }, (_, s) => ({ ...turn(cadenceSegment(s), 0, 1), color: SECTOR_COLORS[s] })) },
  ];
  const bordeauxRings: DistributorRing[] = [
    {
      radius: 0.104,
      width: 0.02,
      arcs: [
        ...Array.from({ length: SECTORS * UNITS }, (_, k) => ({ ...turn(k, CONTACT_FROM, CONTACT_TO), color: segColor(k) })),
        { ...turn(CORR_MINUS, MOVABLE_FROM, 1), color: CORR_COLOR },
      ],
    },
    { radius: 0.076, width: 0.01 },
  ];
  const parisView = buildDistributorView(stage, m.paris, {
    name: 'paris-distributor',
    title: 'Paris distributor (correcting)',
    rings: parisRings,
    glow: (ring, arc, lit) => {
      if (ring === 1) return null;
      if (ring === 2) return { color: SECTOR_COLORS[arc], level: lit ? 1 : 0.12 };
      const r = roleOf(arc);
      const color = segColor(arc);
      if (!lit) return { color, level: 0.12 };
      // lit: bright for a positive current, dim for a negative one
      return { color, level: r.kind === 'spare' ? 0.3 : m.line.value > 0 ? 1 : 0.35 };
    },
  });
  parisView.object.position.set(...PARIS);
  root.add(parisView.object);
  const bordeauxView = buildDistributorView(stage, m.bordeaux, {
    name: 'bordeaux-distributor',
    title: 'Bordeaux distributor (corrected)',
    rings: bordeauxRings,
    corrector: true,
    glow: (ring, arc, lit) => {
      if (ring !== 0) return null;
      const color = arc < SECTORS * UNITS ? segColor(arc) : CORR_COLOR;
      if (!lit) return { color, level: 0.12 };
      return { color, level: m.relay.operated.value ? 1 : 0.35 };
    },
  });
  bordeauxView.object.position.set(...BORDEAUX);
  root.add(bordeauxView.object);

  // ---- the line on its poles, and Bordeaux's polarized relay ------------------------------------------
  const iLine = () => m.lineCurrent.value;
  const poles = buildPoleLine(stage, () => null, {
    from: [-0.34, 0, -0.56],
    to: [0.34, 0, -0.56],
    poles: 5,
    current: iLine,
    iRef: 0.015,
    label: 'the line: Paris – Bordeaux',
  });
  root.add(poles.object);
  const parisTerm = parisView.terminal.getWorldPosition(new THREE.Vector3());
  const lead1 = new WireRun({
    points: [[parisTerm.x, parisTerm.y, parisTerm.z], [parisTerm.x, 0.2, -0.5], [poles.start.x, poles.start.y, poles.start.z]],
    current: iLine,
    iRef: 0.015,
    smooth: true,
  });
  root.add(lead1.object);

  const relayView = buildRelayView(stage, m.relay, {
    name: 'relay',
    polar: true,
    title: 'Bordeaux relay',
    coilCircuit: 'the line',
    contactCircuit: 'the 10 V local battery',
    coilRef: 0.015,
    contactRef: 0.25,
    scale: 0.9,
  });
  relayView.object.position.set(0.3, 0, -0.5);
  relayView.object.rotation.y = -Math.PI / 2;
  root.add(relayView.object);
  const relayIn = relayView.posts.coilA.getWorldPosition(new THREE.Vector3());
  const lead2 = new WireRun({
    points: [[poles.end.x, poles.end.y, poles.end.z], [relayIn.x, 0.12, relayIn.z - 0.02], [relayIn.x, relayIn.y, relayIn.z]],
    current: iLine,
    iRef: 0.015,
    smooth: true,
  });
  root.add(lead2.object);
  const relayOut = relayView.posts.contactB.getWorldPosition(new THREE.Vector3());
  const bordeauxTerm = bordeauxView.terminal.getWorldPosition(new THREE.Vector3());
  const localI = () => (m.relay.operated.value ? 0.25 : 0);
  const lead3 = new WireRun({
    points: [[relayOut.x, relayOut.y, relayOut.z], [relayOut.x + 0.05, 0.1, relayOut.z], [bordeauxTerm.x, bordeauxTerm.y, bordeauxTerm.z]],
    current: localI,
    iRef: 0.25,
    color: FLOW.signal,
    smooth: true,
  });
  root.add(lead3.object);

  // ---- the keyboards and the clerks -------------------------------------------------------------------------
  const keyboards: KeyboardView[] = m.keyboards.map((kb, s) => {
    const v = buildKeyboardView(stage, kb, { name: s === 0 ? 'your-keyboard' : `keyboard-${s + 1}`, color: SECTOR_COLORS[s], labels: s === 0 ? CAP_TEXT : undefined });
    v.object.position.set(KB_X[s], 0, KB_Z);
    root.add(v.object);
    stage.label(v.object, s === 0 ? 'Your keyboard · sector 1' : `Clerk ${s + 1} · sector ${s + 1}`, { offset: [0, 0.085, -0.04], className: s === 0 ? 'a4-yours' : '' });
    return v;
  });
  keyboards[0].keys.forEach((key, u) =>
    stage.interact(key, {
      onDown: () => m.press(u, true),
      onUp: () => m.press(u, false),
    }),
  );
  HOME_KEYS.forEach((k, u) => {
    stage.keys.on(k, { down: (e) => !e.repeat && m.press(u, true), up: () => m.press(u, false) });
    stage.keys.on(k.toUpperCase(), { down: (e) => !e.repeat && m.press(u, true), up: () => m.press(u, false) });
  });
  const clerks: PersonFigureExt[] = [];
  for (let s = 1; s < SECTORS; s++) {
    const f = people.figure({ name: `clerk ${s + 1}`, role: 'seated clerk', position: [KB_X[s], 0, KB_Z + 0.2], label: false }) as PersonFigureExt;
    f.object.rotation.y = Math.PI;
    const kb = m.keyboards[s];
    f.do('type', { drive: () => Math.max(...kb.travel.map((t) => t.at())) });
    clerks.push(f);
  }

  // the code card beside your keyboard
  const CARD_W = 0.12;
  const CARD_H = 0.2;
  const CARD_TILT = 0.62; // back from upright
  const card = stage.surface({ width: CARD_W, height: CARD_H, pxPerMetre: 4200, name: 'code-card' });
  const cardGroup = new THREE.Group();
  cardGroup.name = 'code-card';
  cardGroup.position.set(-0.035, 0, 0.17);
  cardGroup.rotation.y = -0.28;
  const leaf = new THREE.Group();
  leaf.rotation.x = -CARD_TILT;
  card.mesh.position.set(0, CARD_H / 2, 0.002);
  const board = new THREE.Mesh(new THREE.BoxGeometry(CARD_W + 0.01, CARD_H + 0.01, 0.004), mat('walnut'));
  board.position.set(0, CARD_H / 2, 0);
  board.castShadow = true;
  leaf.add(board, card.mesh);
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.004, CARD_H * 0.62), mat('walnut'));
  strut.position.set(0, 0.05, -0.06);
  strut.rotation.x = 0.55;
  cardGroup.add(leaf, strut);
  root.add(cardGroup);
  stage.tagPart(cardGroup, 'five-unit-code', () => ({
    'your last chord': lastChordText(),
    'printer 1 is in': m.receivers[0].case,
  }));
  let cardLit: number | null = -1;
  const lastChordText = () => {
    const f = m.forms[0];
    const c = f.codes[f.codes.length - 1];
    return c ? `${c} (keys ${keysText(c)})` : 'none yet';
  };

  // ---- the printers at Bordeaux, and the Bordeaux clerk ------------------------------------------------------
  const printers: PrinterView[] = m.receivers.map((rx, s) => {
    const v = buildPrinterView(stage, rx, { name: s === 0 ? 'printer-1' : `printer-${s + 1}`, color: SECTOR_COLORS[s] });
    v.object.position.set(PR_X[s], 0, PR_Z);
    root.add(v.object);
    stage.label(v.object, `Printer ${s + 1}`, { offset: [0, 0.16, -0.05], className: s === 0 ? 'a4-yours' : '' });
    return v;
  });
  // field lines on the receiving magnets in the Inside lens
  const fields = m.magnets.map((mg, k) => {
    const s = Math.floor(k / UNITS);
    const u = k % UNITS;
    const f = new FieldLines(0.028, 0.0085, 'y', 2);
    f.object.position.set(PR_X[s] - 0.075 + u * 0.026, 0.11, PR_Z - 0.03);
    root.add(f.object);
    return { f, mg };
  });
  const bClerk = people.figure({ name: 'the Bordeaux clerk', role: 'clerk', position: [1.2, 0, 0.5] }) as PersonFigureExt;
  bClerk.object.rotation.y = Math.PI * 0.8;
  bClerk.do('idle');
  let journey: JourneyView | null = null;
  let journeyFor: number | null = null;

  // place labels
  const paris = new THREE.Object3D();
  paris.position.set(-0.7, 0.52, -0.3);
  root.add(paris);
  stage.label(paris, 'PARIS', { className: 'a4-place' });
  const bordeaux = new THREE.Object3D();
  bordeaux.position.set(0.7, 0.52, -0.3);
  root.add(bordeaux);
  stage.label(bordeaux, 'BORDEAUX', { className: 'a4-place' });

  // ---- cameras ---------------------------------------------------------------------------------------------
  stage.addView('The whole line', { position: [0, 1.05, 1.55], target: [0, 0.08, -0.05] });
  stage.addView('Your keyboard', { position: [-0.2, 0.36, 0.68], target: [-0.18, 0.03, 0.18] });
  stage.addView('Paris distributor', { position: [-0.62, 0.36, 0.3], target: [-0.62, 0.27, -0.27] });
  stage.addView('Bordeaux distributor', { position: [0.62, 0.36, 0.3], target: [0.64, 0.27, -0.27] });
  stage.addView('The printers', { position: [0.67, 0.42, 0.78], target: [0.67, 0.05, 0.18] });
  stage.addView('Bordeaux relay', { position: [0.42, 0.2, -0.22], target: [0.3, 0.05, -0.5] });
  stage.setView('The whole line', false);

  // ---- HUD ------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'Your keyboard · sector 1 of 4', corner: 'tl' });
  const setNext = hud.readout(p, 'Next letter', '');
  const setKeys = hud.readout(p, 'Keys down', '');
  const setPrinted = hud.readout(p, 'Printer 1', '');
  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11.5px;line-height:1.35;color:var(--panel-dim);margin:4px 0 8px;max-width:300px;white-space:normal;';
  hint.textContent = 'Keys V IV · I II III are D F · J K L. Strike the chord on the click and hold it through the beat.';
  p.append(hint);
  const autoBtn = hud.button(p, 'Let your clerk send it', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { primary: true });
  const q = hud.panel({ title: 'The line', corner: 'tr' });
  const setSpeed = hud.readout(q, 'Distributors', '');
  const setLead = hud.readout(q, 'Bordeaux ahead', '');
  const setRate = hud.readout(q, 'On the line', '');

  // ---- Inside / Use -------------------------------------------------------------------------------------------
  const setInside = (on: boolean) => {
    parisView.setInside(on);
    bordeauxView.setInside(on);
    relayView.setInside(on);
    poles.setInside(on);
    lead1.setInside(on);
    lead2.setInside(on);
    lead3.setInside(on);
    for (const k of keyboards) k.setInside(on);
    for (const pr of printers) pr.setInside(on);
    for (const { f } of fields) f.setInside(on);
  };
  offs.push(stage.onMode((mode) => setInside(mode === 'inside')));
  setInside(stage.mode === 'inside');

  // ---- sound: your cadence, your printer ------------------------------------------------------------------------
  let beatHeard = m.keyboards[0].beats;
  let printHeard = m.receivers[0].prints;
  let lastSim = sim.now;

  return {
    frame(dt) {
      const rate = dt > 0 ? (sim.now - lastSim) / (dt * 1e6) : 0;
      lastSim = sim.now;
      parisView.update();
      bordeauxView.update();
      relayView.update();
      const anim = Math.min(dt, 0.1);
      poles.step(anim);
      relayView.step(anim);
      lead1.update(anim);
      lead2.update(anim);
      lead3.update(anim);
      for (const k of keyboards) k.update();
      const farAngle = m.bordeaux.angle();
      for (const pr of printers) pr.update(farAngle);
      for (const { f, mg } of fields) f.set(mg.strength());

      // the code card lights your last chord
      const f0 = m.forms[0];
      const lastCode = f0.codes[f0.codes.length - 1];
      const lit = lastCode ? parseInt([...lastCode].reverse().join(''), 2) : null;
      if (lit !== cardLit) {
        cardLit = lit;
        drawCodeCard(card, lit, SECTOR_COLORS[0]);
      }

      // the Bordeaux clerk and the messenger boy
      const d = m.delivery;
      bClerk.do(d.phase === 'gumming' ? 'write' : 'idle');
      if (d.phase === 'with the boy' || d.phase === 'delivered') {
        if (journeyFor !== d.boyDeparts && d.boyDeparts !== null && d.boyArrives !== null) {
          journey?.dispose();
          journey = people.journey({ from: 'Bordeaux telegraph office', to: 'your friend’s door', km: 1.2, by: 'messenger-boy', departsAt: d.boyDeparts, arrivesAt: d.boyArrives, position: [0.68, 0, 0.62 - MAP_D / 2] });
          journeyFor = d.boyDeparts;
        }
      } else if (journey) {
        journey.dispose();
        journey = null;
        journeyFor = null;
      }

      // sounds, only near real speed
      const kb0 = m.keyboards[0];
      if (kb0.beats !== beatHeard) {
        beatHeard = kb0.beats;
        if (rate > 0 && rate <= 2) audio.play('tick', { volume: 0.25 });
      }
      if (m.receivers[0].prints !== printHeard) {
        printHeard = m.receivers[0].prints;
        if (rate > 0 && rate <= 2) audio.play('typebar', { volume: 0.3 });
      }

      // HUD
      const next = f0.peek();
      setNext(next ? `${next.text === '' ? (next.combination === BAUDOT.ltrs ? 'letter blank' : 'figure blank') : next.text === ' ' ? 'space (blank)' : next.text.toUpperCase()} · keys ${keysOfComb(next.combination)}` : m.forms[0].finishedAt !== null ? 'all sent' : '—');
      setKeys(keysOfComb(kb0.chord()) || 'none');
      setPrinted(m.receivers[0].printed.slice(-18) || '—');
      autoBtn.textContent = m.autoRunning ? 'Stop your clerk' : 'Let your clerk send it';
      setSpeed(`${m.paris.rpm.toFixed(0)} / ${m.bordeaux.rpm.toFixed(2)} turns a minute`);
      const l = m.lead();
      setLead(`${l >= 0 ? '+' : '−'}${Math.abs(l).toFixed(2)} units${m.inStep ? ' · in step' : ' · OUT OF STEP'}`);
      setRate(`${Math.round(m.paris.baud)} baud · ${SECTORS} × ${Math.round(m.paris.rpm)} letters a minute`);
    },
    dispose() {
      for (const off of offs) off();
      parisView.dispose();
      bordeauxView.dispose();
      relayView.dispose();
      poles.dispose();
      lead1.dispose();
      lead2.dispose();
      lead3.dispose();
      for (const k of keyboards) k.dispose();
      for (const pr of printers) pr.dispose();
      for (const { f } of fields) f.dispose();
      journey?.dispose();
    },
  };
}

/** 'I III V' for a combination; '' for none. */
function keysOfComb(c: number): string {
  return KEY_NAMES.filter((_, i) => (c >> i) & 1).join(' ');
}
function keysText(unitStr: string): string {
  return KEY_NAMES.filter((_, i) => unitStr[i] === '1').join(' ');
}

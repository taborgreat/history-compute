/**
 * A7's bench: your Teletype Model 33 (the terminal system's 3D machine) in
 * front; at the back right the computer it is wired to, with its echo switch
 * and a row of lamps showing the last character it read; the current-loop
 * cable between them (Inside: the current in each loop). You sit at the keys;
 * your friend waits at the computer.
 *
 * Keys: type on your own keyboard (capitals only; Enter is RETURN then LINE
 * FEED, ↓ a LINE FEED alone, Esc ALT MODE, Backspace RUB OUT).
 */
import * as THREE from 'three';
import { tapeRow8 } from '../../codes/ascii';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { WireRun } from '../../parts/wire/view';
import { model33Name } from '../../systems/terminal';
import { bindModel33Keys, buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import type { A7Model } from './model';

defineMaterial('a7-cabinet', { color: 0x6b7d8c, metalness: 0.25, roughness: 0.5 });
defineMaterial('a7-panel', { color: 0x23272c, metalness: 0.3, roughness: 0.45 });

const M33 = new THREE.Vector3(-0.1, 0, 0.12);
const COMPUTER = new THREE.Vector3(-0.78, 0, -0.42);

export function buildA7View(ctx: ViewContext, model: A7Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const tty = model.tty;
  const root = new THREE.Group();
  root.name = 'a7 bench';
  stage.root.add(root);
  const offs: (() => void)[] = [];

  // ---- your Model 33 ---------------------------------------------------------------------------------------------
  const loadLast = () => {
    const t = tty.tapes[tty.tapes.length - 1];
    if (tty.readerRunning) return hud.toast('The reader is sending. Push its lever to STOP first.');
    if (t && tty.reader?.tape !== t) {
      model.loadTape(t);
      hud.toast('The tape is threaded into the reader. Push the lever to START to send it.');
    } else if (tty.tape && tty.tape.length) {
      model.loadPunchedTape();
      hud.toast('Torn off the punch and threaded into the reader. Push the lever to START to send it.');
    } else hud.toast('No punched tape yet: on LOCAL, press the punch’s ON button and type.');
  };
  const v = buildModel33View({ stage, audio }, tty, {
    name: 'model 33',
    onReaderClick: loadLast,
    onRelease: () => {
      const t = tty.tearOffTape();
      hud.toast(t ? `Torn off: ${t.length} rows. Click the reader’s clear lid to thread it in.` : 'Nothing punched yet.');
    },
  });
  v.object.position.copy(M33);
  root.add(v.object);
  stage.label(v.object, 'Teletype Model 33', { offset: [0, 0.5, -0.2] });

  // ---- the computer ------------------------------------------------------------------------------------------------
  const comp = new THREE.Group();
  comp.name = 'computer';
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.44, 0.17), mat('a7-cabinet'));
  cab.position.y = 0.22;
  cab.castShadow = true;
  cab.receiveShadow = true;
  comp.add(cab);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.12, 0.006), mat('a7-panel'));
  panel.position.set(0, 0.33, 0.087);
  comp.add(panel);
  const lampOff = new THREE.MeshStandardMaterial({ color: 0x5a4a2a, roughness: 0.4 });
  const lampOn = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: new THREE.Color(0xffb347), emissiveIntensity: 1.6, roughness: 0.4 });
  const greenOn = new THREE.MeshStandardMaterial({ color: 0x9be89e, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 1.4, roughness: 0.4 });
  const lamps: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 12, 8), lampOff);
    l.position.set(0.07 - i * 0.02, 0.35, 0.092);
    lamps.push(l);
    comp.add(l);
  }
  const onLine = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 12, 8), lampOff);
  onLine.position.set(-0.07, 0.305, 0.092);
  comp.add(onLine);
  // the ECHO switch: a toggle lever on the panel
  const sw = new THREE.Group();
  sw.name = 'echo switch';
  const swBase = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 12), mat('nickel'));
  swBase.rotation.x = Math.PI / 2;
  const swLever = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.022, 8), mat('nickel'));
  swLever.position.set(0, 0, 0.011);
  swLever.rotation.x = Math.PI / 2;
  const swArm = new THREE.Group();
  swArm.add(swLever);
  sw.add(swBase, swArm);
  sw.position.set(0.05, 0.3, 0.092);
  comp.add(sw);
  stage.interact(sw, { cursor: 'pointer', onClick: () => (model.echo = !model.echo) });
  // a pair of tape reels (the computer's own storage), for the look of the room
  for (const dx of [-0.05, 0.05]) {
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 28), mat('a7-panel'));
    reel.rotation.x = Math.PI / 2;
    reel.position.set(dx, 0.17, 0.09);
    comp.add(reel);
  }
  comp.position.copy(COMPUTER);
  root.add(comp);
  stage.label(comp, 'The computer (an echo program)', { offset: [0, 0.52, 0] });
  const echoLabel = stage.label(sw, 'ECHO', { offset: [0, 0.03, 0.01], className: 'small' });
  stage.tagPart(comp, 'teletype-33', () => ({
    'on the line': model.lineUp ? 'yes' : 'not yet',
    echo: model.echo ? 'on: each character sent straight back' : 'off',
    'last character read': model.computer.chars.length ? model33Name(model.computer.chars[model.computer.chars.length - 1].code) : '—',
    'read so far': model.computer.text.slice(-40) || '—',
  }), { name: 'The computer', rule: 'A small computer at the far end of the line, running a loop of a few instructions: wait for a character from the line, read it, and (with echo on) send it straight back. The Model 33 prints only what comes back.' });

  // ---- the current-loop cable: send loop and receive loop ----------------------------------------------------------------
  const from = M33.clone().add(new THREE.Vector3(-0.12, 0.012, -0.27));
  const to = COMPUTER.clone().add(new THREE.Vector3(0.115, 0.03, 0));
  const mid = (dz: number): [number, number, number][] => [
    [from.x, from.y, from.z + dz],
    [from.x - 0.06, from.y, from.z + dz - 0.06],
    [to.x + 0.08, to.y - 0.018, to.z + dz],
    [to.x, to.y, to.z + dz],
  ];
  const onLineNow = () => tty.mode === 'line' && model.lineUp;
  const sendLoop = new WireRun({ points: mid(-0.008), current: () => (onLineNow() && tty.line.toHost.value ? 0.02 : 0), iRef: 0.02, radius: 0.0017, smooth: true });
  const recvLoop = new WireRun({ points: mid(0.008), current: () => (onLineNow() && tty.line.toTerminal.value ? -0.02 : 0), iRef: 0.02, radius: 0.0017, smooth: true, color: FLOW.mark });
  root.add(sendLoop.object, recvLoop.object);
  stage.tagPart(sendLoop.object, 'teletype-33', () => ({ 'send loop': tty.line.toHost.value ? 'mark: 20 mA' : 'space: no current', 'receive loop': tty.line.toTerminal.value ? 'mark: 20 mA' : 'space: no current' }), {
    name: 'The current loop',
    rule: 'Two loops of wire between the Model 33 and the computer, one each way. Current flowing (about 20 mA) is mark; no current is space. The line rests at mark; each character begins with a start unit of space.',
  });

  // ---- the people -----------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'seated', position: [M33.x + 0.03, 0, M33.z + 0.42], scale: 1.35 }) as PersonFigureExt;
  you.face(Math.PI, 0);
  you.do('type', { drive: () => (tty.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
  const friend = people.figure({ name: 'your friend', role: 'operator', position: [COMPUTER.x - 0.05, 0, COMPUTER.z + 0.26], scale: 1.35 }) as PersonFigureExt;
  friend.face(Math.PI * 0.92, 0);
  friend.do('idle');

  // ---- your keyboard types on it ----------------------------------------------------------------------------------------
  const keys = bindModel33Keys(stage, sim, tty, model.typist);

  // ---- HUD ---------------------------------------------------------------------------------------------------------------
  const asr = tty.set === 'ASR';
  const panelEl = hud.panel({ title: 'Teletype Model 33 · 110 baud · 10 characters a second', corner: 'tr' });
  const setSwitch = hud.readout(panelEl, 'Line switch', '');
  const setComp = hud.readout(panelEl, 'The computer', '');
  const setKeys = hud.readout(panelEl, 'Keys waiting', '');
  const setTape = asr ? hud.readout(panelEl, 'Tape', '') : null;
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  const rowC = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB, rowC);
  const modeBtn = hud.button(rowA, 'LOCAL', () => tty.setMode(tty.mode === 'line' ? 'local' : 'line'), { title: 'The line switch: LINE (to the computer) or LOCAL (off the line, to prepare a tape)' });
  const echoBtn = hud.button(rowA, 'Echo off', () => (model.echo = !model.echo), { title: 'The computer’s echo: with it off, what you type doesn’t print' });
  const dupBtn = hud.button(rowA, 'Local copy', () => tty.setDuplex(tty.duplex === 'full' ? 'half' : 'full'), { title: 'Half duplex: what you type prints as it goes (and twice, if the computer echoes)' });
  let punchBtn: HTMLButtonElement | null = null;
  let readBtn: HTMLButtonElement | null = null;
  if (asr) {
    punchBtn = hud.button(rowB, 'Punch ON', () => tty.setPunch(!tty.punchOn), { title: 'The punch’s ON and OFF buttons' });
    hud.button(rowB, 'Tear off → reader', loadLast, { title: 'REL.: tear the punched tape off and thread it into the reader' });
    readBtn = hud.button(rowB, 'START', () => tty.setReaderLever(tty.readerLever === 'start' ? 'stop' : 'start'), { title: 'The reader’s lever: START sends the tape at the line’s full speed' });
  }
  const autoBtn = hud.button(rowC, 'Send it for me', () => (model.operatorBusy ? model.stopOperator() : model.adapter.carry?.()), {
    primary: true,
    title: asr ? 'An operator punches the message offline, then sends the tape when the line is up' : 'An operator types the rest of the message',
  });
  let tapeBox: HTMLElement | null = null;
  if (asr) {
    const tp = hud.panel({ title: 'The tape, read by eye (hole = 1; channel 8 is the parity bit)', corner: 'bl' });
    tapeBox = h('pre', { class: 'mono', style: 'margin:0; font-size:12px; line-height:1.25; color:#1a1712; background:#ece2bd; padding:6px 10px; border-radius:3px; min-width:220px; min-height:110px;' });
    tp.append(tapeBox);
  }
  let wasUp = model.lineUp;

  // ---- camera views ------------------------------------------------------------------------------------------------------
  const W = (p: THREE.Vector3): [number, number, number] => [p.x + M33.x, p.y + M33.y, p.z + M33.z];
  stage.addView('The bench', { position: [0.35, 0.95, 1.3], target: [-0.3, 0.12, -0.15] });
  stage.addView('The Model 33', { position: [M33.x + 0.55, 0.84, M33.z + 0.86], target: [M33.x - 0.16, 0.13, M33.z - 0.14] });
  // from beside the operator's right shoulder, so the figure doesn't stand in the way
  stage.addView('The keyboard', { position: [M33.x + 0.24, 0.42, M33.z + 0.36], target: W(v.spots.keyboard) });
  stage.addView('The paper', { position: [M33.x - 0.02, 0.4, M33.z + 0.03], target: [M33.x - 0.02, 0.235, M33.z - 0.2] });
  if (asr) stage.addView('The tape unit', { position: [M33.x - 0.22, 0.5, M33.z + 0.42], target: [M33.x - 0.31, 0.12, M33.z - 0.03] });
  stage.addView('Inside: the typing unit', { position: [M33.x + 0.06, 0.5, M33.z + 0.3], target: [M33.x, 0.1, M33.z - 0.1] });
  stage.addView('The computer', { position: [COMPUTER.x + 0.3, 0.45, COMPUTER.z + 0.62], target: [COMPUTER.x, 0.22, COMPUTER.z] });
  stage.setView('The Model 33', false);

  // ---- Inside ------------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    v.setInside(inside);
    sendLoop.setInside(inside);
    recvLoop.setInside(inside);
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  let lastNow = -1;
  let tapeKey = 'not drawn yet';
  return {
    frame(dt) {
      keys.frame();
      v.update(dt);
      sendLoop.update(dt);
      recvLoop.update(dt);
      // the computer's lamps: the last character it read (b8 … b1), and ON LINE
      const last = model.computer.chars[model.computer.chars.length - 1];
      const fresh = last && sim.now - last.t < 600_000;
      lamps.forEach((l, i) => (l.material = fresh && ((last.byte >> (7 - i)) & 1) === 1 ? lampOn : lampOff));
      onLine.material = model.lineUp ? greenOn : lampOff;
      swArm.rotation.x = model.echo ? -0.5 : 0.5;
      echoLabel.set(model.echo ? 'ECHO on' : 'ECHO off');
      if (model.computer.text.length && friend) friend.do(sim.now - (last?.t ?? 0) < 4e6 ? 'read' : 'idle');
      if (model.lineUp && !wasUp) hud.toast('The computer is on the line. Switch to LINE and send your tape.', 4000);
      wasUp = model.lineUp;

      if (sim.now === lastNow && performance.now() - hudAt < 250) return;
      lastNow = sim.now;
      hudAt = performance.now();
      setSwitch(tty.mode === 'line' ? `LINE · ${tty.duplex === 'full' ? 'full duplex' : 'half duplex (local copy)'}` : tty.mode === 'local' ? 'LOCAL (off the line)' : 'OFF');
      const tod = sim.timeOfDay();
      setComp(
        model.lineUp
          ? `on the line, echo ${model.echo ? 'on' : 'off'} · read ${model.computer.chars.length}`
          : `not connected yet${model.lineUpAt !== null && tod !== null ? ` (it is ${formatTimeOfDay(tod)}; the line comes up at ${formatTimeOfDay(sim.timeOfDay(model.lineUpAt)!)})` : ''}`,
      );
      setKeys(model.typist.waiting ? `${model.typist.waiting} (the keys lock while a character goes out)` : 'none');
      modeBtn.textContent = tty.mode === 'line' ? 'LOCAL' : 'LINE';
      echoBtn.textContent = model.echo ? 'Echo off' : 'Echo on';
      dupBtn.textContent = tty.duplex === 'full' ? 'Local copy' : 'Full duplex';
      autoBtn.textContent = model.operatorBusy ? 'Stop' : 'Send it for me';
      if (asr && setTape && punchBtn && readBtn) {
        const r = tty.reader!;
        setTape(`punch ${tty.punchOn ? 'ON' : 'OFF'} · ${tty.tape?.length ?? 0} rows${r.tape ? ` · reader ${tty.readerLever.toUpperCase()}${tty.readerRunning ? `, row ${r.position + 1} of ${r.tape.length}` : r.position >= r.tape.length ? ', tape out' : ''}` : ''}`);
        punchBtn.textContent = tty.punchOn ? 'Punch OFF' : 'Punch ON';
        readBtn.textContent = tty.readerLever === 'start' ? 'Reader STOP' : 'Reader START';
      }
      if (tapeBox) {
        // the tape in the punch while it has rows; after it is torn off, the tape in the reader (the rows by the pins)
        const r = tty.reader!;
        const inPunch = tty.tape && tty.tape.length ? tty.tape : null;
        const t = inPunch ?? r.tape ?? tty.tapes[tty.tapes.length - 1] ?? null;
        const at = inPunch ? (t ? t.length : 0) : Math.min(t?.length ?? 0, r.position + 4);
        const key = t ? `${t.version}|${t.length}|${at}|${inPunch ? 'p' : 'r'}` : '';
        if (key !== tapeKey) {
          tapeKey = key;
          const rows: string[] = [];
          if (t) {
            rows.push(inPunch ? 'in the punch (newest row last):' : r.tape === t ? `in the reader (row ${Math.min(r.position + 1, t.length)} of ${t.length}):` : 'torn off:');
            for (let i = Math.max(0, at - 8); i < at; i++) {
              const b = t.row(i);
              const here = !inPunch && r.tape === t && i === r.position ? ' ◀' : '';
              rows.push(`${tapeRow8(b, { hole: '●', blank: '·', feed: '•' })}   ${b === 0 ? '(blank)' : (b & 0x7f) === 0x7f ? 'RUB OUT' : model33Name(b)}${here}`);
            }
          }
          tapeBox.textContent = rows.length ? rows.join('\n') : '(nothing punched yet)';
        }
      }
    },
    dispose() {
      for (const off of offs) off();
      keys.dispose();
      v.dispose();
      sendLoop.dispose();
      recvLoop.dispose();
      lampOff.dispose();
      lampOn.dispose();
      greenOn.dispose();
    },
  };
}

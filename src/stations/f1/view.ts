/**
 * F1's bench: the PDP-8 table model at the back right with its console (the
 * front-panel part), its Teletype Model 33 ASR at the front left, and the
 * operator at the console. Click the switches to set a word, LOAD ADD to put
 * it in the PC, lift DEP to store it, START to run; your keyboard types on the
 * Teletype (for a program that reads it). Click the Teletype's reader to
 * thread a tape (the coding sheet's program, punched in RIM format).
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonFigureExt } from '../../parts/people';
import { oct, STATE_NAMES } from '../../systems/cpu/machines/pdp8';
import { HI } from '../../systems/cpu/machines/pdp8-programs';
import { pdp8DetailFor } from '../../systems/cpu/machines/pdp8-rig';
import { buildPdp8View, PDP8_SIZE } from '../../systems/cpu/machines/pdp8-view';
import { model33Name } from '../../systems/terminal';
import { Typist } from '../../systems/terminal/typist';
import { bindModel33Keys, buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import type { F1Model } from './model';
import './f1.css';

export const PDP8_AT = new THREE.Vector3(0.3, 0, -0.32);
export const TTY_AT = new THREE.Vector3(-0.45, 0, 0.1);

export function buildF1View(ctx: ViewContext, model: F1Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { rig, m, tty, operator } = model;
  const root = new THREE.Group();
  root.name = 'f1 bench';
  stage.root.add(root);

  // ---- the PDP-8 -----------------------------------------------------------------------------------------------
  const pdp = buildPdp8View({ stage, audio, sim }, rig);
  pdp.object.position.copy(PDP8_AT);
  root.add(pdp.object);
  stage.label(pdp.object, 'DEC PDP-8 (1965) · table model, full size', { offset: [0, PDP8_SIZE.height + 0.05, 0] });

  // ---- the Teletype ----------------------------------------------------------------------------------------------
  const threadSomething = () => {
    if (tty.readerRunning) return hud.toast('The reader is sending: its lever to STOP first.');
    const punched = tty.tape && tty.tape.length ? tty.tearOffTape() : null;
    const tape = punched ?? model.rimTapeOf(model.program);
    model.threadTape(tape);
    hud.toast(punched ? 'The punched tape is torn off and threaded into the reader.' : `The operator threads “${tape.label}” into the reader (lever FREE, tape in, lever STOP).`, 4000);
  };
  const tv = buildModel33View({ stage, audio }, tty, { name: 'teletype', volume: 0.6, onReaderClick: threadSomething });
  tv.object.position.copy(TTY_AT);
  tv.object.rotation.y = 0.32;
  root.add(tv.object);
  stage.label(tv.object, 'Teletype Model 33 ASR', { offset: [0, 0.5, -0.2] });
  const typist = new Typist(sim, tty, { cps: 10 });
  const keys = bindModel33Keys(stage, sim, tty, typist);

  // ---- the operator ---------------------------------------------------------------------------------------------
  // a figurine beside the full-size machine (it says what it does), so it never stands between you and the lamps
  const fig = people.figure({ name: 'the operator', role: 'operator', position: [PDP8_AT.x - 0.36, 0, PDP8_AT.z + 0.36], scale: 1.35 }) as PersonFigureExt;
  fig.face(2.3, 0);
  let lastDoing = '';
  let lastSaid = 0;
  const ttyWorld = (local: THREE.Vector3) => tv.object.localToWorld(local.clone());

  // ---- camera views -----------------------------------------------------------------------------------------------
  const P = PDP8_AT;
  const consoleZ = P.z + PDP8_SIZE.depth / 2;
  stage.addView('The PDP-8 and its Teletype', { position: [0.02, 0.72, 1.2], target: [0.02, 0.24, -0.16] });
  stage.addView('The console', { position: [P.x, 0.2, consoleZ + 0.5], target: [P.x, 0.15, consoleZ] });
  stage.addView('The switches and keys', { position: [P.x + 0.04, 0.2, consoleZ + 0.24], target: [P.x + 0.04, 0.09, consoleZ] });
  stage.addView('The lamps', { position: [P.x, 0.26, consoleZ + 0.26], target: [P.x, 0.2, consoleZ] });
  const tapeW = ttyWorld(tv.spots.tape);
  stage.addView('The tape reader', { position: [tapeW.x + 0.05, tapeW.y + 0.3, tapeW.z + 0.35], target: [tapeW.x, tapeW.y, tapeW.z] });
  const paperW = ttyWorld(tv.spots.paper);
  stage.addView('The Teletype’s paper', { position: [paperW.x + 0.05, paperW.y + 0.18, paperW.z + 0.32], target: [paperW.x, paperW.y, paperW.z] });
  stage.addView('Inside: core and logic', { position: [P.x + 0.6, 0.65, P.z + 0.75], target: [P.x, 0.3, P.z] });
  stage.setView('The PDP-8 and its Teletype', false);

  // ---- the HUD ----------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'PDP-8 · 1965', corner: 'tr', className: 'f1-hud' });
  const rRegs = hud.readout(p, 'PC · AC · L', '');
  const rMem = hud.readout(p, 'MA · MB', '');
  const rCycle = hud.readout(p, 'now', '');
  const rCount = hud.readout(p, 'instructions', '0');
  const rOp = hud.readout(p, 'operator', '');
  const rOut = hud.readout(p, 'Teletype printed', '');
  const row = h('div', { class: 'hud-row' });
  p.append(row);
  const carryBtn = hud.button(row, 'Print the message (the operator)', () => (operator.busy ? operator.cancel() : model.adapter.carry?.()), { primary: true, title: 'The operator toggles a print program and the message’s codes in by the switches, then starts it' });
  hud.button(row, 'Load it from tape', () => {
    const prog = model.program.id === 'rim' ? HI : model.program;
    model.loadWithRim(model.rimTapeOf(prog), () => model.runAt(0o200));
  }, { title: 'The operator toggles in the RIM loader (if it isn’t in core), threads the coding sheet’s program on RIM tape, runs the loader, then starts the program at 0200' });
  const tipText = h('div', { class: 'f1-tip-text' });
  p.append(tipText);
  const tip = hud.panel({ corner: 'bl', className: 'f1-tip' });
  const tapeBox = h('pre', { class: 'f1-tape mono' });
  tip.append(tapeBox);

  // ---- the speed decides how much is traced --------------------------------------------------------------------------------
  let lastSim = sim.now;
  let rate = 1e6;
  const watch = (dt: number) => {
    const adv = sim.now - lastSim;
    lastSim = sim.now;
    if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
    model.setDetail(ctx.clock.running ? pdp8DetailFor(rate) : 'full', rate);
  };

  // ---- Inside -----------------------------------------------------------------------------------------------------------
  const applyMode = (mode: 'use' | 'inside') => {
    const inside = mode === 'inside';
    pdp.setInside(inside);
    tv.setInside(inside);
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  let tapeKey = 'not drawn yet';
  return {
    frame(dt) {
      watch(dt);
      keys.frame();
      pdp.update(dt);
      tv.update(dt);
      if (operator.doing !== lastDoing) {
        lastDoing = operator.doing;
        const hnd = operator.hand;
        fig.do(!hnd ? 'idle' : hnd.kind === 'sheet' ? 'read' : 'press');
        // speech bubbles at most every 0.7 s of wall time (a word goes in at several actions a second when fast)
        if (operator.doing && performance.now() - lastSaid > 700 && !operator.doing.startsWith('switch')) {
          lastSaid = performance.now();
          fig.say(operator.doing, 1100);
        }
      }
      if (performance.now() - hudAt < 120) return;
      hudAt = performance.now();
      rRegs(`${oct(m.PC)} · ${oct(m.AC)} · ${m.L}`);
      rMem(`${oct(m.MA)} · ${oct(m.MB)}`);
      const c = rig.runner.current;
      rCycle(c ? `${STATE_NAMES[m.state]}: ${c.preview.decoded.text}` : m.run ? 'running' : `${m.haltReason === 'not started' ? 'not started' : `stopped${m.haltReason ? ` (${m.haltReason})` : ''}`} · next ${STATE_NAMES[m.state]} at ${oct(m.PC)}`);
      rCount(`${m.instructions.toLocaleString('en-GB')} (${m.cycles.toLocaleString('en-GB')} cycles)`);
      rOp(operator.doing || 'idle');
      const lines = rig.printedText().split('\n');
      rOut(lines[lines.length - 1].slice(-30) || '—');
      carryBtn.textContent = operator.busy ? 'Stop the operator' : 'Print the message (the operator)';
      tipText.textContent = m.run
        ? 'Running. STOP stops it at the end of the cycle; SING STEP or SING INST up makes CONT go a cycle or an instruction at a time.'
        : `Switches: ${oct(m.switches)}. Click a switch to flip it; LOAD ADD puts the switches in the PC; lift DEP to store them at the PC; START runs from the PC.`;
      // the tape in the reader, read by eye (the rows by the pins)
      const r = tty.reader;
      const t = r?.tape ?? null;
      const key = t ? `${t.version}|${r!.position}` : '';
      if (key !== tapeKey) {
        tapeKey = key;
        tip.style.display = t ? '' : 'none';
        if (!t || !r) tapeBox.textContent = '';
        else {
          const rows: string[] = [`the reader: row ${Math.min(r.position + 1, t.length)} of ${t.length} (${tty.readerLever.toUpperCase()})`];
          for (let i = Math.max(0, r.position - 3); i < Math.min(t.length, r.position + 4); i++) {
            const b = t.row(i);
            rows.push(`${t.rowText(i, { hole: '●', blank: '·', feed: '•' })}  ${oct(b, 3)}${b === 0o200 ? ' leader' : (b & 0o100) && !(b & 0o200) ? ' address' : ''}${i === r.position ? ' ◀' : ''}${b >= 0o240 && b < 0o340 ? ` ${model33Name(b & 0x7f)}` : ''}`);
          }
          tapeBox.textContent = rows.join('\n');
        }
      }
    },
    dispose() {
      keys.dispose();
      typist.dispose();
      pdp.dispose();
      tv.dispose();
    },
  };
}

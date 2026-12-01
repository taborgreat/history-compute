/**
 * F2 v2's bench: F1's PDP-8 and its Teletype at the back, and in front the
 * programmer's desk: the source on a coding form on the left, the listing
 * and the symbol table on the right (as the assembler last made them). The
 * Teletype punches the source, reads it twice, punches the binary and types
 * the symbol table and the listing; the binary goes back in through its
 * reader under the RIM loader, and the program runs.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { CanvasSurface } from '../../bench/stage';
import { mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { formatSymbolTable } from '../../systems/cpu/machines/pal';
import { oct, STATE_NAMES } from '../../systems/cpu/machines/pdp8';
import { pdp8DetailFor } from '../../systems/cpu/machines/pdp8-rig';
import { buildPdp8View, PDP8_SIZE } from '../../systems/cpu/machines/pdp8-view';
import { bindModel33Keys, buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import type { PalStation } from './model';

const PDP8_AT = new THREE.Vector3(0.42, 0, -0.38);
const TTY_AT = new THREE.Vector3(-0.3, 0, -0.18);
const DESK_AT = new THREE.Vector3(-0.15, 0, 0.36);

/** A sheet of paper lying on the desk, tilted up a little, with typed text. */
function sheet(ctx: ViewContext, w: number, hgt: number, name: string): { mesh: THREE.Mesh; surface: CanvasSurface } {
  const surface = ctx.stage.surface({ width: w, height: hgt, pxPerMetre: 3400, name });
  surface.mesh.rotation.x = -Math.PI / 2 + 0.78;
  surface.mesh.castShadow = false;
  return { mesh: surface.mesh, surface };
}

function drawLines(s: CanvasSurface, title: string, lines: { text: string; mark?: 'pc' | 'error' | 'dim' }[], ruled = false, rows = 28, cols = 40): void {
  const { ctx, canvas } = s;
  ctx.fillStyle = '#f3eddc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // the typing sized to the sheet: `rows` lines of `cols` characters
  const lh = Math.floor(canvas.height / (rows + 1.5));
  const fs = Math.min(Math.round(lh * 0.85), Math.floor(canvas.width / (cols * 0.62)));
  if (ruled) {
    ctx.strokeStyle = 'rgba(80,120,170,0.25)';
    ctx.lineWidth = 1;
    for (let y = lh * 1.6; y < canvas.height; y += lh) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#5b4a35';
  ctx.font = `bold ${fs}px Helvetica, Arial, sans-serif`;
  ctx.fillText(title, fs * 0.5, lh);
  ctx.font = `${fs}px "Courier New", Courier, monospace`;
  const max = rows - 1;
  lines.slice(0, max).forEach((l, i) => {
    const y = lh * 2.2 + i * lh;
    if (l.mark === 'pc') {
      ctx.fillStyle = 'rgba(255,179,71,0.35)';
      ctx.fillRect(fs * 0.25, y - lh * 0.8, canvas.width - fs * 0.5, lh);
    }
    ctx.fillStyle = l.mark === 'error' ? '#b3261e' : l.mark === 'dim' ? '#8a7f6a' : '#1d1a16';
    ctx.fillText(l.text.slice(0, cols), fs * 0.5, y);
  });
  s.update();
}

export function buildPalView(ctx: ViewContext, model: PalStation): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { rig, m, tty, operator } = model;
  const root = new THREE.Group();
  root.name = 'f2 bench';
  stage.root.add(root);

  const pdp = buildPdp8View({ stage, audio, sim }, rig);
  pdp.object.position.copy(PDP8_AT);
  root.add(pdp.object);
  stage.label(pdp.object, 'F1’s PDP-8 (1965)', { offset: [0, PDP8_SIZE.height + 0.05, 0] });

  const tv = buildModel33View({ stage, audio }, tty, { name: 'teletype', volume: 0.5 });
  tv.object.position.copy(TTY_AT);
  tv.object.rotation.y = 0.25;
  root.add(tv.object);
  const keys = bindModel33Keys(stage, sim, tty, model.typist);

  // ---- the programmer's desk: the coding form and the listing ---------------------------------------------------
  const desk = new THREE.Group();
  desk.name = 'listing';
  desk.position.copy(DESK_AT);
  root.add(desk);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.26), mat('walnut'));
  top.position.y = 0.006;
  top.receiveShadow = true;
  desk.add(top);
  const src = sheet(ctx, 0.21, 0.28, 'coding form');
  src.mesh.position.set(-0.13, 0.11, 0.0);
  desk.add(src.mesh);
  const lst = sheet(ctx, 0.21, 0.28, 'listing sheet');
  lst.mesh.position.set(0.12, 0.11, 0.0);
  desk.add(lst.mesh);
  const tbl = sheet(ctx, 0.09, 0.17, 'symbol table sheet');
  tbl.mesh.position.set(0.29, 0.075, 0.02);
  desk.add(tbl.mesh);
  stage.tagPart(desk, 'pal-listing', () => ({ lines: model.result.lines, words: model.result.words.length, symbols: model.result.symbols.length, errors: model.result.errors.filter((e) => !e.warning).length }), {
    name: 'The source, the listing and the symbol table',
    rule: 'On the left, the program as the programmer wrote it: names for the operations, labels for the places. On the right, the listing the assembler typed in its third pass: each line beside its location and its octal code, then the symbol table, every label with the address pass 1 gave it. Programmers read the listing with a pen to find bugs: the octal is what is in core.',
  });
  stage.label(desk, 'the source · the listing · the symbol table', { offset: [0, 0.2, 0] });

  const programmer = people.figure({ name: 'the programmer', role: 'seated', position: [DESK_AT.x - 0.42, 0, DESK_AT.z + 0.04], scale: 1.35 }) as PersonFigureExt;
  programmer.face(Math.PI / 2, 0);

  // ---- camera views --------------------------------------------------------------------------------------------------
  stage.addView('The assembler’s bench', { position: [0.02, 0.8, 1.6], target: [0.02, 0.16, -0.08] });
  stage.addView('The source and the listing', { position: [DESK_AT.x + 0.02, 0.3, DESK_AT.z + 0.42], target: [DESK_AT.x + 0.02, 0.1, DESK_AT.z] });
  stage.addView('The console', { position: [PDP8_AT.x, 0.2, PDP8_AT.z + PDP8_SIZE.depth / 2 + 0.5], target: [PDP8_AT.x, 0.15, PDP8_AT.z + PDP8_SIZE.depth / 2] });
  const paperW = tv.object.localToWorld(tv.spots.paper.clone());
  stage.addView('The Teletype’s paper', { position: [paperW.x + 0.05, paperW.y + 0.18, paperW.z + 0.32], target: [paperW.x, paperW.y, paperW.z] });
  const tapeW = tv.object.localToWorld(tv.spots.tape.clone());
  stage.addView('The tapes', { position: [tapeW.x + 0.05, tapeW.y + 0.3, tapeW.z + 0.35], target: [tapeW.x, tapeW.y, tapeW.z] });
  stage.setView('The assembler’s bench', false);

  // ---- HUD -------------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'PAL · a two-pass assembler, 1965', corner: 'tr', className: 'f2-hud' });
  const rPhase = hud.readout(p, 'now', '');
  const rResult = hud.readout(p, 'the source', '');
  const rMachine = hud.readout(p, 'PDP-8', '');
  const rOut = hud.readout(p, 'Teletype', '');
  const row = h('div', { class: 'hud-row' });
  p.append(row);
  const allBtn = hud.button(row, 'Assemble, load and run', () => {
    if (operator.busy || model.phase !== 'idle') return hud.toast('Busy: wait for it to finish.');
    if (!model.result.ok) return hud.toast('The source has errors: see the Code lens.');
    model.punchSource(() => model.assembleOnMachine({ listing: true, then: () => model.loadAndRun() }));
  }, { primary: true, title: 'The programmer punches the source; PAL reads it twice, punches the binary and types the listing; the RIM loader reads the binary in; the program runs' });
  hud.button(row, 'Print the message (all of it)', () => model.adapter.carry?.(), { title: 'Write the message into the program as "X lines and do everything above' });

  // ---- the speed decides how much is traced ---------------------------------------------------------------------------
  let lastSim = sim.now;
  let rate = 1e6;
  const watch = (dt: number) => {
    const adv = sim.now - lastSim;
    lastSim = sim.now;
    if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
    model.setDetail(ctx.clock.running ? pdp8DetailFor(rate) : 'full', rate);
  };

  const applyMode = (mode: 'use' | 'inside') => {
    pdp.setInside(mode === 'inside');
    tv.setInside(mode === 'inside');
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let drawnKey = '';
  let hudAt = 0;
  return {
    frame(dt) {
      watch(dt);
      keys.frame();
      pdp.update(dt);
      tv.update(dt);
      programmer.do(model.phase === 'punching source' ? 'type' : model.phase === 'idle' ? 'read' : 'idle');
      // the sheets: redrawn when the source, the pass's line or the PC moves
      const pc = rig.runner.current?.preview.pc ?? m.PC;
      const key = `${model.source.length}|${model.result.words.length}|${model.line}|${model.phase === 'running' ? pc : ''}|${model.result.errors.length}`;
      if (key !== drawnKey) {
        drawnKey = key;
        const r = model.result;
        const errs = new Set(r.errors.filter((e) => !e.warning).map((e) => e.line));
        drawLines(src.surface, 'CODING FORM · PAL', model.source.split('\n').map((t, i) => ({ text: `${String(i + 1).padStart(2, ' ')} ${t}`, mark: errs.has(i + 1) ? 'error' : model.line === i + 1 ? 'pc' : undefined })), true);
        drawLines(lst.surface, 'LISTING · PASS 3', r.listing.filter((l) => l.code !== null || l.source.trim()).map((l) => ({
          text: l.literal ? `${oct(l.loc!)} ${oct(l.code!)}` : l.code !== null ? `${oct(l.loc!)} ${oct(l.code)} ${l.source.replace(/\/.*$/, '').trim()}` : `          ${l.source.trim()}`,
          mark: l.error ? 'error' : model.phase === 'running' && l.loc === pc ? 'pc' : l.code === null ? 'dim' : undefined,
        })));
        drawLines(tbl.surface, 'SYMBOLS', formatSymbolTable(r).split('\n').map((t) => ({ text: t, mark: t.startsWith('UA') ? 'error' : undefined })), false, 16, 14);
      }
      if (performance.now() - hudAt < 150) return;
      hudAt = performance.now();
      const r = model.result;
      rPhase(model.phase === 'idle' ? (operator.doing || 'idle') : `${model.phase}${model.line ? `, line ${model.line} of ${r.lines}` : ''}`);
      const bad = r.errors.filter((e) => !e.warning).length;
      rResult(`${r.lines} lines → ${r.words.length} words, ${r.symbols.length} names${bad ? ` · ${bad} error${bad > 1 ? 's' : ''}` : ''}`);
      rMachine(`${m.run ? 'running' : 'stopped'} · PC ${oct(m.PC)} · AC ${oct(m.AC)} · ${STATE_NAMES[m.state]}`);
      const out = rig.printedText().split('\n');
      rOut(out[out.length - 1].slice(-30) || tty.paperText().split('\n').pop()?.slice(-30) || '—');
      allBtn.disabled = model.phase !== 'idle' || operator.busy;
    },
    dispose() {
      keys.dispose();
      pdp.dispose();
      tv.dispose();
    },
  };
}

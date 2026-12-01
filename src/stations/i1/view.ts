/**
 * I1's bench: your terminal in front (the VT05, VT52 or VT100 by version, the
 * terminal system's 3D machine), your friend's terminal of the same kind at
 * the back left, and the host at the back right with a serial line to each.
 * Inside: the terminals open up (the tube, the logic board, the character ROM
 * as its grid of dots, the beam's scan) and the lines show the characters
 * going each way. The HUD reads out the last thing your terminal did.
 *
 * Keys: type on your own keyboard (Enter is RETURN, Backspace BACK SPACE,
 * Delete DELETE, Esc ESC, the arrow keys the terminal's own).
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { WireRun } from '../../parts/wire/view';
import { attrNames, byteName, seqText } from '../../systems/terminal/glass';
import { bindGlassKeys, buildGlassTerminalView } from '../../systems/terminal/glass/view';
import { h } from '../../ui/dom';
import { LineEditor, ScreenEditor } from './editor';
import type { I1Model } from './model';

defineMaterial('i1-host', { color: 0x6c7a86, metalness: 0.25, roughness: 0.5 });
defineMaterial('i1-panel', { color: 0x7d2531, metalness: 0.2, roughness: 0.45 });

const YOURS = new THREE.Vector3(0.05, 0, 0.05);
const FRIEND = new THREE.Vector3(-0.82, 0, -0.32);
const HOST = new THREE.Vector3(0.62, 0, -0.58);

export function buildI1View(ctx: ViewContext, model: I1Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const term = model.term;
  const root = new THREE.Group();
  root.name = 'i1 bench';
  stage.root.add(root);
  const offs: (() => void)[] = [];
  const short = term.spec.name.replace('DEC ', '');

  // ---- your terminal and your friend's ----------------------------------------------------------------------
  const mine = buildGlassTerminalView({ stage, audio, sim }, term, { name: term.kind, volume: 0.6 });
  mine.object.position.copy(YOURS);
  const yours = new THREE.Group();
  yours.name = 'your terminal';
  yours.add(mine.object);
  root.add(yours);
  stage.label(mine.object, `Your ${short}`, { offset: [0, term.kind === 'vt05' ? 0.52 : 0.42, -0.2] });
  const theirs = buildGlassTerminalView({ stage, audio, sim }, model.friendTerm, { name: 'friend terminal', interactive: false, volume: 0.25, insideLabels: false });
  theirs.object.position.copy(FRIEND);
  theirs.object.rotation.y = 0.42;
  root.add(theirs.object);
  stage.label(theirs.object, `Your friend’s ${short} (tty1)`, { offset: [0, term.kind === 'vt05' ? 0.52 : 0.42, -0.2] });

  // ---- the host -------------------------------------------------------------------------------------------------------
  const host = new THREE.Group();
  host.name = 'host';
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.52, 0.3), mat('i1-host'));
  cab.position.y = 0.26;
  cab.castShadow = true;
  cab.receiveShadow = true;
  host.add(cab);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.11, 0.006), mat('i1-panel'));
  panel.position.set(0, 0.42, 0.152);
  host.add(panel);
  const lampOff = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.4 });
  const lampOn = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: new THREE.Color(0xffb347), emissiveIntensity: 1.6, roughness: 0.4 });
  const lamps: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), lampOff);
    l.position.set(0.105 - i * 0.014, 0.44, 0.157);
    lamps.push(l);
    host.add(l);
  }
  for (const [dy, label] of [
    [0.16, 'tty0'],
    [0.09, 'tty1'],
  ] as const) {
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.01), mat('enamel-black'));
    port.position.set(0.08, dy, 0.153);
    host.add(port);
    stage.label(port, label, { inside: true, offset: [0, 0.025, 0], className: 'small' });
  }
  host.position.copy(HOST);
  host.rotation.y = -0.35;
  root.add(host);
  stage.label(host, 'The host (tty0: you, tty1: your friend)', { offset: [0, 0.6, 0] });
  stage.tagPart(
    host,
    'i1-host',
    () => ({
      'your line (tty0)': `${model.you.program?.name ?? '—'}${model.you.raw ? ' (raw: every key to the program)' : ' (a line at a time)'}`,
      'your friend’s line (tty1)': model.friend.program?.name ?? '—',
      'last command': model.you.lastCommand || '—',
      'characters read from you': model.you.charsIn,
      'bytes sent to your screen': model.you.charsOut,
      'XOFFs from your terminal': model.you.xoffs,
    }),
    {
      name: 'The host computer',
      rule: 'A time-sharing computer with one line per terminal. For each line its tty driver echoes what you type, gathers it into lines (DELETE rubs out, RETURN ends the line) or hands each key straight to a full-screen program, sends a new line as CR LF, and stops sending when the terminal sends XOFF.',
    },
  );

  // ---- the serial lines ---------------------------------------------------------------------------------------------
  const busy = (sig: { since: number }) => () => (sim.now - sig.since < 2_500 ? 0.02 : 0);
  const lineRuns: WireRun[] = [];
  const cable = (from: THREE.Vector3, to: THREE.Vector3, t: typeof term) => {
    const pts = (dz: number): [number, number, number][] => [
      [from.x, 0.012, from.z + dz],
      [from.x + (to.x - from.x) * 0.3, 0.008, from.z + (to.z - from.z) * 0.2 + dz],
      [to.x - (to.x - from.x) * 0.15, 0.01, to.z + 0.1 + dz],
      [to.x, 0.02, to.z + dz],
    ];
    const up = new WireRun({ points: pts(-0.006), current: busy(t.line.toHost), iRef: 0.02, radius: 0.0022, smooth: true, material: 'enamel-black' });
    const down = new WireRun({ points: pts(0.006), current: () => -busy(t.line.toTerminal)(), iRef: 0.02, radius: 0.0022, smooth: true, material: 'enamel-black', color: FLOW.mark });
    root.add(up.object, down.object);
    lineRuns.push(up, down);
    stage.tagPart(up.object, 'start-stop', () => ({ speed: `${t.baud} baud`, 'to the host': t.line.toHost.value ? 'mark (idle)' : 'space', 'to the terminal': t.line.toTerminal.value ? 'mark (idle)' : 'space' }));
  };
  const hostPort = (dy: number) => HOST.clone().add(new THREE.Vector3(0.06, dy, 0.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.35));
  cable(YOURS.clone().add(new THREE.Vector3(0.15, 0, -0.45)), hostPort(0.16), term);
  cable(FRIEND.clone().add(new THREE.Vector3(0.12, 0, -0.38).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.42)), hostPort(0.09), model.friendTerm);

  // ---- people ----------------------------------------------------------------------------------------------------------
  // you sit to the right of your keyboard (so the camera can see past you), turned toward it
  const seat: [number, number, number] = [YOURS.x + 0.52, 0, YOURS.z + 0.5];
  const you = people.figure({ name: 'you', role: 'seated', position: seat, scale: 1.4 }) as PersonFigureExt;
  you.face(Math.atan2(YOURS.x - seat[0], YOURS.z + 0.22 - seat[2]), 0);
  you.do('type', { drive: () => (term.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [FRIEND.x + 0.38, 0, FRIEND.z + 0.66], scale: 1.4 }) as PersonFigureExt;
  friend.face(Math.PI + 0.3, 0);
  friend.do('idle');

  // ---- keyboard --------------------------------------------------------------------------------------------------------------
  const keys = bindGlassKeys(stage, sim, term);
  offs.push(term.setupPressed.on(() => hud.toast('SET-UP: on the bench the VT100’s settings are in the Code lens.', 3000)));

  // ---- HUD --------------------------------------------------------------------------------------------------------------------
  const panelEl = hud.panel({ title: `${term.spec.name} · ${term.baud} baud · ${term.columns} × ${term.rows}`, corner: 'tr' });
  const setProg = hud.readout(panelEl, 'Running', '');
  const setCursor = hud.readout(panelEl, 'Cursor', '');
  const setLast = hud.readout(panelEl, 'Last from the host', '');
  const setMsg = hud.readout(panelEl, 'Message', '');
  const rowA = h('div', { class: 'hud-row' });
  const rowB = h('div', { class: 'hud-row' });
  panelEl.append(rowA, rowB);
  const atShell = () => model.you.program?.name === 'sh';
  const command = (c: string) => {
    if (!atShell()) return hud.toast('Leave the program first (in the editor: ESC, then Q).');
    model.typist.type((model.you.typed ? '\x15' : '') + c + '\n');
  };
  hud.button(rowA, 'box', () => command('box'), { title: 'Type box and RETURN: a box drawn with escape sequences only' });
  hud.button(rowA, 'edit', () => command('edit'), { title: 'Type edit and RETURN: write your message on the full screen' });
  const sendBtn = hud.button(
    rowA,
    term.kind === 'vt05' ? 'Send (.)' : term.kind === 'vt52' ? 'Send (blue key)' : 'Send (PF1)',
    () => {
      const ed = model.editor();
      if (!ed) return hud.toast('Type edit first: the message is written in the editor.');
      if (ed instanceof LineEditor) model.typist.type((model.you.typed ? '\n' : '') + '.\n');
      else model.typist.keys([term.kind === 'vt52' ? 'kp-blue' : 'pf1']);
    },
    { title: 'Send the message in the editor to your friend' },
  );
  const autoBtn = hud.button(rowB, 'Send it for me', () => (model.operatorBusy ? model.stopOperator() : model.adapter.carry?.()), { primary: true, title: 'A typist opens the editor, types (or fixes) the message, and sends it' });

  // Inside: screen memory and the terminal's parser, as text
  const memPanel = hud.panel({ title: 'Inside: screen memory and the parser', corner: 'bl' });
  const memBox = h('pre', { class: 'mono', style: 'margin:0; font-size:11px; line-height:1.35; max-width:520px; white-space:pre-wrap;' });
  memPanel.append(memBox);
  memPanel.style.display = 'none';

  // ---- camera views -------------------------------------------------------------------------------------------------------------
  const W = (p: THREE.Vector3, base = YOURS): [number, number, number] => [p.x + base.x, p.y + base.y, p.z + base.z];
  const scr = mine.spots.screen;
  stage.addView('Your terminal', { position: [YOURS.x - 0.22, 0.6, YOURS.z + 0.98], target: [YOURS.x, 0.18, YOURS.z - 0.08] });
  stage.addView('The screen', { position: [YOURS.x, scr.y + 0.02, YOURS.z + scr.z + 0.3], target: W(scr) });
  stage.addView('The keyboard', { position: [YOURS.x + 0.05, 0.42, YOURS.z + mine.spots.keyboard.z + 0.34], target: W(mine.spots.keyboard) });
  const rs = mine.spots.rom;
  const rf = mine.spots.romFacing;
  stage.addView('Inside: the character ROM', { position: [YOURS.x + rs.x + rf.x * 0.3, rs.y + rf.y * 0.3, YOURS.z + rs.z + rf.z * 0.3 + 0.02], target: W(rs) });
  stage.addView('The host', { position: [HOST.x - 0.25, 0.6, HOST.z + 0.85], target: [HOST.x, 0.26, HOST.z] });
  stage.addView('Your friend’s terminal', { position: [FRIEND.x + 0.45, 0.55, FRIEND.z + 0.85], target: [FRIEND.x, 0.2, FRIEND.z] });
  stage.addView('The bench', { position: [0.1, 1.15, 1.85], target: [0, 0.15, -0.2] });
  stage.setView('Your terminal', false);

  // ---- Inside ---------------------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    mine.setInside(inside);
    theirs.setInside(inside);
    for (const r of lineRuns) r.setInside(inside);
    memPanel.style.display = inside ? '' : 'none';
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  let lastAct: unknown = null;

  return {
    frame(dt) {
      keys.frame();
      mine.update();
      theirs.update();
      for (const r of lineRuns) r.update(dt);
      // the host's lamps: the last byte it sent your screen
      const ev = model.you.charsOut;
      lamps.forEach((l, i) => (l.material = (ev >> i) & 1 && sim.now - term.line.toTerminal.since < 50_000 ? lampOn : lampOff));
      friend.do(sim.now - (model.friendTerm.lastAct?.t ?? -1e12) < 6e6 ? 'read' : 'idle');

      if (performance.now() - hudAt < 120) return;
      hudAt = performance.now();
      const ed = model.editor();
      setProg(ed instanceof ScreenEditor ? 'edit (full screen: every key straight to the program)' : ed instanceof LineEditor ? 'edit (a line at a time)' : model.you.program?.name === 'sh' ? 'the shell: type box, edit, who, help' : (model.you.program?.name ?? '—'));
      setCursor(`line ${term.row + 1}, column ${term.col + 1}${term.attr ? ` · ${attrNames(term.attr)}` : ''}`);
      const a = term.lastAct;
      if (a && a !== lastAct) {
        lastAct = a;
        setLast(a.kind === 'print' ? `'${String.fromCharCode(a.bytes[0])}' stored at line ${a.row + 1}` : `${seqText(a.bytes)}: ${a.meaning}`);
      }
      const m = ctx.courier.message;
      if (m) {
        const n = Array.from(m.text).length;
        setMsg(m.received ? `on your friend’s screen: ${m.received.length} characters` : `${m.sent} of ${n} typed into the editor`);
      }
      sendBtn.disabled = !ed;
      autoBtn.textContent = model.operatorBusy ? 'Stop' : 'Send it for me';
      if (stage.mode === 'inside') {

        const r = term.row;
        const codes: string[] = [];
        const at: string[] = [];
        const n = Math.min(term.screen.width(r), 40);
        for (let c = 0; c < n; c++) {
          codes.push(term.screen.code(r, c).toString(16).toUpperCase().padStart(2, '0'));
          at.push(String(term.screen.attr(r, c)));
        }
        const p = term.parserState;
        memBox.textContent =
          `Screen memory, line ${r + 1} (codes, columns 1–${n}):\n${codes.join(' ')}\n` +
          (term.kind === 'vt100' ? `Attribute bits (1 bold, 2 underline, 4 blink, 8 reverse):\n${at.join(' ')}\n` : '') +
          `Line size: ${term.screen.sizes[r]}.  Cursor: line ${r + 1}, column ${term.col + 1}${term.wrapPending ? ' (last-column flag set)' : ''}.\n` +
          `Parser: ${p.state === 'ground' ? 'waiting for a character' : `in a sequence: ${p.bytes.map(byteName).join(' ')} …`}` +
          (term.kind === 'vt100' ? `\nSilo: ${term.silo.length} of 64 waiting${term.siloStopped ? ' (XOFF sent)' : ''}.  Scrolling region: lines ${term.top + 1}–${term.bottom + 1}.` : '');
      }
    },
    dispose() {
      for (const off of offs) off();
      keys.dispose();
      mine.dispose();
      theirs.dispose();
      for (const r of lineRuns) r.dispose();
      lampOff.dispose();
      lampOn.dispose();
    },
  };
}

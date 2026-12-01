/**
 * I3's bench: the NLS console of 1968. In the middle the monitor with NLS on
 * it (black on white, as users preferred it): the message frozen at the top, a
 * dotted line, the scanning frame below, the bug, and your friend's face in a
 * video window. On the right the two-wheel mouse (the library part: drag it on
 * the table); on the left the five-key keyset. At the back right, thirty
 * miles away at SRI, a second monitor shows the same picture to your friend.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import { buildMouseView } from '../../parts/mouse/view';
import type { PersonFigureExt } from '../../parts/people';
import { block } from '../../parts/wire/view';
import { chordPicture, KEYSET_KEYS, letterFor } from './keyset';
import { MOUSE_HOME, type NlsModel } from './model';
import { DISPLAY, linkAt } from './nls';

defineMaterial('i3-console', { color: 0x4a4440, metalness: 0.15, roughness: 0.55 });
defineMaterial('i3-key', { color: 0xe9e2cf, metalness: 0.05, roughness: 0.4 });

export function buildNlsView(ctx: ViewContext, m: NlsModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const root = stage.root;
  const offs: (() => void)[] = [];
  let dirty = true;
  offs.push(m.changed.on(() => (dirty = true)));

  // ---- the console's monitor --------------------------------------------------------------------------------
  const monitor = new THREE.Group();
  monitor.name = 'screen';
  monitor.position.set(0, 0, -0.3);
  const body = block(0.42, 0.34, 0.34, 'i3-console');
  body.userData.casing = true;
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.01), mat('enamel-black'));
  bezel.position.set(0, 0.2, 0.172);
  const screen = stage.surface({ width: 0.3, height: 0.225, pxPerMetre: DISPLAY.width / 0.3, emissive: true, name: 'nls-screen' });
  screen.mesh.position.set(0, 0.2, 0.178);
  monitor.add(body, bezel, screen.mesh);
  root.add(monitor);
  stage.label(monitor, 'NLS console, 1968: an 875-line TV monitor', { offset: [0, 0.4, 0] });
  stage.tagPart(monitor, 'nls-display', () => m.state(), {
    name: 'The NLS display',
    rule: 'The SDS 940 sends each console’s picture to a display generator that draws characters and lines on a small CRT; a TV camera watches it and the console’s monitor shows the camera’s picture. The controller writes the mouse’s two numbers straight into the display generator’s list as the position of the bug, so the bug follows the mouse with no work for the computer.',
  });

  // ---- the mouse (the library part) --------------------------------------------------------------------------
  const mouseView = buildMouseView(stage, m.mouse, { name: 'mouse' });
  root.add(mouseView.object);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.002, 0.5), new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.95 }));
  pad.position.set(MOUSE_HOME[0], 0.001, MOUSE_HOME[1]);
  pad.receiveShadow = true;
  root.add(pad);

  // ---- the keyset: five long keys for the left hand ---------------------------------------------------------
  const keyset = new THREE.Group();
  keyset.name = 'keyset';
  keyset.position.set(-0.4, 0, 0.2);
  keyset.rotation.y = 0.12;
  const base = block(0.15, 0.025, 0.16, 'i3-console');
  keyset.add(base);
  const keyObjs: THREE.Mesh[] = [];
  KEYSET_KEYS.forEach((k, i) => {
    // the keys are of different lengths, to meet the fingers; the thumb's is shortest
    const len = [0.1, 0.12, 0.13, 0.12, 0.085][i];
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, len), mat('i3-key'));
    key.position.set(-0.056 + i * 0.028, 0.031, 0.075 - len / 2 + 0.005);
    key.castShadow = true;
    key.name = `keyset-${k.finger}`;
    keyset.add(key);
    keyObjs.push(key);
    stage.interact(key, { onDown: () => m.keyset.press(i, true), onUp: () => m.keyset.press(i, false) });
    stage.label(key, `${k.finger} · ${k.value}`, { inside: true, offset: [0, 0.02, -len / 2 + 0.01] });
  });
  root.add(keyset);
  stage.tagPart(keyset, 'keyset', () => ({ held: chordPicture(m.keyset.holding), last: m.keyset.last ? `${chordPicture(m.keyset.last.chord)} = ${m.keyset.last.chord} → ${m.keyset.last.letter ?? 'no letter'}` : '—' }), {
    name: 'The five-key keyset',
    rule: 'Five keys under the five fingers of the left hand: little finger 16, ring 8, middle 4, index 2, thumb 1. Press a chord and let go: its number is the letter, a = 1 to z = 26. One hand types short commands while the other works the mouse.',
  });
  stage.label(keyset, 'keyset', { offset: [0, 0.08, 0] });

  // ---- SRI, thirty miles away: the same picture -------------------------------------------------------------------
  const sri = new THREE.Group();
  sri.name = 'sri';
  sri.position.set(0.98, 0, -0.44);
  sri.rotation.y = -0.6;
  const sriBody = block(0.24, 0.2, 0.2, 'i3-console');
  const sriScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.135), new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false }));
  sriScreen.position.set(0, 0.11, 0.101);
  sri.add(sriBody, sriScreen);
  root.add(sri);
  stage.label(sri, 'SRI, Menlo Park: 30 miles away, the same screen', { offset: [0, 0.36, 0] });
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [0.86, 0, -0.22] }) as PersonFigureExt;
  friend.object.rotation.y = Math.PI * 0.82;
  friend.setSeated(true);
  friend.do('look');
  // the link between them (described, not simulated)
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.2, 0.01, -0.36), new THREE.Vector3(0.55, 0.12, -0.5), new THREE.Vector3(0.88, 0.01, -0.5)]);
  const linkMat = new THREE.MeshStandardMaterial({ color: FLOW.signal, emissive: FLOW.signal, emissiveIntensity: 0.4, transparent: true, opacity: 0.7 });
  const linkTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.003, 6), linkMat);
  root.add(linkTube);
  const linkLabel = new THREE.Object3D();
  linkLabel.position.set(0.55, 0.14, -0.5);
  root.add(linkLabel);
  stage.label(linkLabel, 'microwave video back · leased line out, 1200 baud', { className: 'dim' });

  // ---- cameras -----------------------------------------------------------------------------------------------
  stage.addView('The console', { position: [0.05, 0.72, 1.05], target: [0.05, 0.12, -0.08] });
  stage.addView('The screen', { position: [-0.05, 0.22, 0.33], target: [-0.05, 0.19, -0.12] });
  stage.addView('The mouse', { position: [MOUSE_HOME[0] - 0.04, 0.16, MOUSE_HOME[1] + 0.18], target: [MOUSE_HOME[0], 0.02, MOUSE_HOME[1] - 0.01] });
  stage.addView('The keyset', { position: [-0.38, 0.24, 0.48], target: [-0.4, 0.03, 0.2] });
  stage.addView('SRI', { position: [0.62, 0.4, 0.24], target: [0.98, 0.12, -0.44] });
  stage.setView('The console', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: 'NLS · 9 December 1968', corner: 'tl' });
  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11.5px;line-height:1.35;color:var(--panel-dim);margin:2px 0 8px;max-width:320px;white-space:normal;';
  hint.textContent = 'Drag the mouse on the table (hold Shift to lift it), or use the arrow keys. Type J then L for Jump Link; the mouse’s right-hand button (or Enter) selects. Your keys 1–5 are the keyset’s, little finger to thumb.';
  p.append(hint);
  const setWheels = hud.readout(p, 'Wheels', '—');
  const setAd = hud.readout(p, 'A/D, every 30 ms', '—');
  const setBug = hud.readout(p, 'Bug', '—');
  const setKeys = hud.readout(p, 'Keyset', '—');
  const rowEl = document.createElement('div');
  rowEl.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;';
  p.append(rowEl);
  hud.button(rowEl, 'Lift and centre the mouse', () => {
    m.mouse.setLifted(true);
    m.mouse.move(MOUSE_HOME[0] - m.mouse.x, MOUSE_HOME[1] - m.mouse.z, -m.mouse.yaw);
    m.mouse.setLifted(false);
  }, { title: 'Lifted, the wheels turn nothing: the bug stays where it is' });
  hud.button(rowEl, 'Jump Return', () => {
    m.type('j');
    m.type('r');
  }, { title: 'J R: the scanning frame goes back' });

  // ---- keys --------------------------------------------------------------------------------------------------
  for (let c = 0; c < 26; c++) {
    const l = String.fromCharCode(97 + c);
    for (const k of [l, l.toUpperCase()]) stage.keys.on(k, { down: (e) => !e.repeat && m.type(l) });
  }
  stage.keys.on('Escape', { down: () => m.cancel() });
  stage.keys.on('Enter', {
    down: (e) => !e.repeat && m.mouse.press(2, true),
    up: () => m.mouse.press(2, false),
  });
  ['1', '2', '3', '4', '5'].forEach((k, i) => stage.keys.on(k, { down: (e) => !e.repeat && m.keyset.press(i, true), up: () => m.keyset.press(i, false) }));
  const step = 0.006;
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  for (const [k, [dx, dz]] of Object.entries(arrows))
    stage.keys.on(k, {
      down: (e) => {
        m.mouse.setLifted(e.shiftKey);
        m.mouse.move(dx, dz);
        m.mouse.setLifted(false);
      },
    });
  stage.keys.on('[', { down: () => m.mouse.turn(0.05) });
  stage.keys.on(']', { down: () => m.mouse.turn(-0.05) });
  offs.push(
    m.keyset.chord.on(() => audio.play('key-up', { volume: 0.3 })),
  );

  // ---- Inside / Use --------------------------------------------------------------------------------------------
  const setInside = (on: boolean) => {
    mouseView.setInside(on);
    dirty = true;
  };
  offs.push(stage.onMode((mode) => setInside(mode === 'inside')));
  setInside(stage.mode === 'inside');

  // ---- the screen --------------------------------------------------------------------------------------------
  const W = screen.canvas.width;
  const H = screen.canvas.height;
  const cw = W / DISPLAY.cols;
  const chh = H / DISPLAY.rows;
  const draw = () => {
    const c = screen.ctx;
    const inside = stage.mode === 'inside';
    c.fillStyle = '#f0eee4';
    c.fillRect(0, 0, W, H);
    // scan lines of the TV picture, faintly
    c.fillStyle = 'rgba(0,0,0,0.025)';
    for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
    const lines = m.lines();
    const fontPx = Math.round(chh * 0.7);
    for (const line of lines) {
      const x = line.col * cw;
      const y = line.row * chh;
      if (line.kind === 'feedback') {
        c.fillStyle = '#1b1a18';
        c.fillRect(0, y, W, chh);
        c.fillStyle = '#f0eee4';
        c.font = `600 ${fontPx}px ui-monospace, Menlo, Consolas, monospace`;
        c.fillText(line.text.toUpperCase().slice(0, DISPLAY.cols), x + 6, y + chh * 0.74);
        continue;
      }
      if (line.kind === 'rule') {
        c.strokeStyle = '#1b1a18';
        c.setLineDash([cw * 0.6, cw * 0.6]);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, y + chh / 2);
        c.lineTo(W, y + chh / 2);
        c.stroke();
        c.setLineDash([]);
        continue;
      }
      c.font = `${line.kind === 'hint' ? 'italic ' : ''}${fontPx}px ui-monospace, Menlo, Consolas, monospace`;
      c.fillStyle = line.kind === 'number' ? '#6d665c' : line.kind === 'hint' ? '#7a7366' : '#141310';
      // character by character on the display generator's grid
      for (let i = 0; i < line.text.length; i++) c.fillText(line.text[i], x + i * cw + cw * 0.12, y + chh * 0.74);
      for (const s of line.spans) {
        c.fillStyle = '#141310';
        c.fillRect(s.col0 * cw, y + chh * 0.86, (s.col1 - s.col0) * cw, 2);
      }
    }
    // the video window: your friend, from SRI
    const vx = 46 * cw;
    const vy = 17 * chh;
    const vw = 17 * cw;
    const vh = 6.6 * chh;
    c.fillStyle = '#2b2a28';
    c.fillRect(vx, vy, vw, vh);
    c.fillStyle = '#8f8a80';
    c.beginPath();
    c.arc(vx + vw / 2, vy + vh * 0.42, vh * 0.2, 0, Math.PI * 2);
    c.fill();
    c.fillRect(vx + vw / 2 - vh * 0.32, vy + vh * 0.66, vh * 0.64, vh * 0.34);
    c.fillStyle = '#f0eee4';
    c.font = `${Math.round(fontPx * 0.8)}px system-ui, sans-serif`;
    c.fillText('your friend · SRI · video', vx + 8, vy + vh - 8);
    // the bug: an arrow whose tip is the tracking spot
    const bx = (m.bug.x / DISPLAY.width) * W;
    const by = (m.bug.y / DISPLAY.height) * H;
    const onLink = !!linkAt(lines, m.bug.x, m.bug.y);
    c.fillStyle = onLink ? '#c2410c' : '#141310';
    c.beginPath();
    c.moveTo(bx, by);
    c.lineTo(bx - 9, by + 18);
    c.lineTo(bx - 3, by + 16);
    c.lineTo(bx - 3, by + 32);
    c.lineTo(bx + 3, by + 32);
    c.lineTo(bx + 3, by + 16);
    c.lineTo(bx + 9, by + 18);
    c.closePath();
    c.fill();
    if (inside) {
      // what the controller read, beside the bug
      c.strokeStyle = 'rgba(194,65,12,0.7)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(bx, 0);
      c.lineTo(bx, H);
      c.moveTo(0, by);
      c.lineTo(W, by);
      c.stroke();
      c.fillStyle = '#c2410c';
      c.font = `${Math.round(fontPx * 0.85)}px ui-monospace, monospace`;
      c.fillText(`A/D ${m.reading.x}, ${m.reading.y}`, Math.min(bx + 12, W - 220), Math.max(by - 10, 60));
    }
    screen.update();
  };

  return {
    frame() {
      mouseView.update();
      keyObjs.forEach((k, i) => (k.position.y = m.keyset.down[i] ? 0.027 : 0.031));
      if (dirty) {
        dirty = false;
        draw();
      }
      linkMat.emissiveIntensity = 0.3 + 0.2 * Math.sin(sim.now / 3e5);
      const mo = m.mouse;
      setWheels(`X ${mo.turns(0).toFixed(3)} · Y ${mo.turns(1).toFixed(3)} turns${mo.wheels.some((w) => w.atStop) ? ' (a potentiometer is at its stop)' : ''}`);
      setAd(`${m.reading.x}, ${m.reading.y} (${m.samples} readings)`);
      const ch = m.underBug();
      setBug(`${Math.round(m.bug.x)}, ${Math.round(m.bug.y)}${linkAt(m.lines(), m.bug.x, m.bug.y) ? ' · on the link' : ch.trim() ? ` · on “${ch}”` : ''}`);
      const held = m.keyset.holding;
      setKeys(held ? `holding ${chordPicture(held)} = ${held} → ${letterFor(held) ?? 'no letter'}` : m.keyset.last ? `last ${chordPicture(m.keyset.last.chord)} → ${m.keyset.last.letter ?? '—'}` : '—');
    },
    dispose() {
      for (const off of offs) off();
      mouseView.dispose();
      linkMat.dispose();
    },
  };
}

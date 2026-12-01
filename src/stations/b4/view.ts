/**
 * B4's bench: the crossbar switch standing at the back (ten verticals, one
 * for each subscriber's line; ten rows, each with its junctor at the right
 * end), the two registers on the left and the marker on the right, and the
 * ten subscribers' telephones along the front, each wired to its vertical.
 * Your telephone is on the left (with a dial on its base), your friend's
 * among the others.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration, sec } from '../../core/time';
import { buildCrossbarView, type CrossbarView } from '../../parts/crossbar/view';
import { buildDialView, type DialView } from '../../parts/dial/view';
import { FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildRelayView, type RelayView } from '../../parts/relay/view';
import { buildBellBoxView, buildCandlestickView, type BellBoxView, type CandlestickView } from '../../parts/telephone/view';
import { block, WireRun, type V3 } from '../../parts/wire/view';
import { h } from '../../ui/dom';
import { FRIEND, MARKER_STEPS, SUBSCRIBERS, YOU } from './common';
import type { CrossbarModel } from './model';
import { twoOfFive, TWO_OF_FIVE } from './office';
import './b4.css';

const XB_AT: V3 = [0, 0.02, -0.32];
/** The switch is drawn 1.4 times its size (named in the Then panel), so its crosspoints show from across the bench. */
const XB_SCALE = 1.4;
const PHONE_Z = 0.3;
const phoneX = (v: number) => -1.0 + v * 0.222;

export function buildB4View(ctx: ViewContext, model: CrossbarModel): StationView {
  const { stage, hud, audio, people, courier } = ctx;
  const office = model.office;
  const root = new THREE.Group();
  root.name = 'b4-bench';
  stage.root.add(root);
  const labels: { dispose(): void }[] = [];
  const offs: (() => void)[] = [];
  const anchor = (at: V3, parent: THREE.Object3D = root) => {
    const a = new THREE.Object3D();
    a.position.set(...at);
    parent.add(a);
    return a;
  };

  // ---- the crossbar switch ------------------------------------------------------------------------------------
  const stand = block(0.62 * XB_SCALE, 0.02, 0.14 * XB_SCALE, 'crossbar-frame');
  stand.position.set(XB_AT[0], 0, XB_AT[2]);
  root.add(stand);
  const xbView: CrossbarView = buildCrossbarView(stage, office.xb, {
    name: 'crossbar',
    scale: XB_SCALE,
    colLabel: (c) => `${SUBSCRIBERS[c].number}`,
    colColor: (c) => (c === YOU ? FLOW.current : c === FRIEND ? FLOW.mark : null),
    rowLabel: (r) => `row ${r} · junctor ${r}`,
  });
  xbView.object.position.set(...XB_AT);
  root.add(xbView.object);
  labels.push(stage.label(anchor([0, 0.4, XB_AT[2]]), 'The crossbar switch: 10 lines on 10 verticals, 10 rows', { className: 'b4-place' }));

  // junctor lamps at the right end of each row
  const junctorLamps: THREE.Mesh[] = [];
  /** A lamp: dark until lit (its emissive colour). */
  const lampMat = (c: number) => new THREE.MeshStandardMaterial({ color: 0x2a2d31, emissive: c, emissiveIntensity: 0, roughness: 0.5 });
  const junctorBox = new THREE.Group();
  junctorBox.name = 'junctors';
  root.add(junctorBox);
  for (let r = 0; r < office.xb.rows; r++) {
    const p = xbView.rowLug(r);
    const box = block(0.05, 0.016, 0.03, 'enamel-black');
    box.position.set(p.x + 0.06, p.y - 0.008, p.z);
    junctorBox.add(box);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), lampMat(0x7ee081));
    lamp.position.set(p.x + 0.06, p.y + 0.011, p.z + 0.012);
    junctorBox.add(lamp);
    junctorLamps.push(lamp);
    stage.tagPart(box, 'relay', () => {
      const j = office.junctors[r];
      return { junctor: `row ${r}`, state: j.mode, calling: j.calling === null ? '—' : SUBSCRIBERS[j.calling].number, called: j.called === null ? '—' : SUBSCRIBERS[j.called].number, 'calls carried': j.calls };
    });
  }
  labels.push(stage.label(anchor([0.48, 0.37, XB_AT[2]]), 'junctors', { className: 'b4-tag', inside: true }));

  // ---- the registers (left) and the marker (right) ---------------------------------------------------------------------------
  const relayViews: RelayView[] = [];
  const regGroup = new THREE.Group();
  regGroup.name = 'registers';
  root.add(regGroup);
  const regDigitLamps: THREE.Mesh[][][] = [];
  const regLabels: ReturnType<typeof stage.label>[] = [];
  office.registers.forEach((reg, j) => {
    const x0 = -0.98;
    const z0 = -0.44 + j * 0.2;
    const plate = block(0.34, 0.008, 0.16, 'enamel-black');
    plate.position.set(x0 + 0.14, 0, z0);
    regGroup.add(plate);
    [
      { relay: reg.P, letter: 'P' },
      { relay: reg.HR, letter: 'HR' },
      { relay: reg.SR, letter: 'SR' },
    ].forEach((r, i) => {
      const view = buildRelayView(stage, r.relay, { name: `register-${j + 1}-${r.letter}`, scale: 0.42, labels: false });
      view.object.position.set(x0 + i * 0.085, 0.008, z0 - 0.035);
      regGroup.add(view.object);
      relayViews.push(view);
      labels.push(stage.label(anchor([x0 + i * 0.085, 0.05, z0 - 0.035]), r.letter, { className: 'b4-tag', inside: true }));
    });
    // the digit relays: two digits, each on two of five relays (0 1 2 4 7)
    const digits: THREE.Mesh[][] = [];
    for (let d = 0; d < 2; d++) {
      const row: THREE.Mesh[] = [];
      for (let k = 0; k < 5; k++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.018), lampMat(0x6fd3ff));
        m.position.set(x0 + 0.17 + k * 0.022, 0.014, z0 + 0.03 + d * 0.026);
        regGroup.add(m);
        row.push(m);
      }
      digits.push(row);
    }
    regDigitLamps.push(digits);
    const l = stage.label(anchor([x0 + 0.14, 0.09, z0]), `register ${j + 1}`, { className: 'b4-unit' });
    labels.push(l);
    regLabels.push(l);
    stage.tagPart(plate, 'relay', () => ({ register: j + 1, state: reg.state, line: reg.line === null ? '—' : SUBSCRIBERS[reg.line].number, digits: reg.digits.join('') || '—', counting: reg.count }), { name: `Register ${j + 1}`, rule: 'Bridged onto a calling line, it gives dial tone; its pulsing relay follows the dial’s breaks and its slow series relay ends each digit; each digit is stored on five relays, two of them operated (weights 0, 1, 2, 4, 7). With two digits stored it calls the marker, and is free again as soon as the marker has set the call up.' });
  });
  labels.push(stage.label(anchor([-0.98, 0.0, -0.06]), 'digit relays: 0 1 2 4 7', { className: 'b4-tag', inside: true }));

  // the marker: a cabinet with a lamp for each of its steps
  const markerGroup = new THREE.Group();
  markerGroup.name = 'marker';
  root.add(markerGroup);
  const cab = block(0.26, 0.2, 0.12, 'enamel-grey');
  cab.position.set(0.9, 0, -0.36);
  markerGroup.add(cab);
  const stepLamps: THREE.Mesh[] = MARKER_STEPS.map((st, i) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 12), lampMat(0xff8a5a));
    m.rotation.x = Math.PI / 2;
    m.position.set(0.8 + (i % 6) * 0.04, 0.15 - Math.floor(i / 6) * 0.05, -0.298);
    markerGroup.add(m);
    return m;
  });
  const markerLabel = stage.label(anchor([0.9, 0.2, -0.3]), 'the marker', { className: 'b4-unit' });
  labels.push(markerLabel);
  stage.tagPart(cab, 'relay', () => ({ marker: office.marker.busy ? `busy: ${MARKER_STEPS.find((s) => s.id === office.marker.step)?.label ?? ''}` : 'free', 'calls set up': office.marker.jobs.length, 'busy in all': formatDuration(office.marker.busyFor) }), {
    name: 'The marker',
    rule: 'A relay "brain" shared by every call. Given a register’s number it translates it to the called line’s vertical, tests the line, tests the rows for a free junctor (in a fixed order), operates the row’s select magnet, then the two lines’ hold magnets, lets the select magnet go, checks the crosspoints, hands the call to the junctor and lets go: about a quarter of a second, then it is free for the next call.',
  });

  // ---- the ten telephones along the front, each wired to its vertical ---------------------------------------------------------
  const phones: CandlestickView[] = [];
  const phoneLabels: ReturnType<typeof stage.label>[] = [];
  let yourDial: DialView | null = null;
  const runs: WireRun[] = [];
  const dials: DialView[] = [];
  office.lines.forEach((line, v) => {
    const x = phoneX(v);
    const mine = v === YOU;
    const view = buildCandlestickView(stage, line.set, {
      name: mine ? 'your-telephone' : v === FRIEND ? 'friend-telephone' : `telephone-${line.number}`,
      scale: 0.62,
      onReceiver: mine ? () => model.toggleReceiver() : undefined,
      liftedAt: [0.07, 0.25, 0.06],
      liftedTilt: -0.6,
    });
    view.object.position.set(x, 0, PHONE_Z);
    root.add(view.object);
    phones.push(view);
    const dial = buildDialView(stage, line.dial, { name: mine ? 'dial' : `dial-${line.number}`, radius: mine ? 0.034 : 0.026, onDial: mine ? (d) => model.dialDigit(d) : () => {} });
    dial.object.position.set(0, 0.028, 0.06);
    dial.object.rotation.x = -0.6;
    view.object.add(dial.object);
    if (mine) yourDial = dial;
    else dials.push(dial);
    const tagText = `${line.number} · ${line.who}`;
    const l = stage.label(view.object, tagText, { offset: [0, -0.012, 0.09], className: 'b4-phone' });
    labels.push(l);
    phoneLabels.push(l);
    stage.root.updateMatrixWorld(true);
    const t = view.terminal.getWorldPosition(new THREE.Vector3());
    const lug = xbView.verticalLug(v);
    const run = new WireRun({
      points: [
        [t.x, t.y, t.z],
        [t.x, 0.004, t.z - 0.04],
        [t.x, 0.004, -0.1 - v * 0.004],
        [lug.x, 0.004, -0.1 - v * 0.004],
        [lug.x, 0.004, lug.z + 0.02],
        [lug.x, lug.y, lug.z],
      ],
      current: () => Math.abs(line.set.current),
      iRef: 0.06,
      color: mine ? FLOW.current : v === FRIEND ? FLOW.mark : FLOW.signal,
      radius: 0.0012,
    });
    root.add(run.object);
    runs.push(run);
  });
  // your bell box behind your telephone, and your friend's
  const bells: BellBoxView[] = [YOU, FRIEND].map((v) => {
    const b = buildBellBoxView(stage, office.lines[v].set, { name: v === YOU ? 'your-bell' : 'friend-bell', scale: 0.6, plate: office.lines[v].number });
    b.object.position.set(phoneX(v) + (v === YOU ? -0.09 : 0.09), 0, PHONE_Z - 0.1);
    root.add(b.object);
    return b;
  });
  labels.push(stage.label(anchor([phoneX(YOU), 0.3, PHONE_Z]), 'click the receiver, then the dial', { className: 'b4-tag' }));

  // ---- people: you and your friend --------------------------------------------------------------------------------------------
  const youFig = people.figure({ name: 'you', role: 'seated', position: [phoneX(YOU) - 0.16, 0, PHONE_Z + 0.06] }) as PersonFigureExt;
  youFig.setSeated(true);
  youFig.object.rotation.y = Math.PI / 2;
  const friendFig = people.figure({ name: 'your friend', role: 'seated', color: '#7a4f6d', position: [phoneX(FRIEND) + 0.12, 0, PHONE_Z + 0.17] }) as PersonFigureExt;
  friendFig.setSeated(true);
  friendFig.object.rotation.y = -Math.PI * 0.62;
  friendFig.do('read');
  let youDoing = '';
  let friendDoing = '';

  // ---- the HUD ---------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Your telephone · 21', corner: 'tl', className: 'b4-hud' });
  const status = h('div', { class: 'b4-status' });
  const msg = h('div', { class: 'b4-msg' });
  const r1 = h('div', { class: 'b4-row' });
  const liftBtn = h('button', { class: 'btn' }, 'Lift the receiver');
  liftBtn.addEventListener('click', () => model.toggleReceiver());
  const callBtn = h('button', { class: 'btn primary', title: 'Your hand does it: lift, wait for dial tone, dial 47, speak the message' }, 'Call 47');
  callBtn.addEventListener('click', () => model.callFriend());
  const speakBtn = h('button', { class: 'btn' }, 'Speak the message');
  speakBtn.addEventListener('click', () => model.speakMessage());
  r1.append(liftBtn, callBtn, speakBtn);
  const r2 = h('div', { class: 'b4-row' });
  const rushBtn = h('button', { class: 'btn', title: 'The eight others start calling one another' }, 'Start rush hour');
  rushBtn.addEventListener('click', () => (model.rushOn ? model.stopRush() : model.startRush()));
  r2.append(rushBtn);
  panel.append(status, msg, r1, r2, h('div', { class: 'b4-hint' }, 'Type the digits to dial. Watch the Wire lens: the registers busy for seconds, the marker for a blink.'));

  const opanel = hud.panel({ title: 'The office', corner: 'tr', className: 'b4-hud' });
  const setRegs = hud.readout(opanel, 'Registers');
  const setMarker = hud.readout(opanel, 'Marker');
  const setCalls = hud.readout(opanel, 'Calls set up');
  const rowsGrid = h('div', { class: 'b4-rows' });
  const rowCells = Array.from({ length: office.xb.rows }, (_, r) => h('span', null, String(r)));
  rowsGrid.append(...rowCells);
  opanel.append(h('div', { class: 'hud-label' }, 'Rows (junctors)'), rowsGrid);

  // ---- your hands: keyboard --------------------------------------------------------------------------------------------------
  for (let d = 0; d <= 9; d++) stage.keys.on(String(d), { down: () => model.dialDigit(d) });

  // ---- Inside -----------------------------------------------------------------------------------------------------------------
  const partViews = [xbView, ...phones, ...bells, ...relayViews, ...(yourDial ? [yourDial] : []), ...dials];
  stage.onMode((m) => {
    const on = m === 'inside';
    for (const p of partViews) p.setInside(on);
    for (const r of runs) r.setInside(on);
  });

  // ---- camera views ------------------------------------------------------------------------------------------------------------
  stage.addView('The office', { position: [0, 0.9, 1.35], target: [0, 0.1, -0.1] });
  stage.addView('The crossbar switch', { position: [0.08, 0.36, 0.55], target: [0, 0.17, XB_AT[2]] });
  stage.addView('The registers and the marker', { position: [0, 0.55, 0.55], target: [0, 0.05, -0.38] });
  stage.addView('Your telephone', { position: [phoneX(YOU) + 0.2, 0.36, PHONE_Z + 0.5], target: [phoneX(YOU), 0.1, PHONE_Z] });
  stage.setView('The office', false);

  // ---- sounds ------------------------------------------------------------------------------------------------------------------
  const lastPlay = new Map<string, number>();
  const play = (name: Parameters<typeof audio.play>[0], gapMs: number, opts?: { volume?: number; pitch?: number }) => {
    const now = performance.now();
    if (now - (lastPlay.get(name) ?? -1e9) < gapMs) return;
    lastPlay.set(name, now);
    audio.play(name, opts);
  };
  offs.push(office.lines[YOU].dial.pulse.on(() => play('dial-tick', 25, { volume: 0.5 })));
  offs.push(office.xb.changed.on(() => play('relay', 40, { volume: 0.4 })));
  for (const v of [YOU, FRIEND]) {
    const ringer = office.lines[v].set.ringer;
    if (ringer) offs.push(ringer.struck.on(() => play('bell', 110, { volume: 0.22 })));
  }

  // ---- every frame -------------------------------------------------------------------------------------------------------------
  let lastKey = '';
  const stateText: Record<string, string> = {
    idle: 'Receiver on the hook.',
    'waiting for dial tone': 'Waiting for a register (no dial tone yet)…',
    'dial tone': 'Dial tone: a register is listening. Dial 47.',
    dialling: 'Dialling into the register…',
    'waiting for the marker': 'The register has your number; the marker is deciding…',
    ringing: 'Your telephone is ringing!',
    'ringing them': 'Ringing your friend…',
    talking: 'Through: talking.',
    'busy tone': 'Busy.',
  };
  return {
    frame(dt) {
      for (const p of partViews) {
        p.update();
        (p as { step?: (dt: number) => void }).step?.(dt);
      }
      for (const r of runs) r.update(dt);
      // the junctors' lamps
      office.junctors.forEach((j, r) => {
        const m = junctorLamps[r].material as THREE.MeshStandardMaterial;
        const c = j.mode === 'talking' ? 0xffb347 : j.mode === 'ringing' ? 0x7ee081 : j.mode === 'busy tone' ? 0xff5a5a : 0x3a3d42;
        m.color.setHex(j.mode === 'idle' ? 0x2a2d31 : c);
        m.emissive.setHex(c);
        m.emissiveIntensity = j.mode === 'idle' ? 0 : 1.4;
      });
      // the registers' digit relays
      office.registers.forEach((reg, j) => {
        for (let d = 0; d < 2; d++) {
          const digit = reg.digits[d];
          const on: number[] = digit === undefined || reg.state === 'idle' ? [] : twoOfFive(digit);
          regDigitLamps[j][d].forEach((m, k) => ((m.material as THREE.MeshStandardMaterial).emissiveIntensity = on.includes(TWO_OF_FIVE[k]) ? 1.6 : 0));
        }
        regLabels[j].el.classList.toggle('on', reg.state !== 'idle');
        const from = SUBSCRIBERS[reg.line ?? 0].number;
        regLabels[j].set(
          reg.state === 'idle'
            ? `register ${j + 1}: free`
            : reg.state === 'dial tone'
              ? `register ${j + 1}: ${from} · dial tone`
              : `register ${j + 1}: ${from} dials ${reg.digits.join('')}${reg.state === 'dialling' && reg.count ? `(${reg.count}…)` : ''}`,
        );
      });
      // the marker's step lamps
      const step = office.marker.step;
      MARKER_STEPS.forEach((st, i) => ((stepLamps[i].material as THREE.MeshStandardMaterial).emissiveIntensity = st.id === step ? 2 : 0));
      markerLabel.el.classList.toggle('on', office.marker.busy);
      markerLabel.set(office.marker.busy ? `the marker: ${MARKER_STEPS.find((s) => s.id === step)?.label ?? ''}` : 'the marker: free');
      // the phones' nameplates
      office.lines.forEach((line, v) => {
        const st = model.lineState(v);
        phoneLabels[v].el.classList.toggle('busy', st !== 'idle' && st !== 'ringing');
        phoneLabels[v].el.classList.toggle('ring', st === 'ringing');
      });
      // you and your friend
      const mine = model.lineState(YOU);
      const youNow = office.lines[YOU].dial.state !== 'rest' ? 'press' : office.lines[YOU].set.offHook ? 'listen' : 'idle';
      if (youNow !== youDoing) {
        youDoing = youNow;
        youFig.do(youNow as 'press' | 'listen' | 'idle');
      }
      const fr = office.lines[FRIEND].set.offHook ? 'listen' : 'read';
      if (fr !== friendDoing) {
        friendDoing = fr;
        friendFig.do(fr as 'listen' | 'read');
      }
      // the HUD
      const s = model.stats();
      const key = `${mine}|${courier.message?.sent}|${office.registers.map((r) => r.state + r.digits.join('') + r.count).join()}|${office.marker.busy}|${office.marker.step}|${s.callsSetUp}|${office.junctors.map((j) => j.mode).join()}|${model.rushOn}|${model.calling}`;
      if (key !== lastKey) {
        lastKey = key;
        status.textContent = stateText[mine] ?? mine;
        msg.textContent = courier.remaining() || 'All of the message has been said.';
        liftBtn.textContent = office.lines[YOU].set.offHook ? 'Hang up' : 'Lift the receiver';
        callBtn.disabled = model.calling || courier.allSent;
        speakBtn.disabled = mine !== 'talking' || courier.allSent;
        rushBtn.textContent = model.rushOn ? 'Stop the rush' : 'Start rush hour';
        setRegs(office.registers.map((r, j) => `${j + 1}: ${r.state === 'idle' ? 'free' : r.state}`).join(' · '));
        setMarker(office.marker.busy ? `deciding (${office.marker.step})` : `free · busy ${formatDuration(office.marker.busyFor)} in all`);
        setCalls(`${s.callsSetUp} · up to ${s.maxRows} at once${s.callsSetUp ? ` · ${formatDuration(s.markerPerCall)} each` : ''}`);
        office.junctors.forEach((j, r) => (rowCells[r].className = j.mode === 'idle' ? '' : j.mode === 'busy tone' ? 'busy' : j.mode));
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const p of partViews) p.dispose();
      for (const r of runs) r.dispose();
      for (const l of labels) l.dispose();
      void sec;
      void mat;
    },
  };
}

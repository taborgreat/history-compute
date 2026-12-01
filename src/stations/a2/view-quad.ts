/**
 * Edison's quadruplex on the bench (v3): the same line, with a full set of
 * quadruplex apparatus at each end, mirrored.
 *
 *   per end:  two keys and their operators (front, outside)
 *             the pole changer and the transmitter they work
 *             the battery in two sections (short end, long end), the artificial line
 *             the polar relay and the neutral relay (two windings each)
 *             the repeating sounder, the two reading sounders and their clerks (front, inside)
 *
 * Everything moves from the model. Inside: the current in the line (amber) and
 * in every local circuit (blue), the fields. The neutral relays' kicks are
 * counted on the HUD.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView, PersonFigure } from '../../contracts/view';
import { formatTimeOfDay, sec } from '../../core/time';
import { travelTime } from '../../core/carry';
import { buildBatteryView, type BatteryView } from '../../parts/battery/view';
import { buildKeyView, type KeyView } from '../../parts/key/view';
import { mat } from '../../parts/materials';
import { fmtAmps, type Relay } from '../../parts/relay/model';
import { buildRelayView, type RelayView } from '../../parts/relay/view';
import { buildSounderView, type SounderView } from '../../parts/sounder/view';
import { block, buildEarthPlate, buildPoleLine, type V3 } from '../../parts/wire/view';
import { DELIVER_KM } from './common';
import type { EndId, QuadModel, Side } from './quad';
import { Sounds } from '../../bench/sound-throttle';
import { Layer } from '../../bench/view-layer';
import { LINE_FLOW, LOCAL_FLOW, placeLabel, prompter, TelegramBlank } from './view-shared';
import './a2.css';

const Y = 0.003;
const LOCAL_REF = 0.4;

export function buildQuadView(ctx: ViewContext, model: QuadModel): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];
  const layer = new Layer(stage, 'quadruplex');
  const lineRef = 0.03;
  const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const run = (a: THREE.Object3D | V3, via: [number, number][], b: THREE.Object3D | V3, current: () => number, local: boolean, y = Y) => {
    layer.group.updateMatrixWorld(true);
    const pa = a instanceof THREE.Object3D ? at(a) : new THREE.Vector3(...a);
    const pb = b instanceof THREE.Object3D ? at(b) : new THREE.Vector3(...b);
    return layer.wire([[pa.x, pa.y, pa.z], [pa.x, y, pa.z], ...via.map(([x, z]) => [x, y, z] as V3), [pb.x, y, pb.z], [pb.x, pb.y, pb.z]], {
      current,
      iRef: local ? LOCAL_REF : lineRef,
      color: local ? LOCAL_FLOW : LINE_FLOW,
      material: local ? 'wire-silk-green' : 'rubber',
    });
  };
  const contactI = (r: Relay, kind: 'NO' | 'NC') => () => r.contacts.list.filter((c) => c.kind === kind).reduce((s, c) => s + Math.abs(c.sw.current), 0);

  // the line on its poles, between the two ends
  const pl = layer.part(
    buildPoleLine(stage, () => model.line, {
      from: [-0.28, 0, -0.52],
      to: [0.28, 0, -0.52],
      poles: 4,
      current: () => model.line.current,
      iRef: lineRef,
      label: `${Math.round(model.config.miles)} miles · ${Math.round(model.line.ohms)} Ω · four telegrams`,
    }),
    [0, 0, 0],
  );
  offs.push(model.changed.on(() => pl.setLabel(`${Math.round(model.config.miles)} miles · ${Math.round(model.line.ohms)} Ω · four telegrams`)));

  interface EndView {
    keys: Record<Side, KeyView>;
    pc: RelayView;
    tr: RelayView;
    polar: RelayView;
    neutral: RelayView;
    bug: SounderView;
    sounders: Record<Side, SounderView>;
    short: BatteryView;
    long: BatteryView;
  }

  const buildEnd = (id: EndId): EndView => {
    const e = model.ends[id];
    const sx = id === 'W' ? -1 : 1;
    const P = (x: number, z: number): V3 => [sx * x, 0, z];
    const face = sx < 0 ? 0 : Math.PI; // parts read left to right from the outside in
    placeLabel(stage, layer, e.place, [sx * 0.8, 0.36, -0.2]);

    const handOn = (side: Side) => (d: boolean) => {
      if (id === 'W' && side === 'polar') return model.press(d);
      model.channels.find((c) => c.from === id && c.side === side)?.auto.stop();
      e.keys[side].press(d);
    };
    const keys = {
      polar: layer.part(buildKeyView(stage, e.keys.polar, { onPress: handOn('polar'), current: () => e.poleChanger.coils[0].current, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(0.98, 0.14), face),
      neutral: layer.part(buildKeyView(stage, e.keys.neutral, { onPress: handOn('neutral'), current: () => e.transmitter.coils[0].current, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(0.98, 0.4), face),
    };
    // the apparatus is named in the Inside lens; in Use only your own two keys carry a tag
    const tag = (o: THREE.Object3D, text: string, dy = 0.08, always = false) => {
      const l = stage.label(o, text, { offset: [0, dy, 0], className: 'a2-tag', inside: !always });
      layer.own(() => l.dispose());
    };
    tag(keys.polar.object, id === 'W' ? 'polar key (yours) · space' : 'polar key', 0.08, id === 'W');
    tag(keys.neutral.object, id === 'W' ? 'neutral key · N' : 'neutral key', 0.08, id === 'W');
    const pc = layer.part(buildRelayView(stage, e.poleChanger, { name: `${id}-pole-changer`, scale: 0.7, coilCircuit: 'the polar key', contactCircuit: 'the battery to the line', coilRef: LOCAL_REF, contactRef: lineRef, coilColor: LOCAL_FLOW, contactColor: LINE_FLOW, labels: false }), P(0.74, 0.12), face);
    const tr = layer.part(buildRelayView(stage, e.transmitter, { name: `${id}-transmitter`, scale: 0.7, coilCircuit: 'the neutral key', contactCircuit: 'short or long battery', coilRef: LOCAL_REF, contactRef: lineRef, coilColor: LOCAL_FLOW, contactColor: LINE_FLOW, labels: false }), P(0.74, 0.38), face);
    tag(pc.object, 'pole changer', 0.07);
    tag(tr.object, 'transmitter', 0.07);
    const short = layer.part(buildBatteryView(stage, e.short, { title: 'short end', maxWidth: 0.14, maxDepth: 0.1, iRef: lineRef }), P(1.06, -0.34));
    const long = layer.part(buildBatteryView(stage, e.long, { title: 'long end', maxWidth: 0.24, maxDepth: 0.14, iRef: lineRef }), P(0.84, -0.34));
    const polar = layer.part(buildRelayView(stage, e.polarRelay, { name: `${id}-polar-relay`, polar: true, scale: 0.85, coilCircuit: 'the line (two windings)', contactCircuit: 'polar-side sounder', coilRef: lineRef, contactRef: LOCAL_REF, coilColor: LINE_FLOW, contactColor: LOCAL_FLOW }), P(0.56, -0.12), face);
    const neutral = layer.part(buildRelayView(stage, e.neutralRelay, { name: `${id}-neutral-relay`, scale: 0.85, coilCircuit: 'the line (two windings)', contactCircuit: 'repeating sounder', coilRef: lineRef, contactRef: LOCAL_REF, coilColor: LINE_FLOW, contactColor: LOCAL_FLOW }), P(0.34, -0.12), face);
    tag(polar.object, 'polar relay', 0.1);
    tag(neutral.object, 'neutral relay', 0.1);
    const art = block(0.12, 0.03, 0.07, 'mahogany');
    art.position.set(...P(0.5, -0.36));
    for (let i = 0; i < 6; i++) {
      const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), mat('brass'));
      stud.position.set(-0.045 + i * 0.018, 0.032, 0.015);
      art.add(stud);
    }
    layer.add(art);
    tag(art, 'artificial line', 0.06);
    stage.tagPart(art, 'wire', () => ({ 'artificial line': `${Math.round(e.artificialLine.ohms)} Ω`, 'balances the line at': `${Math.round(model.balancingOhms())} Ω`, current: fmtAmps(e.artificialLine.current) }));
    const bug = layer.part(buildSounderView(stage, e.bugTrap, { name: `${id}-repeating-sounder`, scale: 0.8, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(0.2, -0.12), face);
    tag(bug.object, 'repeating sounder', 0.07);
    const sounders = {
      polar: layer.part(buildSounderView(stage, e.sounders.polar, { name: `${id}-polar-sounder`, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(0.5, 0.14), face),
      neutral: layer.part(buildSounderView(stage, e.sounders.neutral, { name: `${id}-neutral-sounder`, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(0.5, 0.4), face),
    };
    const earth = buildEarthPlate();
    earth.position.set(...P(1.2, -0.48));
    layer.add(earth);
    const eTop: V3 = [sx * 1.2, 0.004, -0.48];

    // the main circuit: battery in two sections → transmitter → pole changer → the relays' windings → line, and the artificial line
    const tapI = () => e.short.current;
    run(short.plus, [[sx * 0.96, -0.24]], long.minus, tapI, false);
    run(long.plus, [[sx * 0.7, -0.24], [sx * 0.7, 0.36]], tr.posts.contactB, () => e.long.current, false);
    run(short.plus, [[sx * 0.96, 0.3]], tr.posts.contactA, () => e.compensation.current, false);
    run(tr.posts.contactA, [[sx * 0.66, 0.36], [sx * 0.66, 0.16]], pc.posts.contactA, contactI(e.transmitter, 'NO'), false);
    run(short.minus, [[sx * 1.12, 0.06], [sx * 0.8, 0.06]], pc.posts.contactB, () => e.short.current, false);
    run(pc.posts.contactB, [[sx * 0.8, -0.04], [sx * 1.2, -0.04]], eTop, () => Math.abs(e.poleChanger.contacts.list.find((c) => c.sw.name.includes('earth') && c.sw.closed)?.sw.current ?? 0), false);
    run(pc.posts.contactA, [[sx * 0.64, 0.02], [sx * 0.64, -0.1]], polar.posts.coilA, () => e.polarRelay.coils[0].current, false);
    run(polar.posts.coilB, [[sx * 0.4, -0.2]], neutral.posts.coilA, () => e.polarRelay.coils[0].current, false);
    const ls = id === 'W' ? pl.start : pl.end;
    layer.group.updateMatrixWorld(true);
    const nb = at(neutral.posts.coilB);
    layer.wire([[nb.x, nb.y, nb.z], [nb.x, Y, nb.z], [nb.x, Y, -0.46], [ls.x, Y, -0.46], [ls.x, ls.y, ls.z]], { current: () => model.line.current * -sx, iRef: lineRef, color: LINE_FLOW, material: 'wire-insulated' });
    // the artificial-line windings and the rheostat, to earth
    run(polar.posts.coilA, [[sx * 0.62, -0.26], [sx * 0.5, -0.26]], [sx * 0.5, 0.03, -0.36], () => e.artificialLine.current, false, 0.006);
    run([sx * 0.44, 0.03, -0.36], [[sx * 0.44, -0.5], [sx * 1.1, -0.5]], eTop, () => e.artificialLine.current, false, 0.006);

    // local circuits: keys → pole changer and transmitter; relays → sounders (each with its own cell)
    const cell = (x: number, z: number, i: number) => layer.part(buildBatteryView(stage, i < 2 ? (i === 0 ? localOf(e.poleChanger) : localOf(e.transmitter)) : localCells(e, i), { maxWidth: 0.06, maxDepth: 0.06, iRef: LOCAL_REF, color: LOCAL_FLOW }), P(x, z));
    const kc = [cell(1.16, 0.0, 0), cell(1.16, 0.27, 1)];
    run(kc[0].plus, [], keys.polar.posts.a, () => e.keys.polar.isDown ? e.poleChanger.coils[0].current : 0, true);
    run(keys.polar.posts.b, [[sx * 0.82, 0.18]], pc.posts.coilA, () => e.poleChanger.coils[0].current, true);
    run(pc.posts.coilB, [[sx * 0.86, 0.04]], kc[0].minus, () => e.poleChanger.coils[0].current, true);
    run(kc[1].plus, [], keys.neutral.posts.a, () => e.transmitter.coils[0].current, true);
    run(keys.neutral.posts.b, [[sx * 0.82, 0.44]], tr.posts.coilA, () => e.transmitter.coils[0].current, true);
    run(tr.posts.coilB, [[sx * 0.86, 0.3]], kc[1].minus, () => e.transmitter.coils[0].current, true);
    const sc = [cell(0.63, 0.27, 2), cell(0.12, 0.02, 3), cell(0.63, 0.54, 4)];
    const polarI = () => e.sounders.polar.coil.current;
    const bugI = () => e.bugTrap.coil.current;
    const neutralI = () => e.sounders.neutral.coil.current;
    run(sc[0].plus, [[sx * 0.6, 0.0]], polar.posts.contactA, polarI, true);
    run(polar.posts.contactB, [[sx * 0.46, 0.02]], sounders.polar.posts.a, polarI, true);
    run(sounders.polar.posts.b, [[sx * 0.56, 0.27]], sc[0].minus, polarI, true);
    run(sc[1].plus, [[sx * 0.3, 0.02]], neutral.posts.contactA, bugI, true);
    run(neutral.posts.contactB, [[sx * 0.27, -0.04]], bug.posts.a, bugI, true);
    run(bug.posts.b, [[sx * 0.14, -0.04]], sc[1].minus, bugI, true);
    run(sc[2].plus, [[sx * 0.24, 0.54], [sx * 0.24, -0.02]], bug.posts.a, neutralI, true, 0.006);
    run(bug.posts.b, [[sx * 0.4, 0.3]], sounders.neutral.posts.a, neutralI, true, 0.006);
    run(sounders.neutral.posts.b, [[sx * 0.56, 0.54]], sc[2].minus, neutralI, true);
    return { keys, pc, tr, polar, neutral, bug, sounders, short, long };
  };
  /** The model gives each local circuit its own one-cell battery; find the one behind a magnet's coil. */
  const localOf = (r: Relay) => batteryIn(r.coils[0].circuit);
  const localCells = (e: QuadModel['ends']['W'], i: number) => batteryIn([e.sounders.polar, e.bugTrap, e.sounders.neutral][i - 2].coil.circuit);
  const batteryIn = (c: import('../../core/circuit').Circuit) => {
    const b = cellsByCircuit.get(c);
    if (!b) throw new Error('no local battery in ' + c.name);
    return b;
  };
  // index the local batteries the model built (one per local circuit)
  const cellsByCircuit = new Map<import('../../core/circuit').Circuit, import('../../parts/battery/model').CellBattery>();
  for (const e of [model.ends.W, model.ends.B]) for (const b of e.localBatteries) cellsByCircuit.set(b.circuit, b);

  const views = { W: buildEnd('W'), B: buildEnd('B') };
  layer.setInside(stage.mode === 'inside');
  stage.applyCasings();

  // sounds
  for (const e of [model.ends.W, model.ends.B]) {
    for (const s of [e.sounders.polar, e.sounders.neutral]) offs.push(s.magnet.struck.on((side) => sounds.play(side === 'front' ? 'click' : 'clack', { volume: 0.45 }, s.name)));
    for (const r of [e.polarRelay, e.neutralRelay]) offs.push(r.magnet.struck.on(() => sounds.play('relay', { volume: 0.15 }, r.name)));
  }
  offs.push(model.keyFor().pressed.on(() => sounds.play('key-down', { volume: 0.6 })));
  offs.push(model.keyFor().released.on(() => sounds.play('key-up', { volume: 0.5 })));

  // ---- the people: an operator at each key, a clerk at each sounder ------------------------------------------
  const figs: PersonFigure[] = [];
  const person = (name: string, role: string, p: V3, yaw: number) => {
    const f = people.figure({ name, role, position: p, scale: 0.85, label: false });
    f.setSeated(true);
    f.object.rotation.y = yaw;
    figs.push(f);
    return f;
  };
  for (const id of ['W', 'B'] as EndId[]) {
    const e = model.ends[id];
    const sx = id === 'W' ? -1 : 1;
    const inward = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const [side, z] of [
      ['polar', 0.16],
      ['neutral', 0.42],
    ] as [Side, number][]) {
      const op = person(id === 'W' && side === 'polar' ? 'you' : `${e.place} ${side} operator`, 'operator', [sx * 1.16, 0, z], inward);
      op.do('key', { drive: () => e.keys[side].lever.at() });
      const cl = person(`${e.place} ${side}-side clerk`, 'clerk', [sx * 0.33, 0, z + 0.02], -inward);
      cl.do('listen', { drive: () => e.sounders[side].lever.at() });
    }
  }
  const youLabel = stage.label(figs[0].object, 'you', { offset: [0, 0.27, 0], className: 'person-label' });
  const boyHome: V3 = [0.02, 0, -0.36];
  const boy = people.figure({ name: 'a messenger boy', role: 'messenger boy', position: boyHome, scale: 0.85 });
  boy.object.rotation.y = 0;
  const blank = new TelegramBlank(stage, 'Baltimore');
  blank.surface.mesh.position.set(0.22, 0.0008, 0.3);
  blank.surface.mesh.rotation.z = 0.1;
  stage.root.add(blank.surface.mesh);
  let journey: JourneyView | null = null;
  let boyState: 'home' | 'out' | 'away' | 'back' = 'home';

  // ---- cameras ------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.98, 1.4], target: [0, 0.0, -0.05] });
  stage.addView('Washington end', { position: [-0.72, 0.5, 0.86], target: [-0.72, 0.04, -0.02] });
  stage.addView('Baltimore end', { position: [0.72, 0.5, 0.86], target: [0.72, 0.04, -0.02] });
  stage.addView('The Baltimore relays', { position: [0.45, 0.22, 0.2], target: [0.45, 0.04, -0.12] });
  stage.addView('Your keys', { position: [-0.86, 0.22, 0.62], target: [-0.9, 0.03, 0.27] });
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Quadruplex · four on one wire', corner: 'br' });
  panel.classList.add('a2-hud');
  const updatePrompt = prompter(panel, courier, () => model.config.variant);
  const setLine = hud.readout(panel, 'Line current', '0 mA');
  const chBox = document.createElement('div');
  chBox.className = 'a2-channels';
  panel.append(chBox);
  const setKicks = hud.readout(panel, 'Kicks ridden over', '0');
  const setPhase = hud.readout(panel, 'Yours', '');
  const autoBtn = hud.button(panel, 'Let the operators send', () => (model.autoRunning ? model.stopAuto() : model.sendAll()), { primary: true });
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="a2-legend">
    <div><span class="dot" style="background:#ffb347"></span>current in the line and the batteries' circuit</div>
    <div><span class="dot" style="background:#6fd3ff"></span>current in a local circuit</div>
    <div><span class="dot" style="background:#9d7bff"></span>the magnetic field of a coil</div>
    <div class="a2-hint">Click any part for its rule.</div></div>`;

  stage.keys.on(' ', { down: (e) => !e.repeat && model.press(true), up: () => model.press(false) });
  const wNeutral = model.channels[1];
  stage.keys.on('n', {
    down: (e) => {
      if (e.repeat) return;
      wNeutral.auto.stop();
      model.ends.W.keys.neutral.press(true);
    },
    up: () => model.ends.W.keys.neutral.press(false),
  });
  const onMode = (m: string) => {
    layer.setInside(m === 'inside');
    legend.style.display = m === 'inside' ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  let lastSim = sim.now;
  let hudAt = 0;
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      sounds.setRate(dt > 0 ? simDt / dt : 0);
      layer.update(Math.min(simDt, dt * 3));
      const d = model.desk;
      const out = d.phase === 'with the boy' || d.phase === 'delivered';
      blank.set(out ? '' : d.receivedHere ? (courier.message?.received ?? '') : '');
      if (d.phase === 'with the boy' && boyState === 'home') {
        boyState = 'out';
        boy.do('carry');
        boy.walkTo(0.3, 0.68, sec(2.5));
        journey?.dispose();
        journey = people.journey({ from: 'the Baltimore office', to: 'your friend', km: DELIVER_KM, by: 'messenger-boy', departsAt: d.boyDeparts!, arrivesAt: d.boyArrives!, position: [-0.22, 0, 0.58] });
      }
      if (boyState === 'out' && !boy.walking) {
        boyState = 'away';
        boy.setVisible(false);
      }
      if (boyState === 'away' && d.deliveredAt !== null && sim.now > d.deliveredAt + travelTime(DELIVER_KM, 'messenger-boy')) {
        boyState = 'back';
        boy.setVisible(true);
        boy.walkTo(boyHome[0], boyHome[2], sec(2.5));
      }
      if (boyState === 'back' && !boy.walking) {
        boyState = 'home';
        boy.do('idle');
      }
      const now = performance.now();
      if (now - hudAt > 90) {
        hudAt = now;
        updatePrompt();
        setLine(fmtAmps(model.lineCurrent.value));
        const rows: string[] = [];
        model.channels.forEach((ch, i) => {
          const total = Array.from(ch.traffic ? ch.traffic.text : (courier.message?.text ?? '')).length;
          const sent = ch.traffic ? ch.traffic.sent : (courier.message?.sent ?? 0);
          rows.push(`${i === 0 ? 'yours  ' : ''}${ch.from}→${ch.to} ${ch.side === 'polar' ? 'pole ' : 'power'} ${String(sent).padStart(3)}/${total}  ${ch.clerk.copy.slice(-9)}`);
        });
        chBox.textContent = rows.join('\n');
        setKicks(String(model.kicks.W + model.kicks.B));
        const tod = (t: number | null) => (t === null ? '' : (() => { const h = sim.timeOfDay(t); return h === null ? '' : ` at ${formatTimeOfDay(h)}`; })());
        setPhase(d.phase === 'with the boy' ? `with the messenger boy, arrives${tod(d.boyArrives)}` : d.phase === 'delivered' ? `delivered${tod(d.deliveredAt)}` : d.phase === 'finishing' ? 'the clerk is enveloping it' : d.phase === 'sending' ? 'going down the wire' : 'on your desk');
        autoBtn.textContent = model.autoRunning ? 'Stop your operator' : 'Let the operators send';
      }
    },
    dispose() {
      for (const off of offs) off();
      journey?.dispose();
      youLabel.dispose();
      layer.dispose();
      void views;
    },
  };
}

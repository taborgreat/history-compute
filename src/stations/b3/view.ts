/**
 * B3's bench: your house on the left (a candlestick telephone with a dial on
 * its base, or in v1 La Porte's push buttons and a magneto), your friend's
 * house on the right, and between them, at the back, the exchange: no
 * operator, only a Strowger switch (v3: a first selector and three
 * connectors) and its relays, opened up. Wires run from each house to it.
 *
 * Use it: click your receiver to lift it, click the dial's holes (or type the
 * digits), hold H to press the hook down (a tap), or in v1 press the buttons;
 * the HUD has the same, and "Call 47" lets your hand do it at a person's pace.
 */
import * as THREE from 'three';
import { Sounds } from '../../bench/sound-throttle';
import type { StationView, ViewContext } from '../../contracts/station';
import { sec } from '../../core/time';
import { buildDialView, type DialView } from '../../parts/dial/view';
import { FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildRelayView, type RelayView } from '../../parts/relay/view';
import type { Relay } from '../../parts/relay/model';
import type { ConnectorRelaySet } from '../../parts/selector/circuits';
import { StrowgerSwitch } from '../../parts/selector/model';
import { buildSelectorView, type SelectorView } from '../../parts/selector/view';
import { buildBellBoxView, buildCandlestickView, type BellBoxView, type CandlestickView } from '../../parts/telephone/view';
import { block, WireRun, type V3 } from '../../parts/wire/view';
import { h, clear } from '../../ui/dom';
import { BUSY_LINE } from './common';
import type { ExchangeModel } from './model';
import './b3.css';

const YOU_PHONE: V3 = [-0.82, 0, 0.26];
const YOU_BELL: V3 = [-1.08, 0, 0.02];
const YOU_SEAT: V3 = [-1.0, 0, 0.3];
const BUTTONS: V3 = [-0.62, 0, 0.32];
const FRIEND_PHONE: V3 = [0.84, 0, 0.26];
const FRIEND_BELL: V3 = [1.1, 0, 0.02];
const FRIEND_CHAIR: V3 = [1.0, 0, 0.5];
const FRIEND_AT_PHONE: V3 = [0.98, 0, 0.3];
const EXCHANGE_Z = -0.3;
/** The switches are drawn half as big again as life, so each step shows (named in the Then panel). */
const SW_SCALE = 1.5;

interface Board {
  object: THREE.Group;
  views: RelayView[];
  tags: { relay: Relay; set: (t: string) => void; el: HTMLElement; letter: string }[];
}

export function buildB3View(ctx: ViewContext, model: ExchangeModel): StationView {
  const { stage, hud, audio, people, sim, courier } = ctx;
  const ex = model.ex;
  const v = model.version;
  const root = new THREE.Group();
  root.name = 'b3-bench';
  stage.root.add(root);
  const labels: { dispose(): void }[] = [];
  const offs: (() => void)[] = [];
  const place = <T extends { object: THREE.Object3D }>(view: T, at: V3, rotY = 0): T => {
    view.object.position.set(...at);
    view.object.rotation.y = rotY;
    root.add(view.object);
    return view;
  };
  const tag = (at: V3, text: string, className = 'b3-place', inside = false) => {
    const a = new THREE.Object3D();
    a.position.set(...at);
    root.add(a);
    const l = stage.label(a, text, { className, inside });
    labels.push(l);
    return l;
  };

  // ---- the telephones ------------------------------------------------------------------------------------------
  const yourPhone: CandlestickView = place(
    buildCandlestickView(stage, ex.you, { name: 'telephone', scale: 0.9, onReceiver: () => model.toggleReceiver(), liftedAt: [-0.1, 0.27, 0.08], liftedTilt: 0.7 }),
    YOU_PHONE,
  );
  const yourBell: BellBoxView = place(buildBellBoxView(stage, ex.you, { name: v === 'v1' ? 'magneto' : 'your-bell', onCrank: v === 'v1' ? (d) => model.crank(d) : undefined, plate: 'Your telephone' }), YOU_BELL, 0.35);
  const friendPhone: CandlestickView = place(buildCandlestickView(stage, ex.friend, { name: 'friend-telephone', scale: 0.9, liftedAt: [0.1, 0.27, 0.08], liftedTilt: -0.7 }), FRIEND_PHONE);
  const friendBell: BellBoxView = place(buildBellBoxView(stage, ex.friend, { name: 'friend-bell', plate: `No. ${model.friendNumber}` }), FRIEND_BELL, -0.35);
  tag([-0.9, 0.42, 0.0], 'Your house');
  tag([0.92, 0.42, 0.0], `Your friend’s house · No. ${model.friendNumber}`);

  // the dial on the front of your telephone's base (v2, v3)
  let dialView: DialView | null = null;
  if (ex.dial) {
    dialView = buildDialView(stage, ex.dial, { name: 'dial', radius: 0.036, onDial: (d) => model.dialDigit(d) });
    dialView.object.position.set(0, 0.03, 0.058);
    dialView.object.rotation.x = -0.6;
    yourPhone.object.add(dialView.object);
    const hint = stage.label(yourPhone.object, 'click the receiver, then the dial', { offset: [0.0, 0.34, 0], className: 'b3-hint' });
    labels.push(hint);
  }

  // v1: La Porte's push buttons, on a small box beside the telephone
  const buttonMeshes: { mesh: THREE.Mesh; key: 'tens' | 'units' | 'release' | null; rest: number }[] = [];
  if (v === 'v1') {
    const box = new THREE.Group();
    box.name = 'push-buttons';
    box.position.set(...BUTTONS);
    box.rotation.y = -0.25;
    root.add(box);
    box.add(block(0.15, 0.05, 0.09, 'walnut'));
    const keys: { key: 'tens' | 'units' | 'release' | null; label: string; x: number; color: number }[] = [
      { key: null, label: 'hundreds (not used)', x: -0.05, color: 0x5d5a55 },
      { key: 'tens', label: 'tens', x: -0.017, color: 0xe7ddc6 },
      { key: 'units', label: 'units', x: 0.017, color: 0xe7ddc6 },
      { key: 'release', label: 'release', x: 0.05, color: 0xa33a2c },
    ];
    for (const k of keys) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 18), new THREE.MeshStandardMaterial({ color: k.color, roughness: 0.4 }));
      m.position.set(k.x, 0.056, 0.01);
      m.castShadow = true;
      box.add(m);
      buttonMeshes.push({ mesh: m, key: k.key, rest: 0.056 });
      if (k.key) {
        const key = k.key;
        stage.interact(m, { onDown: () => model.key(key, true), onUp: () => model.key(key, false), cursor: 'pointer' });
      }
    }
    stage.tagPart(box, 'selector', () => ({ 'push buttons': 'one wire each to a magnet at the exchange', ...model.ex.direct!.state() }), { name: 'Push buttons (La Porte, 1892)', rule: 'Each button closes its own wire to the exchange: the tens button works the switch’s vertical magnet, the units button its rotary magnet, the release button its release magnet. Press the tens button as many times as the first digit, then the units button as many times as the second, then ring with the magneto. Press release when the call is over.' });
    labels.push(stage.label(box, 'buttons: hundreds (unused) · tens · units · release', { offset: [0, 0.1, 0], className: 'b3-hint' }));
  }

  // ---- the exchange ----------------------------------------------------------------------------------------------
  const exch = new THREE.Group();
  exch.name = 'exchange';
  root.add(exch);
  const RACK_W = v === 'v3' ? 1.5 : 1.0;
  const shelf = block(RACK_W, 0.02, 0.3, 'selector-frame');
  shelf.position.set(0, 0, EXCHANGE_Z);
  exch.add(shelf);
  for (const x of [-RACK_W / 2 + 0.01, RACK_W / 2 - 0.01]) {
    const up = block(0.02, 0.5, 0.02, 'selector-frame');
    up.position.set(x, 0, EXCHANGE_Z - 0.14);
    exch.add(up);
  }
  const topBar = block(RACK_W, 0.03, 0.02, 'selector-frame');
  topBar.position.set(0, 0.5, EXCHANGE_Z - 0.14);
  exch.add(topBar);
  tag([0, 0.03, EXCHANGE_Z + 0.17], v === 'v1' ? 'The exchange at La Porte: no operator' : 'The exchange: no operator');

  const relayBoard = (name: string, relays: { relay: Relay; letter: string; what: string }[], at: V3, perRow = 3, pitch = 0.085): Board => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(...at);
    exch.add(g);
    const rows = Math.ceil(relays.length / perRow);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(perRow * pitch + 0.02, rows * 0.065 + 0.02, 0.008), mat('enamel-black'));
    plate.position.set(((perRow - 1) * pitch) / 2, 0.003, -0.02 - ((rows - 1) * 0.065) / 2);
    plate.rotation.x = -Math.PI / 2;
    g.add(plate);
    const views: RelayView[] = [];
    const tags: Board['tags'] = [];
    relays.forEach((r, i) => {
      const view = buildRelayView(stage, r.relay, { name: `${name}-${r.letter}`, scale: 0.42, labels: false, title: r.what });
      view.object.position.set((i % perRow) * pitch, 0.008, -Math.floor(i / perRow) * 0.065);
      g.add(view.object);
      views.push(view);
      const a = new THREE.Object3D();
      a.position.set((i % perRow) * pitch, 0.045, -Math.floor(i / perRow) * 0.065);
      g.add(a);
      const l = stage.label(a, r.letter, { className: 'b3-relay' });
      labels.push(l);
      tags.push({ relay: r.relay, set: l.set, el: l.el, letter: r.letter });
    });
    return { object: g, views, tags };
  };
  const connectorRelays = (c: ConnectorRelaySet) => [
    { relay: c.A, letter: 'A', what: 'line relay A: follows your line' },
    { relay: c.B, letter: 'B', what: 'hold relay B: slow to release' },
    { relay: c.C, letter: 'C', what: 'series relay C: holds through a train' },
    { relay: c.D, letter: 'D', what: 'rotary series relay D' },
    { relay: c.T, letter: 'T', what: 'switching relay T' },
    { relay: c.BY, letter: 'BY', what: 'busy relay BY' },
  ];

  const selectors: { view: SelectorView; sw: StrowgerSwitch }[] = [];
  const boards: Board[] = [];
  const mark = (level: number, contact: number, local: string) => {
    const n = StrowgerSwitch.digits(level, contact);
    return n === local ? FLOW.mark : n === BUSY_LINE ? FLOW.error : null;
  };
  const friendLocal = model.friendNumber.slice(-2);
  let mainSelectorAt: V3 = [0, 0, EXCHANGE_Z];
  if (v === 'v1') {
    const sv = buildSelectorView(stage, ex.direct!, { name: 'selector', scale: SW_SCALE, title: 'your switch', mark: (l, c) => mark(l, c, friendLocal) });
    place(sv, [0, 0.012, EXCHANGE_Z]);
    selectors.push({ view: sv, sw: ex.direct! });
    mainSelectorAt = [0, 0, EXCHANGE_Z];
  } else if (v === 'v2') {
    const c = ex.connectors[0];
    const sv = buildSelectorView(stage, c.sw, { name: 'selector', scale: SW_SCALE, title: 'your connector', mark: (l, cc) => mark(l, cc, friendLocal) });
    place(sv, [-0.14, 0.012, EXCHANGE_Z]);
    selectors.push({ view: sv, sw: c.sw });
    mainSelectorAt = [-0.14, 0, EXCHANGE_Z];
    boards.push(relayBoard('relay-set', connectorRelays(c), [0.08, 0.012, EXCHANGE_Z + 0.08], 6));
  } else {
    const gs = ex.first!;
    const sv = buildSelectorView(stage, gs.sw, { name: 'first-selector', scale: SW_SCALE, title: 'first selector', mark: (l, c) => (l === 2 && c <= 3 ? FLOW.signal : null), readoutLift: 0 });
    place(sv, [-0.52, 0.012, EXCHANGE_Z]);
    selectors.push({ view: sv, sw: gs.sw });
    mainSelectorAt = [-0.52, 0, EXCHANGE_Z];
    boards.push(
      relayBoard(
        'relay-set',
        [
          { relay: gs.A, letter: 'A', what: 'line relay A' },
          { relay: gs.B, letter: 'B', what: 'hold relay B' },
          { relay: gs.C, letter: 'C', what: 'series relay C' },
          { relay: gs.H, letter: 'H', what: 'switching relay H: stops the hunt' },
        ],
        [-0.98, 0.012, EXCHANGE_Z + 0.26],
        4,
      ),
    );
    const connectorsGroup = new THREE.Group();
    connectorsGroup.name = 'connectors';
    exch.add(connectorsGroup);
    ex.connectors.forEach((c, k) => {
      const held = ex.others.find((x) => x.connector === c);
      const cv = buildSelectorView(stage, c.sw, { name: `connector-${k + 1}`, scale: SW_SCALE, title: held ? `connector ${k + 1} (in use)` : `connector ${k + 1}`, mark: (l, cc) => mark(l, cc, friendLocal), labels: k === 2, readoutLift: k % 2 === 0 ? 0.045 : 0 });
      cv.object.position.set(-0.2 + k * 0.3, 0.012, EXCHANGE_Z - (k % 2) * 0.04);
      connectorsGroup.add(cv.object);
      selectors.push({ view: cv, sw: c.sw });
    });
    boards.push(relayBoard('relay-set-connector', connectorRelays(ex.connectors[2]), [0.38, 0.012, EXCHANGE_Z + 0.26], 6));
    tag([-0.52, 0.5, EXCHANGE_Z], 'level 2: trunks to the 200s', 'b3-tag', true);
  }
  // the ringing machine (v2, v3)
  if (ex.friendLine) {
    const m = block(0.08, 0.06, 0.06, 'enamel-green');
    m.position.set(v === 'v3' ? 0.66 : 0.42, 0.012, EXCHANGE_Z - 0.06);
    m.name = 'ringing-machine';
    exch.add(m);
    stage.tagPart(m, 'ringer', () => ({ 'ringing machine': ex.friendLine!.machine.active ? (ex.friendLine!.machine.ringing.value ? 'ringing (2 s on)' : 'between rings (4 s off)') : 'stopped', 'ring trip (F)': ex.friendLine!.F.side === 'front' ? 'tripped: answered' : 'waiting' }), { name: 'Ringing machine', rule: 'An alternating current, 20 times a second, switched on for two seconds and off for four, put on a line through the switching relay; the ring-trip relay F feels the receiver come up and cuts it off.' });
    labels.push(stage.label(m, 'ringing machine', { offset: [0, 0.09, 0], inside: true, className: 'b3-tag' }));
  }
  stage.root.updateMatrixWorld(true);

  // ---- the wires: your line, your friend's line ----------------------------------------------------------------------------
  const runs: WireRun[] = [];
  const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const lay = (pts: V3[], current: () => number, color: THREE.ColorRepresentation, iRef = 0.06, material: string | null = 'wire-insulated') => {
    const r = new WireRun({ points: pts, current, iRef, color, radius: 0.0014, material });
    root.add(r.object);
    runs.push(r);
    return r;
  };
  const yt = wp(yourPhone.terminal);
  const ft = wp(friendPhone.terminal);
  const sw0 = mainSelectorAt;
  const zLane = EXCHANGE_Z + 0.16;
  if (v === 'v1') {
    const w = ex.wires!;
    const lanes: [() => number, number, THREE.ColorRepresentation][] = [
      [w.tens, 0, FLOW.current],
      [w.units, 1, FLOW.current],
      [w.release, 2, FLOW.error],
      [w.talk, 3, FLOW.signal],
    ];
    for (const [cur, k, col] of lanes) {
      const dz = k * 0.012;
      lay(
        [
          [BUTTONS[0], 0.004, BUTTONS[2] - 0.04],
          [BUTTONS[0], 0.004, zLane - dz],
          [sw0[0] + 0.02 - k * 0.012, 0.004, zLane - dz],
          [sw0[0] + 0.02 - k * 0.012, 0.014, EXCHANGE_Z + 0.06],
        ],
        () => Math.abs(cur()),
        col,
        k === 3 ? 0.012 : 0.4,
      );
    }
  } else {
    const lineCur = () => Math.abs(ex.you.current);
    lay(
      [
        [yt.x, yt.y, yt.z],
        [yt.x, 0.004, yt.z - 0.05],
        [yt.x + 0.1, 0.004, zLane],
        [sw0[0] - 0.02, 0.004, zLane],
        [sw0[0] - 0.02, 0.014, EXCHANGE_Z + 0.06],
      ],
      lineCur,
      FLOW.current,
    );
  }
  const friendCur = () => (ex.friendLine ? Math.abs(ex.friend.current) : Math.abs(ex.wires?.talk() ?? 0));
  const exitX = v === 'v3' ? 0.44 : 0.1;
  lay(
    [
      [exitX, 0.014, EXCHANGE_Z + 0.06],
      [exitX, 0.004, zLane + 0.02],
      [ft.x - 0.1, 0.004, zLane + 0.02],
      [ft.x, 0.004, ft.z - 0.05],
      [ft.x, ft.y, ft.z],
    ],
    friendCur,
    FLOW.current,
  );
  // the ringing current on your friend's line (green dots)
  if (ex.friend.ringer)
    lay(
      [
        [exitX + 0.01, 0.006, EXCHANGE_Z + 0.06],
        [exitX + 0.01, 0.006, zLane + 0.035],
        [FRIEND_BELL[0] - 0.12, 0.006, zLane + 0.035],
        [FRIEND_BELL[0], 0.006, FRIEND_BELL[2] - 0.02],
      ],
      () => Math.abs(ex.friend.ringer!.coil.current),
      FLOW.mark,
      0.03,
      null,
    );

  // ---- people ------------------------------------------------------------------------------------------------------------
  const youFig = people.figure({ name: 'you', role: 'seated', position: YOU_SEAT }) as PersonFigureExt;
  youFig.setSeated(true);
  youFig.object.rotation.y = Math.PI / 2;
  const friendFig = people.figure({ name: 'your friend', role: 'seated', color: '#7a4f6d', position: FRIEND_CHAIR }) as PersonFigureExt;
  friendFig.setSeated(true);
  friendFig.object.rotation.y = -Math.PI * 0.8;
  friendFig.do('read');
  let youDoing = '';
  let friendState = 'chair';

  // ---- the HUD ------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: v === 'v1' ? 'Your telephone · La Porte, 1892' : 'Your telephone', corner: 'tl', className: 'b3-hud' });
  const status = h('div', { class: 'b3-status' });
  const msg = h('div', { class: 'b3-msg' });
  const row1 = h('div', { class: 'b3-row' });
  const liftBtn = h('button', { class: 'btn' }, 'Lift the receiver');
  liftBtn.addEventListener('click', () => model.toggleReceiver());
  const callBtn = h('button', { class: 'btn primary', title: 'Your hand does it: lift, dial at a person’s pace, wait for an answer, speak the message' }, `Call ${model.friendNumber}`);
  callBtn.addEventListener('click', () => model.callFriend());
  const speakBtn = h('button', { class: 'btn', title: 'Say the rest of the message' }, 'Speak the message');
  speakBtn.addEventListener('click', () => model.speakMessage());
  row1.append(liftBtn, callBtn, speakBtn);
  const row2 = h('div', { class: 'b3-row' });
  if (v !== 'v1') {
    const fast = h('button', { class: 'btn', title: 'Tap the digits on the hook with hardly a pause between them (receiver off)' }, `Tap ${model.friendNumber.slice(-2)} fast on the hook`);
    fast.addEventListener('click', () => {
      if (!ex.you.offHook) model.lift();
      sim.after(sec(0.6), () => model.tapNumber(model.friendNumber.slice(-2), 60_000));
    });
    const slow = h('button', { class: 'btn', title: 'The same taps with a proper pause between the digits' }, 'Tap with a pause');
    slow.addEventListener('click', () => {
      if (!ex.you.offHook) model.lift();
      sim.after(sec(0.6), () => model.tapNumber(model.friendNumber.slice(-2), 700_000));
    });
    row2.append(fast, slow);
  } else {
    for (const [k, label] of [
      ['tens', 'Tens'],
      ['units', 'Units'],
      ['release', 'Release'],
    ] as ['tens' | 'units' | 'release', string][]) {
      const b = h('button', { class: 'btn', title: `Press the ${k} button once` }, label);
      b.addEventListener('click', () => model.press(k));
      row2.append(b);
    }
    const crank = h('button', { class: 'btn', title: 'Turn the magneto for two seconds (or hold the space bar)' }, 'Ring');
    crank.addEventListener('click', () => {
      model.crank(true);
      sim.after(sec(2), () => model.crank(false));
    });
    row2.append(crank);
  }
  const hint = h('div', { class: 'b3-hint' }, v === 'v1' ? 'Keys: T tens, U units, R release, hold space to ring.' : 'Type the digits to dial; hold H to press the hook down (a tap).');
  panel.append(status, msg, row1, row2, hint);

  const xpanel = hud.panel({ title: 'The exchange', corner: 'tr', className: 'b3-hud' });
  const setSwitch = hud.readout(xpanel, 'Switch');
  const setDigits = hud.readout(xpanel, 'Digits sent');
  const relaysRow = h('div', { class: 'b3-relays' });
  if (v !== 'v1') xpanel.append(relaysRow);
  const setTrains = hud.readout(xpanel, 'Trains counted');

  // ---- your hands: keyboard ------------------------------------------------------------------------------------------------
  if (v === 'v1') {
    for (const [key, k] of [
      ['t', 'tens'],
      ['u', 'units'],
      ['r', 'release'],
    ] as [string, 'tens' | 'units' | 'release'][]) {
      let down = false;
      stage.keys.on(key, {
        down: () => {
          if (down) return;
          down = true;
          model.key(k, true);
        },
        up: () => {
          down = false;
          model.key(k, false);
        },
      });
    }
    let cranking = false;
    stage.keys.on(' ', {
      down: () => {
        if (cranking) return;
        cranking = true;
        model.crank(true);
      },
      up: () => {
        cranking = false;
        model.crank(false);
      },
    });
  } else {
    for (let d = 0; d <= 9; d++) stage.keys.on(String(d), { down: () => model.dialDigit(d) });
    let hookDown = false;
    stage.keys.on('h', {
      down: () => {
        if (hookDown) return;
        hookDown = true;
        model.pressHook(true);
      },
      up: () => {
        hookDown = false;
        model.pressHook(false);
      },
    });
  }

  // ---- Inside ------------------------------------------------------------------------------------------------------------------
  const partViews = [yourPhone, friendPhone, yourBell, friendBell, ...(dialView ? [dialView] : []), ...selectors.map((s) => s.view), ...boards.flatMap((b) => b.views)];
  stage.onMode((m) => {
    const on = m === 'inside';
    for (const p of partViews) p.setInside(on);
    for (const r of runs) r.setInside(on);
  });

  // ---- camera views ------------------------------------------------------------------------------------------------------------
  const sx = mainSelectorAt[0];
  stage.addView('The bench', { position: [0, 0.82, 1.3], target: [0, 0.12, -0.08] });
  stage.addView('The switch', { position: [sx + 0.3, 0.46, EXCHANGE_Z + 0.78], target: [sx, 0.2, EXCHANGE_Z] });
  stage.addView('The exchange', { position: [0, 0.6, 0.62], target: [0, 0.16, EXCHANGE_Z] });
  if (boards.length) stage.addView('The relays', { position: [boards[boards.length - 1].object.position.x + 0.05, 0.3, EXCHANGE_Z + 0.36], target: [boards[boards.length - 1].object.position.x + 0.05, 0.03, EXCHANGE_Z] });
  stage.addView('Your telephone', { position: [-0.62, 0.42, 0.72], target: [-0.86, 0.12, 0.1] });
  stage.addView('Your friend', { position: [0.66, 0.42, 0.72], target: [0.94, 0.12, 0.1] });
  stage.setView('The bench', false);

  // ---- sounds ------------------------------------------------------------------------------------------------------------------
  // the shared throttle, one for each shortest gap between two sounds of a kind (wall ms); none sound while the clock runs fast
  const sounds = { tick: new Sounds(audio, 25), step: new Sounds(audio, 20), release: new Sounds(audio, 60), bell: new Sounds(audio, 110) };
  offs.push(ex.lineMade.on((c) => !c.value && ex.you.offHook && sounds.tick.play('dial-tick', { volume: 0.5 })));
  for (const s of selectors) {
    offs.push(s.sw.stepped.on((st) => st.moved && sounds.step.play('ratchet', { volume: 0.35, pitch: st.motion === 'vertical' ? 0.9 : 1.15 })));
    offs.push(s.sw.releasing.on(() => sounds.release.play('thunk', { volume: 0.4 })));
  }
  if (ex.friend.ringer) offs.push(ex.friend.ringer.struck.on(() => sounds.bell.play('bell', { volume: 0.25 })));

  // ---- every frame -------------------------------------------------------------------------------------------------------------
  let lastKey = '';
  let lastSim = sim.now;
  const relayLetters = (c: ConnectorRelaySet | null) => (c ? c.relays().map((r) => ({ name: r.name.split(': ').pop()!.split(' ').pop()!, up: r.side === 'front' })) : []);
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      for (const s of Object.values(sounds)) s.setRate(dt > 0 ? simDt / dt : 0);
      for (const p of partViews) {
        p.update();
        (p as { step?: (dt: number) => void }).step?.(dt);
      }
      for (const r of runs) r.update(dt);
      for (const b of boards) for (const t of b.tags) t.el.classList.toggle('up', t.relay.side === 'front');
      for (const bm of buttonMeshes) {
        const down = bm.key ? ex.keys![bm.key].closed : false;
        bm.mesh.position.y = bm.rest - (down ? 0.004 : 0);
      }
      // you. On the line you and your friend listen with a hand to the ear, not 'phone': the full-size desk
      // sets stand beside the figurines, and a figurine-sized telephone in hand would be a second one
      const phase = model.phase;
      const busyHands = (ex.dial && ex.dial.state !== 'rest') || model.phase === 'dialling';
      const doing = ex.you.generator?.turning ? 'crank' : busyHands && ex.you.offHook ? 'press' : ex.you.offHook ? 'listen' : 'idle';
      if (doing !== youDoing) {
        youDoing = doing;
        if (doing === 'crank') youFig.do('crank', { drive: () => ex.you.generator?.crankAngle() ?? 0 });
        else youFig.do(doing as 'press' | 'listen' | 'idle');
      }
      // your friend: hears the bell, comes to the telephone, goes back to the chair
      const ringing = ex.friend.ringer?.ringing(sec(4)) ?? false;
      if (friendState === 'chair' && (ringing || ex.friend.offHook)) {
        friendState = 'coming';
        friendFig.setSeated(false);
        friendFig.do('walk');
        friendFig.walkTo(FRIEND_AT_PHONE[0], FRIEND_AT_PHONE[2], sec(3));
      } else if (friendState === 'coming' && !friendFig.walking) {
        friendState = 'phone';
        friendFig.object.rotation.y = -Math.PI / 2;
        friendFig.do(ex.friend.offHook ? 'listen' : 'idle');
      } else if (friendState === 'phone') {
        if (ex.friend.offHook) friendFig.do('listen');
        else if (!ringing) {
          friendState = 'going';
          friendFig.do('walk');
          friendFig.walkTo(FRIEND_CHAIR[0], FRIEND_CHAIR[2], sec(3));
        }
      } else if (friendState === 'going' && !friendFig.walking) {
        friendState = 'chair';
        friendFig.setSeated(true);
        friendFig.object.rotation.y = -Math.PI * 0.8;
        friendFig.do('read');
      }
      // the HUD
      const c = model.yourConnector();
      const recv = c?.sw ?? ex.first?.sw ?? ex.direct ?? null;
      const key = `${phase}|${ex.you.offHook}|${courier.message?.sent}|${model.sentDigits.length}|${model.sentDigits.at(-1)?.pulses}|${model.trains.length}|${recv?.level}|${recv?.position}|${relayLetters(c ?? null).map((x) => +x.up).join('')}|${model.calling}`;
      if (key !== lastKey) {
        lastKey = key;
        const phaseText: Record<string, string> = {
          'on hook': 'Receiver on the hook.',
          'off hook': v === 'v1' ? 'Receiver off: press the buttons.' : 'Receiver off: dial.',
          dialling: 'Dialling…',
          hunting: 'The first selector is hunting for a free trunk…',
          ringing: 'Ringing…',
          talking: 'Through: your friend is on the line.',
          busy: 'Busy.',
          waiting: 'On your friend’s line: ring them (crank).',
          'no answer': 'No answer.',
        };
        status.textContent = phaseText[phase] ?? phase;
        liftBtn.textContent = ex.you.offHook ? 'Hang up' : 'Lift the receiver';
        callBtn.disabled = model.calling || courier.allSent;
        speakBtn.disabled = phase !== 'talking' || courier.allSent;
        clear(msg);
        const rest = courier.remaining();
        msg.append(rest ? h('span', { class: 'next' }, rest) : 'All of the message has been said.');
        setSwitch(recv ? (recv.level === 0 ? 'at normal' : `level ${recv.level}, ${recv.position === 0 ? 'wipers out of the bank' : `contact ${recv.position}`}${recv.wipers() ? ` (line ${StrowgerSwitch.digits(recv.wipers()!.level, recv.wipers()!.contact)})` : ''}`) : '—');
        setDigits(
          model.sentDigits
            .slice(-6)
            .map((d) => (d.key ? `${d.key} ×${d.pulses}` : d.digit === null ? `(${d.pulses} tap${d.pulses === 1 ? '' : 's'})` : String(d.digit)) + (d.merged ? ' (run together)' : ''))
            .join(' ') || '—',
        );
        setTrains(
          model.trains
            .slice(-4)
            .map((t) => `${t.steps} ${t.motion === 'vertical' ? 'up' : 'round'}${t.sent.length > 1 ? ' (run together)' : ''}`)
            .join(' · ') || '—',
        );
        clear(relaysRow);
        for (const r of relayLetters(c ?? (v === 'v2' ? ex.connectors[0] : null))) relaysRow.append(h('span', { class: r.up ? 'up' : '' }, r.name));
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const p of partViews) p.dispose();
      for (const r of runs) r.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

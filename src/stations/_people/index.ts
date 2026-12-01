/**
 * Dev bench for the people part (#/bench/_people): every action side by side,
 * every seat and role, one figure walking back and forth with walkTo (and
 * speaking), and three journeys (Uruk to Ur on foot; a messenger boy across
 * Baltimore; a third map whose carrier you can change). The front row shows
 * the later additions: kneel, cut, phone, the telephone operator's headset,
 * sitting cross-legged, on a chair and on a bench, writing driven by a model
 * (a pen moving letter by letter, a reed pressing wedge by wedge), a blade
 * driven stroke by stroke, and things attached to a figure. For screenshots
 * and for checking the harness.
 */
import * as THREE from 'three';
import { defineStation } from '../../contracts/station';
import type { CarrierMode, JourneyView, PersonAction } from '../../contracts/view';
import type { Time } from '../../core/time';
import { mat } from '../../parts/materials';
import type { DoOptions, PersonFigureExt, SeatKind } from '../../parts/people';
import { h } from '../../ui/dom';
import { createPeopleDemo, ROUTES, type PeopleDemoModel } from './model';

interface Spot {
  action: PersonAction;
  role?: string;
  name: string;
  color?: string;
  /** What to put in front of the figure so the action reads. */
  prop?: 'desk' | 'low-desk' | 'key' | 'crank' | 'press' | 'scope' | 'sounder' | 'board' | 'stone' | 'switchboard';
  /** Sit on this (setSeated(true, seat)). */
  seat?: SeatKind;
  /** Follow a stand-in for a model: a pen writing letter by letter, a reed pressing wedges, a blade's strokes. */
  drive?: 'pen' | 'reed' | 'blade';
  /** Hang a hat, a hammer and a badge on the figure (attach). */
  attach?: boolean;
}

const ROWS: Spot[][] = [
  [
    { action: 'idle', role: 'telegraph operator', name: 'idle' },
    { action: 'write', role: 'clerk', name: 'write · clerk', prop: 'desk' },
    { action: 'write', role: 'scribe', name: 'write · scribe', color: '#b9a27a' },
    { action: 'read', role: 'monk', name: 'read · monk', color: '#4a3b2e' },
    { action: 'walk', role: 'messenger', name: 'walk' },
    { action: 'carry', role: 'courier', name: 'carry' },
    { action: 'key', role: 'telegrapher', name: 'key · telegrapher', prop: 'key' },
    { action: 'listen', role: 'operator', name: 'listen', prop: 'sounder' },
  ],
  [
    { action: 'crank', name: 'crank', prop: 'crank' },
    { action: 'type', role: 'seated typist', name: 'type · seated', prop: 'low-desk' },
    { action: 'press', name: 'press', prop: 'press' },
    { action: 'look', name: 'look', prop: 'scope' },
    { action: 'hand-over', role: 'messenger boy', name: 'hand-over · boy' },
    { action: 'think', name: 'think' },
    { action: 'sleep', role: 'night operator', name: 'sleep' },
    { action: 'write', role: 'seated monk', name: 'write · seated monk', color: '#4a3b2e', prop: 'low-desk' },
  ],
  [
    { action: 'kneel', role: 'reckoner', name: 'kneel', prop: 'board' },
    { action: 'cut', role: 'tally counter', name: 'cut · flint (drive)', prop: 'stone', drive: 'blade' },
    { action: 'cut', role: 'seated monk', name: 'cut · seated monk', color: '#4a3b2e', prop: 'low-desk' },
    { action: 'phone', role: 'caller', name: 'phone · candlestick', seat: 'chair', color: '#5f4b6e' },
    { action: 'phone', role: 'handset caller', name: 'phone · handset', color: '#3d5a72' },
    { action: 'phone', role: 'telephone-operator', name: 'telephone-operator', seat: 'chair', prop: 'switchboard', color: '#2f3a52' },
    { action: 'write', role: 'scribe', name: 'write · cross-legged (drive)', seat: 'ground', drive: 'reed', color: '#b9a27a' },
    { action: 'write', role: 'clerk', name: 'write · chair (drive)', seat: 'chair', prop: 'low-desk', drive: 'pen' },
    { action: 'read', role: 'seated on a bench', name: 'read · bench' },
    { action: 'idle', role: 'cross-legged', name: 'idle · cross-legged', color: '#6e6a3a' },
    { action: 'idle', name: 'attach · hat, hammer, badge', attach: true, color: '#4f6274' },
  ],
];

const SPACING = 0.19;
/** The back row, the middle row, and the front row of later additions; each sits in the gaps of the row behind. */
const ROW_Z = [-0.42, -0.14, 0.12];
const ROW_SHIFT = [0, SPACING / 2, 0];
const WALK_Z = 0.33;
const MAP_Z = 0.56;
const MAP_X: Record<string, number> = { uruk: -0.6, baltimore: 0, any: 0.6 };
const CRANK_HZ = 0.75;

/**
 * Stand-ins for a model's tools, from the sim clock (seconds): a pen writing
 * 28 letters a line at four a second, a pause to dip between lines; a reed
 * pressing ten wedges a row, half a second each; a flint drawn to and fro
 * eight times, then a rest.
 */
const DEMO = {
  pen(s: number): { along: number; nib: number } {
    const per = 0.25;
    const n = 28;
    const lt = s % (n * per + 1.2);
    if (lt >= n * per) return { along: 1, nib: 0 };
    return { along: Math.floor(lt / per) / (n - 1), nib: lt % per < 0.18 ? 1 : 0 };
  },
  reed(s: number): { along: number; press: number } {
    const per = 0.5;
    const n = 10;
    const lt = s % (n * per + 1.5);
    if (lt >= n * per) return { along: 1, press: 0 };
    const x = (lt % per) / per;
    return { along: Math.floor(lt / per) / (n - 1), press: x < 0.45 ? Math.sin((x / 0.45) * (Math.PI / 2)) : x < 0.5 ? 1 : Math.max(0, 1 - (x - 0.5) / 0.4) };
  },
  blade(s: number): number {
    const per = 0.6;
    const lt = s % (8 * per + 2);
    if (lt >= 8 * per) return 0;
    const i = Math.floor(lt / per);
    const x = (lt % per) / per;
    const e = x * x * (3 - 2 * x);
    return i % 2 === 0 ? e : 1 - e;
  },
};

export default defineStation<PeopleDemoModel>({
  id: '_people',
  sideStation: true,
  model: createPeopleDemo,
  view(ctx, model) {
    const { stage, people, hud, sim } = ctx;
    const cranks: THREE.Object3D[] = [];

    const closeUps: [string, number, number][] = [];
    const sitters: { f: PersonFigureExt; seat?: SeatKind }[] = [];
    ROWS.forEach((row, r) =>
      row.forEach((spot, i) => {
        // each row sits between the figures of the row behind, so all can be seen
        const x = (i - (row.length - 1) / 2) * SPACING + ROW_SHIFT[r] - SPACING / 4;
        closeUps.push([spot.name, x, ROW_Z[r]]);
        const f = people.figure({ name: spot.name, role: spot.role, color: spot.color, position: [x, 0, ROW_Z[r]] }) as PersonFigureExt;
        if (spot.seat) f.setSeated(true, spot.seat);
        // (a seat chosen by the role is kept when it sits again with no seat named)
        if (r === 2 && (spot.seat || /seated|cross-legged/.test(spot.role ?? ''))) sitters.push({ f, seat: spot.seat });
        const s = () => sim.now / 1e6;
        const opts: DoOptions | undefined =
          spot.prop === 'crank'
            ? { drive: () => (Math.PI * 2 * CRANK_HZ * sim.now) / 1e6 } // the hand from the same clock as the wheel, so they turn together
            : spot.drive === 'pen'
              ? { drive: () => DEMO.pen(s()).along, down: () => DEMO.pen(s()).nib }
              : spot.drive === 'reed'
                ? { drive: () => DEMO.reed(s()).along, down: () => DEMO.reed(s()).press }
                : spot.drive === 'blade'
                  ? { drive: () => DEMO.blade(s()) }
                  : undefined;
        f.do(spot.action, opts);
        if (spot.attach) dressUp(f);
        if (spot.prop) stage.root.add(propFor(spot.prop, x, ROW_Z[r], cranks));
      }),
    );

    // reach: a seated figure whose hand stays on a crank handle at tabletop height (lead's demo)
    const crankHub = new THREE.Vector3(1.0, 0.105, 0.355);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.3 }));
    handle.name = 'crank-handle';
    stage.root.add(handle);
    const cranker = people.figure({ name: 'reach · crank', role: 'seated', position: [1.0, 0, 0.42] });
    cranker.face(Math.PI, 0);
    cranker.reach(() => handle.position, 'right');
    stage.addView('Reach: a hand on a crank', { position: [1.32, 0.16, 0.36], target: [1.0, 0.11, 0.38] });

    // a messenger crossing the bench: walking one way, carrying a bundle back
    const walker = people.figure({ name: 'walkTo · messenger', role: 'messenger', position: [model.walker.fromX, 0, WALK_Z] }) as PersonFigureExt;
    let seenLeg = -1;
    let arrived = true;
    let lastSaid = 0;
    const speak = (text: string) => {
      const now = performance.now();
      if (now - lastSaid < 1500) return; // at high speeds legs fly by; don't flood the bench with bubbles
      lastSaid = now;
      walker.say(text);
    };

    // the journeys, redrawn when the model plans a new one
    const shown = new Map<string, { departsAt: Time; by: CarrierMode; view: JourneyView }>();
    let seenRevision = -1;
    const syncJourneys = () => {
      seenRevision = model.revision;
      for (const j of model.journeys) {
        const s = shown.get(j.id);
        if (s && s.departsAt === j.departsAt && s.by === j.by) continue;
        s?.view.dispose();
        shown.set(j.id, { departsAt: j.departsAt, by: j.by, view: people.journey({ ...j, position: [MAP_X[j.id] ?? 0, 0, MAP_Z] }) });
      }
    };
    syncJourneys();

    // HUD: choose the third map's carrier
    const panel = hud.panel({ title: 'People · dev bench', corner: 'tr' });
    const setWalker = hud.readout(panel, 'Walker', '');
    const setMap = hud.readout(panel, 'Third map', '');
    const modes = h('select', { class: 'carrier-select', title: 'Who carries on the third map' }) as HTMLSelectElement;
    for (const by of Object.keys(ROUTES) as CarrierMode[]) modes.append(h('option', { value: by }, `${by}: ${ROUTES[by].from} → ${ROUTES[by].to}`));
    modes.value = 'train';
    modes.addEventListener('change', () => model.setCarrier(modes.value as CarrierMode));
    panel.append(modes);
    hud.button(panel, 'Say something', () => walker.say('A letter for Baltimore, sir! Sign here, please.'));
    // stand the front row's sitters up and sit them down again (the change blends)
    let sitting = true;
    hud.button(panel, 'Stand up / sit down', () => {
      sitting = !sitting;
      for (const { f, seat } of sitters) f.setSeated(sitting, seat);
    });

    // farther back on a narrow screen, so all three maps fit across
    const back = Math.min(1.8, Math.max(1, 2.5 / stage.camera.aspect));
    stage.addView('Everyone', { position: [0, 0.04 + 0.94 * back, 0.1 + 1.38 * back], target: [0, 0.04, 0.1] });
    stage.addView('The actions', { position: [0, 0.8, 0.62], target: [0, 0.1, -0.3] });
    stage.addView('Back row', { position: [0, 0.5, 0.02], target: [0, 0.15, -0.42] });
    stage.addView('Middle row', { position: [0, 0.56, 0.32], target: [0, 0.14, -0.14] });
    stage.addView('Front row: kneel, cut, phone, seats', { position: [0, 0.42, 1.02], target: [0, 0.12, 0.12] });
    stage.addView('Kneel, cut, phone', { position: [-0.48, 0.3, 0.62], target: [-0.48, 0.11, 0.12] });
    stage.addView('Seats and attach', { position: [0.5, 0.3, 0.62], target: [0.5, 0.11, 0.12] });
    stage.addView('The journeys', { position: [0, 0.62, MAP_Z + 0.55], target: [0, 0.0, MAP_Z - 0.03] });
    stage.addView('Uruk to Ur', { position: [-0.6, 0.3, MAP_Z + 0.33], target: [-0.6, 0.02, MAP_Z - 0.02] });
    stage.addView('Across Baltimore', { position: [0, 0.3, MAP_Z + 0.33], target: [0, 0.02, MAP_Z - 0.02] });
    stage.addView('Third map', { position: [0.6, 0.3, MAP_Z + 0.33], target: [0.6, 0.02, MAP_Z - 0.02] });
    stage.addView('The walker', { position: [0, 0.3, WALK_Z + 0.57], target: [0, 0.16, WALK_Z] });
    // a close look at each figure: the back and middle rows from higher up, over the heads of the row in front; the front row from in front
    for (const [name, x, z] of closeUps)
      stage.addView(name, z < 0 ? { position: [x + 0.07, 0.46, z + 0.3], target: [x, 0.14, z] } : { position: [x + 0.13, 0.3, z + 0.43], target: [x, 0.14, z + 0.01] });
    // and closer still, where the detail is small: hands on the telephone, a kneel from the side, what is attached
    const at = (name: string) => closeUps.find((c) => c[0] === name) ?? ['', 0, 0];
    const detail = (view: string, name: string, from: [number, number, number], y: number) => {
      const [, x, z] = at(name);
      stage.addView(view, { position: [x + from[0], from[1], z + from[2]], target: [x, y, z + 0.01] });
    };
    detail('Detail: the candlestick in the hands', 'phone · candlestick', [0.07, 0.25, 0.17], 0.2);
    detail('Detail: the receiver at the ear', 'phone · candlestick', [0.13, 0.24, 0.05], 0.215);
    detail('Detail: the handset', 'phone · handset', [0.08, 0.31, 0.19], 0.26);
    detail('Detail: the headset', 'telephone-operator', [-0.05, 0.25, 0.17], 0.2);
    detail('Detail: kneeling, from the side', 'kneel', [-0.3, 0.13, 0.07], 0.05);
    detail('Detail: the blade on the bone', 'cut · flint (drive)', [0.06, 0.29, 0.2], 0.17);
    detail('Detail: hat, hammer, badge', 'attach · hat, hammer, badge', [0.12, 0.31, 0.3], 0.19);
    stage.setView('Everyone', false);

    return {
      frame() {
        // the crank turns once every two seconds of sim time; the hand follows the handle
        const a = (ctx.sim.now / 2e6) * Math.PI * 2;
        handle.position.set(crankHub.x + Math.cos(a) * 0.018, crankHub.y + Math.sin(a) * 0.018, crankHub.z);
        const w = model.walker;
        if (w.leg !== seenLeg) {
          seenLeg = w.leg;
          arrived = false;
          walker.do(w.carrying ? 'carry' : 'walk');
          walker.walkTo(w.toX, WALK_Z, Math.max(0, w.startsAt + w.duration - sim.now));
        }
        if (!arrived && sim.now >= w.startsAt + w.duration) {
          arrived = true;
          walker.do(w.carrying ? 'hand-over' : 'look');
          speak(w.carrying ? 'For you!' : 'Now, where is Ur?');
        }
        for (const c of cranks) c.rotation.x = -(Math.PI * 2 * CRANK_HZ * sim.now) / 1e6;
        if (model.revision !== seenRevision) syncJourneys();
        setWalker(walker.walking ? (w.carrying ? 'carrying' : 'walking') : w.carrying ? 'handing over' : 'looking');
        const any = model.journeys.find((j) => j.id === 'any');
        if (any) setMap(`${any.from} → ${any.to}, ${any.by}`);
      },
    };
  },
  speeds: { presets: [0.1, 1, 10, 60, 3600, 86400], initial: 1 },
  then: {
    simplifications: [
      'A dev bench for the people part of the harness, not a historical machine.',
      'The desks, key, crank, telescope, counting board, stone, switchboard and the pen, reed and blade that drive three of the figures are stand-ins so the actions read; they do nothing.',
    ],
    sources: [],
  },
});

/** A simple stand-in in front of a figure at (x, z) so its action reads. Sizes suit a 0.30 m figure. */
function propFor(kind: NonNullable<Spot['prop']>, x: number, z: number, cranks: THREE.Object3D[]): THREE.Object3D {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const box = (w: number, hgt: number, d: number, m: THREE.Material, px: number, py: number, pz: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), m);
    b.position.set(px, py, pz);
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
    return b;
  };
  const desk = (top: number) => box(0.1, top, 0.06, mat('walnut'), 0, top / 2, 0.085);
  switch (kind) {
    case 'desk':
      desk(0.158);
      box(0.05, 0.001, 0.035, mat('paper'), -0.012, 0.1585, 0.08);
      break;
    case 'low-desk':
      desk(0.108);
      box(0.05, 0.001, 0.035, mat('paper'), 0, 0.1085, 0.08);
      break;
    case 'key':
      desk(0.158);
      box(0.012, 0.004, 0.026, mat('walnut'), -0.016, 0.16, 0.086);
      box(0.004, 0.003, 0.028, mat('brass'), -0.016, 0.1635, 0.086);
      break;
    case 'sounder':
      desk(0.158);
      box(0.024, 0.006, 0.018, mat('walnut'), -0.03, 0.161, 0.082);
      box(0.008, 0.012, 0.008, mat('copper-coil'), -0.03, 0.17, 0.082);
      break;
    case 'press':
      box(0.08, 0.13, 0.05, mat('iron-dark'), 0, 0.065, 0.1);
      box(0.06, 0.006, 0.012, mat('brass'), 0, 0.19, 0.075);
      break;
    case 'crank': {
      box(0.03, 0.17, 0.05, mat('enamel-green'), -0.03, 0.085, 0.07);
      const wheel = new THREE.Group();
      wheel.position.set(-0.05, 0.188, 0.064);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 20).rotateZ(Math.PI / 2), mat('brass-dark'));
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.012, 8).rotateZ(Math.PI / 2), mat('wood'));
      handle.position.set(-0.007, 0, 0.021);
      wheel.add(disc, handle);
      g.add(wheel);
      cranks.push(wheel);
      break;
    }
    case 'scope': {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.09, 12).rotateX(Math.PI / 2 - 0.12), mat('brass'));
      tube.position.set(-0.006, 0.262, 0.098);
      tube.castShadow = true;
      g.add(tube);
      box(0.004, 0.258, 0.004, mat('walnut'), -0.006, 0.129, 0.11);
      break;
    }
    case 'board': {
      // a ruled counting board on the floor before the knees, a few counters on it
      box(0.1, 0.005, 0.046, mat('wood'), -0.004, 0.0025, 0.086);
      for (const lz of [0.072, 0.086, 0.1]) box(0.094, 0.0004, 0.0012, mat('ink'), -0.004, 0.0052, lz);
      const counter = new THREE.CylinderGeometry(0.0034, 0.0034, 0.0016, 12);
      for (const [cx, cz] of [
        [0.02, 0.079],
        [0.011, 0.093],
        [-0.006, 0.079],
        [-0.019, 0.093],
        [-0.028, 0.079],
        [-0.034, 0.093],
      ]) {
        const c = new THREE.Mesh(counter, mat('bone'));
        c.position.set(cx, 0.0058, cz);
        c.castShadow = true;
        g.add(c);
      }
      break;
    }
    case 'stone': {
      // a block at working height with a bone lying across it, to be notched
      box(0.07, 0.158, 0.05, mat('stone'), 0, 0.079, 0.092);
      const bone = new THREE.Mesh(new THREE.CapsuleGeometry(0.0042, 0.05, 4, 10).rotateZ(Math.PI / 2), mat('bone'));
      bone.position.set(0.002, 0.1622, 0.083);
      bone.castShadow = true;
      g.add(bone);
      break;
    }
    case 'switchboard': {
      // a switchboard's keyshelf at desk height: plugs standing in a row, key levers in front, a strip of jacks
      // (the tall jack field that stood before the operator is left out so she can be seen)
      box(0.13, 0.108, 0.06, mat('walnut'), 0, 0.054, 0.088);
      box(0.12, 0.012, 0.008, mat('walnut'), 0, 0.114, 0.114);
      const jack = new THREE.CylinderGeometry(0.0018, 0.0018, 0.0015, 8).rotateX(Math.PI / 2);
      for (let col = 0; col < 9; col++) {
        const j = new THREE.Mesh(jack, mat('brass'));
        j.position.set(-0.048 + col * 0.012, 0.115, 0.1098);
        g.add(j);
      }
      for (const px of [-0.036, -0.018, 0.018, 0.036]) {
        box(0.0032, 0.008, 0.0032, mat('bakelite'), px, 0.112, 0.1);
        box(0.0022, 0.006, 0.0022, mat('brass'), px, 0.1105, 0.08);
      }
      break;
    }
  }
  return g;
}

/**
 * The attach demo: a bowler hat on the head (built with its band at the
 * origin), a hammer in the right fist (its handle along z, the head toward
 * +z) and a brass badge on the chest, each built around its socket's origin.
 */
function dressUp(f: PersonFigureExt): void {
  const hat = new THREE.Group();
  hat.name = 'hat';
  const felt = new THREE.MeshStandardMaterial({ color: 0x23201c, roughness: 0.8 });
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.0238, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1.06), felt);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.0014, 22).scale(1, 1, 1.08), felt);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0241, 0.0241, 0.004, 22, 1, true).scale(1, 1, 1.06), new THREE.MeshStandardMaterial({ color: 0x5a1f1a, roughness: 0.6 }));
  band.position.y = 0.0022;
  crown.castShadow = brim.castShadow = true;
  hat.add(crown, brim, band);
  f.attach(hat, 'head');

  const hammer = new THREE.Group();
  hammer.name = 'hammer';
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0017, 0.0019, 0.034, 8).rotateX(Math.PI / 2), mat('wood'));
  handle.position.z = 0.007;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.016, 0.005), mat('iron'));
  head.position.set(0, -0.003, 0.024);
  handle.castShadow = head.castShadow = true;
  hammer.add(handle, head);
  f.attach(hammer, 'right-hand');

  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.0012, 14).rotateX(Math.PI / 2), mat('brass'));
  badge.name = 'badge';
  badge.position.set(-0.012, 0.008, 0.0006);
  f.attach(badge, 'chest');
}

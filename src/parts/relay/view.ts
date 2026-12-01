/**
 * The relay's look, and its Inside view. Two styles of the one relay:
 *
 *  - 'morse' (the default): a Morse relay of the 1850s on a walnut base. Two
 *    horizontal coils on an iron yoke; in front of their cores an iron armature
 *    on an upright brass lever, whose top swings between a front contact screw
 *    and a back stop screw; a retractile spring; four binding posts: two for
 *    the coil (the line circuit), two for the contacts (the local circuit).
 *  - 'telephone': a telephone relay of the 1930s. A long flat coil on an
 *    L-shaped iron heelpiece; a hinged L-shaped armature in front of the core's
 *    pole face, whose arm lifts a bakelite stud under a pile-up of flat springs.
 *    It is drawn after the flat-type relays, the Western Electric E and R types:
 *    "the most widely used relays in the telephone plant", whose armature "is
 *    hinged to the yoke at the rear of the core by a piece of thin magnetic
 *    iron" (H. N. Wagar, "The U-Type Relay", Bell Laboratories Record 16:9, May
 *    1938, pp. 300–301). The U type of 1938, with a round core under slip-on
 *    coils and a pivoted armature, which "was used to great advantage in all
 *    the Bell Laboratories relay computers" (E. G. Andrews, BSTJ 42:2, March
 *    1963, p. 352), is drawn the same way. Its length (about 11 cm) is
 *    assumed: no dimensions were found (the U type took "vertically the same
 *    space as the flat relay", Wagar 1938, p. 304). Its figures (times, the
 *    400 Ω winding, the office battery) are TELEPHONE_RELAY's, in model.ts.
 *
 * Contact sets (`contactSets: n`): n changeover sets, each three springs in the
 * pile-up: the moving COMMON spring between a fixed BACK spring (break, NC: the
 * common rests on it) and a fixed FRONT spring (make, NO: the stud lifts the
 * common onto it). Each spring ends in a terminal (posts.sets[i].common /
 * .front / .back). On the telephone style the pile-up is the relay's own
 * contacts (one set unless you ask for more); on the Morse style it is fixed
 * beside the lever, worked by an arm from the armature's pivot.
 *
 * Inside: the magnetic field around the coils grows with the coil current; the
 * current flows through the coil from its terminals, and through every
 * contact (along the common spring and the spring it touches) in two colours,
 * labelled as two circuits. The springs move with the armature.
 *
 * Sizes at scale 1: the Morse relay about 15 cm long, the telephone relay
 * about 11 cm. A polar relay (a permanent magnet) and a differential relay
 * (two windings) on the Morse style. No station logic here.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { NodeId, Switch } from '../../core/circuit';
import { FLOW, mat } from '../materials';
import { block, bindingPost, pillar, WireRun, type V3 } from '../wire/view';
import type { Electromagnet } from './magnet';
import type { Relay } from './model';

/** Field lines around a coil: ellipses through the core, out one end and round to the other. */
export class FieldLines {
  readonly object = new THREE.Group();
  private readonly material: THREE.MeshBasicMaterial;
  private inside = false;

  /**
   * @param length coil length, m
   * @param radius coil radius, m
   * @param axis the coil's axis
   */
  constructor(length: number, radius: number, axis: 'x' | 'y' | 'z', loops = 3) {
    this.material = new THREE.MeshBasicMaterial({ color: FLOW.magnet, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    for (let k = 0; k < loops; k++) {
      const a = length / 2 + 0.004 + k * 0.006;
      const b = radius + 0.004 + k * 0.007;
      for (const phi of [0, Math.PI / 2]) {
        const curve = new THREE.EllipseCurve(0, 0, a, b, 0, Math.PI * 2, false, 0);
        const pts = curve.getPoints(48).map((p) => new THREE.Vector3(p.x, p.y * Math.cos(phi), p.y * Math.sin(phi)));
        const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.00045, 4, true), this.material);
        m.renderOrder = 4;
        this.object.add(m);
      }
    }
    if (axis === 'y') this.object.rotation.z = Math.PI / 2;
    if (axis === 'z') this.object.rotation.y = Math.PI / 2;
    this.object.visible = false;
  }

  setInside(on: boolean): void {
    this.inside = on;
    this.object.visible = on;
  }

  /** 0–1 strength of the magnet. */
  set(strength: number): void {
    if (!this.inside) return;
    this.material.opacity = Math.min(0.85, strength * 0.9);
    this.object.visible = strength > 0.01;
    const s = 0.9 + 0.15 * strength;
    this.object.scale.set(1, s, s);
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** 'morse': the 1850s Morse relay (the default). 'telephone': the 1930s telephone relay, a flat coil with a spring pile-up. */
export type RelayStyle = 'morse' | 'telephone';

/** One changeover set as the view shows it: a front (make, NO) and a back (break, NC) contact sharing a common spring. */
export interface ContactSetSpec {
  no?: Switch | null;
  nc?: Switch | null;
  /** The node the two contacts share (the common spring). Found from the two switches when omitted. */
  common?: NodeId | null;
}

/** The three terminals of one contact set, in the relay's own space. */
export interface ContactSetPosts {
  /** The common (moving) spring's terminal. */
  common: THREE.Object3D;
  /** The front (make, NO) spring's terminal: joined to the common while the relay is operated. */
  front: THREE.Object3D;
  /** The back (break, NC) spring's terminal: joined to the common while the relay is at rest. */
  back: THREE.Object3D;
}

export interface RelayViewOptions {
  /** Object name, for the version glow ('relay'). */
  name?: string;
  /** Scale (1 = a 15 cm Morse relay, an 11 cm telephone relay). */
  scale?: number;
  base?: string;
  /** 'morse' (default) or 'telephone'. */
  style?: RelayStyle;
  /** A polarized relay: a permanent magnet over the coils (Morse style). */
  polar?: boolean;
  /** Label for the Inside lens ('Baltimore relay'). */
  title?: string;
  /** What the coil's circuit and the contacts' circuit are ('the line circuit', 'the local circuit'). */
  coilCircuit?: string;
  contactCircuit?: string;
  /** Flow colours for the two circuits. */
  coilColor?: THREE.ColorRepresentation;
  contactColor?: THREE.ColorRepresentation;
  /** Reference currents for the flow dots, A. */
  coilRef?: number;
  contactRef?: number;
  /** Show the Inside labels. */
  labels?: boolean;
  /**
   * Changeover contact sets to show, each with its common, front and back terminals and
   * springs. Default: none on the Morse style (its lever and front screw are its contact),
   * one on the telephone style.
   */
  contactSets?: number;
  /** Which of the relay's contacts each set shows. Default: contactSetsOf(relay), live. */
  sets?: ContactSetSpec[];
}

export interface RelayView extends PartView {
  /**
   * The terminals, in the relay's own space: coil a, coil b; contact a and b (on the plain Morse
   * relay the lever and the front contact; with contact sets, set 1's common and front); and each
   * contact set's common, front and back (empty on the plain Morse relay).
   */
  readonly posts: { coilA: THREE.Object3D; coilB: THREE.Object3D; contactA: THREE.Object3D; contactB: THREE.Object3D; sets: ContactSetPosts[] };
  /** Animation step for the current dots (seconds). */
  step(dt: number): void;
}

/**
 * The relay's contacts paired into changeover sets, in the order they were added: a front
 * and a back contact in the same circuit sharing a terminal are one set (that terminal is the
 * common spring); a contact with no partner is a set of its own (a make or a break).
 */
export function contactSetsOf(relay: Relay): ContactSetSpec[] {
  const list = relay.contacts.list;
  const used = new Set<number>();
  const out: ContactSetSpec[] = [];
  const shared = (p: Switch, q: Switch): NodeId | null => (p.a === q.a || p.a === q.b ? p.a : p.b === q.a || p.b === q.b ? p.b : null);
  list.forEach((c, i) => {
    if (used.has(i)) return;
    used.add(i);
    const j = list.findIndex((d, k) => !used.has(k) && d.kind !== c.kind && d.sw.circuit === c.sw.circuit && shared(c.sw, d.sw) !== null);
    if (j >= 0) {
      used.add(j);
      const d = list[j];
      out.push({ no: c.kind === 'NO' ? c.sw : d.sw, nc: c.kind === 'NC' ? c.sw : d.sw, common: shared(c.sw, d.sw) });
    } else out.push({ no: c.kind === 'NO' ? c.sw : null, nc: c.kind === 'NC' ? c.sw : null, common: c.sw.a });
  });
  return out;
}

/** Rest and pulled angles of the lever (exaggerated a little so the motion reads). */
const REST = -0.075;
const PULLED = 0.075;

export function buildRelayView(stage: Stage, relay: Relay, o: RelayViewOptions = {}): RelayView {
  return (o.style ?? 'morse') === 'telephone' ? buildTelephone(stage, relay, o) : buildMorse(stage, relay, o);
}

// --- the spring pile-up (both styles) ------------------------------------------------------------------

/** Spring sizes: length from the clamp to the tip, gap between springs, thickness, width, gap between sets, tag length. */
const SP = { L: 0.05, gap: 0.0019, thick: 0.0007, width: 0.0045, setGap: 0.0045, tag: 0.008 };
const SET_PITCH = 2 * SP.gap + SP.setGap;

interface PileUp {
  readonly object: THREE.Group;
  readonly posts: ContactSetPosts[];
  /** Paths through each set's make and break contacts, from the common's tag, in the pile-up's space. */
  readonly paths: { no: V3[]; nc: V3[] }[];
  /** The stud's foot (where the armature lifts it), in the pile-up's space, at rest. */
  readonly foot: THREE.Vector3;
  /** How far the stud rises from rest to operated, m. */
  readonly lift: number;
  pose(a: number): void;
}

/**
 * n changeover sets in one stack (the pile-up's own frame: the springs run from the clamp at
 * x = 0 to their tips at x = SP.L; the stud lifts toward +y). Bottom to top in each set: the
 * back spring, the common, the front spring.
 */
function buildPileUp(n: number): PileUp {
  const g = new THREE.Group();
  g.name = 'contact springs';
  const lean = Math.atan((SP.gap - SP.thick) / SP.L);
  const springGeo = new THREE.BoxGeometry(SP.L + SP.tag, SP.thick, SP.width);
  springGeo.translate((SP.L - SP.tag) / 2, 0, 0);
  const rivetGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.0007, 10);
  const commons: THREE.Group[] = [];
  const posts: ContactSetPosts[] = [];
  const paths: { no: V3[]; nc: V3[] }[] = [];
  const tip = SP.L - 0.003;
  const tag = (y: number) => {
    const t = new THREE.Object3D();
    t.position.set(-SP.tag, y, 0);
    g.add(t);
    return t;
  };
  for (let k = 0; k < n; k++) {
    const y0 = 0.002 + k * SET_PITCH;
    const yb = y0;
    const yc = y0 + SP.gap;
    const yf = y0 + 2 * SP.gap;
    for (const [y, up] of [
      [yb, true],
      [yf, false],
    ] as [number, boolean][]) {
      const s = new THREE.Mesh(springGeo, mat('nickel'));
      s.position.y = y;
      s.castShadow = true;
      const r = new THREE.Mesh(rivetGeo, mat('steel'));
      r.position.set(tip, y + (up ? 1 : -1) * (SP.thick / 2 + 0.0003), 0);
      g.add(s, r);
    }
    const pivot = new THREE.Group();
    pivot.position.set(0, yc, 0);
    const cs = new THREE.Mesh(springGeo, mat('brass'));
    cs.castShadow = true;
    const r1 = new THREE.Mesh(rivetGeo, mat('steel'));
    r1.position.set(tip, SP.thick / 2 + 0.0003, 0);
    const r2 = new THREE.Mesh(rivetGeo, mat('steel'));
    r2.position.set(tip, -SP.thick / 2 - 0.0003, 0);
    pivot.add(cs, r1, r2);
    pivot.rotation.z = -lean;
    g.add(pivot);
    commons.push(pivot);
    posts.push({ common: tag(yc), front: tag(yf), back: tag(yb) });
    paths.push({
      no: [[-SP.tag, yc, 0], [0, yc, 0], [tip, yc, 0], [tip, yf, 0], [0, yf, 0], [-SP.tag, yf, 0]],
      nc: [[-SP.tag, yc, 0], [0, yc, 0], [tip, yc, 0], [tip, yb, 0], [0, yb, 0], [-SP.tag, yb, 0]],
    });
    // insulating spacers between the springs at the clamp
    for (const [ya, yb2] of [
      [yb, yc],
      [yc, yf],
    ]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.008, yb2 - ya - SP.thick, SP.width + 0.003), mat('bakelite'));
      sp.position.set(0.002, (ya + yb2) / 2, 0);
      g.add(sp);
    }
  }
  const top = 0.002 + (n - 1) * SET_PITCH + 2 * SP.gap;
  // the clamp plates and screws, top and bottom of the stack
  for (const y of [-0.0015, top + 0.0015]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.002, SP.width + 0.004), mat('iron-dark'));
    c.position.set(0.002, y, 0);
    g.add(c);
  }
  if (n > 1)
    for (let k = 0; k < n - 1; k++) {
      const y = 0.002 + k * SET_PITCH + 2 * SP.gap + SP.setGap / 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.008, SP.setGap - SP.thick, SP.width + 0.003), mat('bakelite'));
      sp.position.set(0.002, y, 0);
      g.add(sp);
    }
  // the bakelite stud that lifts every common spring together
  const xs = SP.L - 0.008;
  const lift = 2 * xs * Math.tan(lean);
  const studLen = top - SP.gap + 0.006;
  const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0011, studLen, 8), mat('bakelite'));
  const studY0 = -0.004 + studLen / 2;
  stud.position.set(xs, studY0, 0);
  g.add(stud);
  return {
    object: g,
    posts,
    paths,
    foot: new THREE.Vector3(xs, -0.004, 0),
    lift,
    pose(a) {
      const ang = -lean + 2 * lean * a;
      for (const c of commons) c.rotation.z = ang;
      stud.position.y = studY0 + lift * a;
    },
  };
}

/** Wire the Inside current through each set's springs; the sets are read live from the relay unless given. */
function pileUpRuns(
  pile: PileUp,
  relay: Relay,
  o: RelayViewOptions,
  route: (pts: V3[], current: () => number, iRef: number, color: THREE.ColorRepresentation, parent: THREE.Object3D) => void,
): void {
  let cache: ContactSetSpec[] = [];
  let seen = -1;
  const setsNow = (): ContactSetSpec[] => {
    if (o.sets) return o.sets;
    if (relay.contacts.list.length !== seen) {
      seen = relay.contacts.list.length;
      cache = contactSetsOf(relay);
    }
    return cache;
  };
  const color = o.contactColor ?? FLOW.signal;
  const ref = o.contactRef ?? 0.3;
  // current from the common outward is positive along the path
  const along = (sw: Switch | null | undefined, common: NodeId | null | undefined) => (!sw ? 0 : common === undefined || common === null || sw.a === common ? sw.current : -sw.current);
  pile.paths.forEach((p, k) => {
    route(p.no, () => {
      const s = setsNow()[k];
      return s ? along(s.no, s.common ?? s.no?.a) : 0;
    }, ref, color, pile.object);
    route(p.nc, () => {
      const s = setsNow()[k];
      return s ? along(s.nc, s.common ?? s.nc?.a) : 0;
    }, ref, color, pile.object);
  });
}

// --- the Morse relay (1850s) -------------------------------------------------------------------------------

function buildMorse(stage: Stage, relay: Relay, o: RelayViewOptions): RelayView {
  const g = new THREE.Group();
  g.name = o.name ?? 'relay';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const B = 0.014;
  body.add(block(0.15, B, 0.09, o.base ?? 'walnut'));
  const nSets = Math.max(0, Math.round(o.contactSets ?? 0));

  // coils on an iron yoke
  const coilY = B + 0.017;
  const two = relay.coils.length > 1;
  for (const z of [-0.0135, 0.0135]) {
    if (two) {
      // a differential relay: two windings on each core
      for (const [x, m] of [
        [-0.04, 'copper-coil'],
        [-0.016, 'brass-dark'],
      ] as [number, string][]) {
        const half = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.024, 20), mat(m));
        half.rotation.z = Math.PI / 2;
        half.position.set(x, coilY, z);
        half.castShadow = true;
        body.add(half);
      }
    } else {
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.048, 20), mat('copper-coil'));
      coil.rotation.z = Math.PI / 2;
      coil.position.set(-0.028, coilY, z);
      coil.castShadow = true;
      body.add(coil);
    }
    for (const x of [-0.054, -0.003]) {
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.003, 20), mat('bakelite'));
      fl.rotation.z = Math.PI / 2;
      fl.position.set(x, coilY, z);
      body.add(fl);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 14), mat('iron'));
    core.rotation.z = Math.PI / 2;
    core.position.set(0.001, coilY, z);
    body.add(core);
    const foot = block(0.044, coilY - 0.012 - B, 0.012, 'brass-dark');
    foot.position.set(-0.028, B + (coilY - 0.012 - B) / 2, z);
    body.add(foot);
  }
  const yoke = block(0.006, 0.03, 0.046, 'iron');
  yoke.position.set(-0.059, B + 0.015 + 0.002, 0);
  body.add(yoke);
  if (o.polar) {
    // the permanent magnet that makes it polar: a steel horseshoe over the coils
    const shoe = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0045, 8, 24, Math.PI), mat('magnet-red'));
    shoe.position.set(-0.028, coilY + 0.012, 0);
    shoe.rotation.y = Math.PI / 2;
    shoe.castShadow = true;
    body.add(shoe);
  }

  // the armature lever, pivoted at its foot
  const pivotY = B + 0.003;
  const lever = new THREE.Group();
  lever.position.set(0.016, pivotY, 0);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.064, 0.006), mat('brass'));
  bar.position.y = 0.032;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.026, 0.042), mat('iron'));
  arm.position.set(-0.004, coilY - pivotY, 0);
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.004, 0.004), mat('nickel'));
  tip.position.set(0, 0.06, 0);
  bar.castShadow = arm.castShadow = true;
  lever.add(bar, arm, tip);
  body.add(lever);
  const trunnion = block(0.012, 0.006, 0.02, 'brass-dark');
  trunnion.position.set(0.016, B + 0.003, 0);
  body.add(trunnion);

  // the front contact and the back stop, on pillars beside the lever
  const tipY = pivotY + 0.06;
  const xPulled = 0.016 - 0.06 * Math.sin(PULLED);
  const xRest = 0.016 - 0.06 * Math.sin(REST);
  const contactPost = new THREE.Group();
  contactPost.position.set(xPulled - 0.012, B, 0.03);
  contactPost.add(pillar(tipY - B + 0.004, 0.0035));
  const cArm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.03), mat('brass'));
  cArm.position.set(0, tipY - B + 0.002, -0.015);
  const cScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.009, 8), mat('nickel'));
  cScrew.rotation.z = Math.PI / 2;
  cScrew.position.set(0.0065, tipY - B, -0.03);
  contactPost.add(cArm, cScrew);
  body.add(contactPost);
  const stopPost = new THREE.Group();
  stopPost.position.set(xRest + 0.012, B, 0.03);
  stopPost.add(pillar(tipY - B + 0.004, 0.0035));
  const sArm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.03), mat('brass'));
  sArm.position.set(0, tipY - B + 0.002, -0.015);
  const sScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.009, 8), mat('steel'));
  sScrew.rotation.z = Math.PI / 2;
  sScrew.position.set(-0.0065, tipY - B, -0.03);
  stopPost.add(sArm, sScrew);
  body.add(stopPost);
  // the retractile spring and its adjusting post
  const springPost = new THREE.Group();
  springPost.position.set(0.062, B, 0);
  springPost.add(pillar(0.05, 0.003));
  body.add(springPost);
  const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 1, 6), mat('steel'));
  spring.rotation.z = Math.PI / 2;
  body.add(spring);

  // binding posts: two for the coil, two for the contacts (on a plain relay)
  const post = (x: number) => {
    const p = bindingPost();
    p.position.set(x, B, -0.033);
    body.add(p);
    const top = new THREE.Object3D();
    top.position.set(x, B + 0.016, -0.033);
    body.add(top);
    return top;
  };
  const coilA = post(-0.062);
  const coilB = post(-0.04);
  let contactA: THREE.Object3D;
  let contactB: THREE.Object3D;

  // Inside: the field, and the two circuits' currents through the instrument
  const fields = [-0.0135, 0.0135].map((z) => {
    const f = new FieldLines(0.05, 0.0115, 'x', 2);
    f.object.position.set(-0.028, coilY, z);
    body.add(f.object);
    return f;
  });
  const coilColor = o.coilColor ?? FLOW.current;
  const contactColor = o.contactColor ?? FLOW.signal;
  const coilI = () => relay.coils[0].current;
  const runs: WireRun[] = [];
  const route = (pts: V3[], current: () => number, iRef: number, color: THREE.ColorRepresentation, parent: THREE.Object3D = body) => {
    const r = new WireRun({ points: pts, current, iRef, material: null, color, spacing: 0.012, radius: 0.0007 });
    parent.add(r.object);
    runs.push(r);
  };
  route(
    [
      [-0.062, B + 0.016, -0.033],
      [-0.062, B + 0.003, -0.033],
      [-0.054, B + 0.003, -0.0135],
      [-0.054, coilY + 0.012, -0.0135],
      [-0.003, coilY + 0.012, -0.0135],
      [-0.003, coilY + 0.012, 0.0135],
      [-0.054, coilY + 0.012, 0.0135],
      [-0.054, B + 0.003, 0.0135],
      [-0.04, B + 0.003, -0.033],
      [-0.04, B + 0.016, -0.033],
    ],
    coilI,
    o.coilRef ?? 0.01,
    coilColor,
  );

  let pile: PileUp | null = null;
  let liftArm: THREE.Group | null = null;
  const setPosts: ContactSetPosts[] = [];
  if (nSets === 0) {
    contactA = post(0.04);
    contactB = post(0.062);
    const front = () => relay.contacts.list.find((c) => c.kind === 'NO')?.sw;
    route(
      [
        [0.04, B + 0.016, -0.033],
        [0.04, B + 0.003, -0.033],
        [0.016, B + 0.003, 0],
        [0.016, tipY, 0],
        [xPulled - 0.012, tipY, 0],
        [xPulled - 0.012, tipY, 0.03],
        [xPulled - 0.012, B + 0.003, 0.03],
        [0.062, B + 0.003, -0.033],
        [0.062, B + 0.016, -0.033],
      ],
      () => front()?.current ?? 0,
      o.contactRef ?? 0.3,
      contactColor,
    );
  } else {
    // the springs beside the lever, on a bakelite block reaching past the base; an arm fixed to the
    // lever at its pivot lifts their stud (the springs run back toward −x from a clamp at the far end)
    pile = buildPileUp(nSets);
    const clampX = 0.105;
    const pileY = B + 0.012;
    pile.object.position.set(clampX, pileY, -0.016);
    pile.object.rotation.y = Math.PI;
    body.add(pile.object);
    const ext = block(0.05, B, 0.03, o.base ?? 'walnut');
    ext.position.set(0.1, B / 2, -0.016);
    body.add(ext);
    const clampFoot = block(0.012, 0.012, 0.01, 'bakelite');
    clampFoot.position.set(clampX - 0.002, B + 0.006, -0.016);
    body.add(clampFoot);
    // the arm: from the lever's pivot back to under the stud
    const studX = clampX - (SP.L - 0.008);
    liftArm = new THREE.Group();
    liftArm.position.set(0.016, pivotY, -0.016);
    const reach = studX - 0.016;
    const armBar = new THREE.Mesh(new THREE.BoxGeometry(reach + 0.004, 0.0025, 0.004), mat('brass'));
    armBar.position.set(reach / 2, pileY - 0.004 - pivotY - 0.00125, 0);
    armBar.castShadow = true;
    const link = new THREE.Mesh(new THREE.BoxGeometry(0.003, pileY - 0.004 - pivotY, 0.004), mat('brass'));
    link.position.set(0, (pileY - 0.004 - pivotY) / 2, 0);
    liftArm.add(armBar, link);
    body.add(liftArm);
    for (const p of pile.posts) setPosts.push(p);
    pileUpRuns(pile, relay, o, route);
    contactA = setPosts[0].common;
    contactB = setPosts[0].front;
  }

  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels !== false) {
    labels.push(stage.label(coilA, o.coilCircuit ? `coil: ${o.coilCircuit}` : 'coil', { inside: true, offset: [-0.01, 0.012, -0.01], className: 'a2-tag a2-tag-coil' }));
    labels.push(stage.label(nSets ? contactA : contactB, o.contactCircuit ? `contacts: ${o.contactCircuit}` : 'contacts', { inside: true, offset: [0.01, 0.012, -0.01], className: 'a2-tag a2-tag-contact' }));
  }
  const stateFn = () => relay.state();
  stage.tagPart(g, 'relay', stateFn);

  const m: Electromagnet = relay.magnet;
  const springFrom = new THREE.Vector3();
  const springTo = new THREE.Vector3(0.062, B + 0.044, 0);
  return {
    partId: 'relay',
    object: g,
    posts: { coilA, coilB, contactA, contactB, sets: setPosts },
    update() {
      const arm = m.armature.at();
      const a = REST + (PULLED - REST) * arm;
      lever.rotation.z = a;
      // the spring stretches from the lever to its post
      springFrom.set(0.016 - 0.044 * Math.sin(a), pivotY + 0.044 * Math.cos(a), 0);
      spring.position.copy(springFrom).add(springTo).multiplyScalar(0.5);
      spring.scale.y = springFrom.distanceTo(springTo);
      if (pile) pile.pose(arm);
      if (liftArm) liftArm.rotation.z = (a - REST) * 0.28;
      const s = m.strength();
      for (const f of fields) f.set(s);
    },
    step(dt) {
      for (const r of runs) r.update(dt);
    },
    setInside(on) {
      for (const f of fields) f.setInside(on);
      for (const r of runs) r.setInside(on);
    },
    state: stateFn,
    dispose() {
      for (const f of fields) f.dispose();
      for (const r of runs) r.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

// --- the telephone relay (1930s) ---------------------------------------------------------------------------

/** Armature angles: at rest its foot stands off the pole face; pulled, it rests on it (exaggerated a little). */
const T_REST = 0.065;
const T_PULLED = 0;

function buildTelephone(stage: Stage, relay: Relay, o: RelayViewOptions): RelayView {
  const g = new THREE.Group();
  g.name = o.name ?? 'relay';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const nSets = Math.max(1, Math.round(o.contactSets ?? 1));
  const B = 0.004;
  // the mounting plate
  body.add(block(0.115, B, 0.064, o.base ?? 'iron-dark'));

  // the flat coil on its core, with bakelite cheeks
  const coilY = B + 0.017;
  const coil = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.024, 0.03), mat('copper-coil'));
  coil.position.set(-0.006, coilY, 0);
  coil.castShadow = true;
  body.add(coil);
  for (const x of [-0.0355, 0.0235]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.03, 0.036), mat('bakelite'));
    cheek.position.set(x, coilY, 0);
    cheek.castShadow = true;
    body.add(cheek);
  }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.068, 14), mat('iron'));
  core.rotation.z = Math.PI / 2;
  core.position.set(-0.005, coilY, 0);
  body.add(core);
  // the L-shaped heelpiece: up behind the coil, then forward over it
  const heelTop = B + 0.034;
  const back = block(0.005, heelTop - B, 0.02, 'iron');
  back.position.set(-0.041, (B + heelTop) / 2, 0);
  body.add(back);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.004, 0.02), mat('iron'));
  top.position.set(-0.0075, heelTop - 0.002, 0);
  top.castShadow = true;
  body.add(top);

  // the armature: hinged on the front of the heelpiece; its foot faces the pole, its arm runs back over the heelpiece
  const H = new THREE.Vector3(0.031, heelTop + 0.001, 0);
  const armature = new THREE.Group();
  armature.position.copy(H);
  const legLen = H.y - (B + 0.006);
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.003, legLen, 0.02), mat('iron'));
  leg.position.set(0.0005, -legLen / 2, 0);
  const armLen = 0.05;
  const armBar = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.003, 0.016), mat('iron'));
  armBar.position.set(-armLen / 2 + 0.002, 0.0035, 0);
  leg.castShadow = armBar.castShadow = true;
  armature.add(leg, armBar);
  body.add(armature);
  // the residual stud on the pole face, and the hinge
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.022, 8), mat('steel'));
  hinge.rotation.x = Math.PI / 2;
  hinge.position.copy(H);
  body.add(hinge);

  // the spring pile-up over the armature's arm, clamped at the back of the heelpiece
  const pile = buildPileUp(nSets);
  const studX = H.x - 0.03; // where the arm lifts the stud
  const clampX = studX - (SP.L - 0.008);
  // the arm's top at the stud, at rest
  const armTopAtStud = H.y + 0.005 - (H.x - studX) * Math.sin(T_REST);
  const pileY = armTopAtStud + 0.004 - pile.foot.y - 0.004;
  pile.object.position.set(clampX, pileY, 0);
  body.add(pile.object);
  const clampH = pileY - heelTop - 0.0015;
  const clampBlock = block(0.012, clampH, 0.012, 'bakelite');
  clampBlock.position.set(clampX + 0.002, heelTop + clampH / 2, 0);
  body.add(clampBlock);

  // Inside: the field, the coil's current, every contact's current
  const field = new FieldLines(0.06, 0.016, 'x', 2);
  field.object.position.set(-0.006, coilY, 0);
  body.add(field.object);
  const runs: WireRun[] = [];
  const route = (pts: V3[], current: () => number, iRef: number, color: THREE.ColorRepresentation, parent: THREE.Object3D = body) => {
    const r = new WireRun({ points: pts, current, iRef, material: null, color, spacing: 0.01, radius: 0.0006 });
    parent.add(r.object);
    runs.push(r);
  };
  // the coil's two tags on its back cheek
  const tagAt = (y: number, z: number) => {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0008, 0.003), mat('brass'));
    t.position.set(-0.04, y, z);
    body.add(t);
    const a = new THREE.Object3D();
    a.position.set(-0.043, y, z);
    body.add(a);
    return a;
  };
  const coilA = tagAt(coilY - 0.006, -0.012);
  const coilB = tagAt(coilY - 0.006, 0.012);
  route(
    [
      [-0.043, coilY - 0.006, -0.012],
      [-0.034, coilY - 0.006, -0.016],
      [0.022, coilY + 0.013, -0.016],
      [0.022, coilY + 0.013, 0.016],
      [-0.034, coilY - 0.006, 0.016],
      [-0.043, coilY - 0.006, 0.012],
    ],
    () => relay.coils[0].current,
    o.coilRef ?? 0.03,
    o.coilColor ?? FLOW.current,
  );
  pileUpRuns(pile, relay, o, route);

  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels !== false) {
    labels.push(stage.label(coilA, o.coilCircuit ? `coil: ${o.coilCircuit}` : 'coil', { inside: true, offset: [-0.012, 0.012, -0.01], className: 'a2-tag a2-tag-coil' }));
    labels.push(stage.label(pile.posts[0].common, o.contactCircuit ? `contacts: ${o.contactCircuit}` : 'contacts', { inside: true, offset: [-0.012, 0.016, 0.01], className: 'a2-tag a2-tag-contact' }));
  }
  const stateFn = () => relay.state();
  stage.tagPart(g, 'relay', stateFn);
  const m: Electromagnet = relay.magnet;
  return {
    partId: 'relay',
    object: g,
    posts: { coilA, coilB, contactA: pile.posts[0].common, contactB: pile.posts[0].front, sets: pile.posts },
    update() {
      const arm = m.armature.at();
      armature.rotation.z = T_REST + (T_PULLED - T_REST) * arm;
      pile.pose(arm);
      field.set(m.strength());
    },
    step(dt) {
      for (const r of runs) r.update(dt);
    },
    setInside(on) {
      field.setInside(on);
      for (const r of runs) r.setInside(on);
    },
    state: stateFn,
    dispose() {
      field.dispose();
      for (const r of runs) r.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

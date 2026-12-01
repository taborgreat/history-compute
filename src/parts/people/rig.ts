/**
 * The figure's body: a jointed, low-poly mannequin in simple clothes, built
 * from three.js primitives. Wooden-mannequin head and hands (no face), a
 * tunic or a long robe in the figure's colour, and a few small props chosen by
 * role. `apply(pose)` turns the joints; the figure (figure.ts) decides the pose.
 *
 * Geometry and materials come from a per-session Kit, so every figure on a
 * Bench shares them and the whole lot is freed when the session ends.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mat } from '../materials';
import { A, clamp, DIM, headToChest, L, P, pelvisHeight, SIDE, type Pose, type Side } from './pose';

// --- the per-session cache ---------------------------------------------------------------

export class Kit {
  private geos = new Map<string, THREE.BufferGeometry>();
  private mats = new Map<string, THREE.Material>();
  private texs = new Map<string, THREE.Texture>();

  geo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
    let g = this.geos.get(key) as T | undefined;
    if (!g) this.geos.set(key, (g = make()));
    return g;
  }

  mat<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.mats.get(key) as T | undefined;
    if (!m) this.mats.set(key, (m = make()));
    return m;
  }

  tex<T extends THREE.Texture>(key: string, make: () => T): T {
    let t = this.texs.get(key) as T | undefined;
    if (!t) this.texs.set(key, (t = make()));
    return t;
  }

  /** A plain matte material by colour (shared). */
  color(hex: string | THREE.Color, opts: { roughness?: number; metalness?: number; side?: THREE.Side; opacity?: number } = {}): THREE.MeshStandardMaterial {
    const c = typeof hex === 'string' ? hex : '#' + hex.getHexString();
    const key = `c:${c}:${opts.roughness ?? 0.8}:${opts.metalness ?? 0}:${opts.side ?? 0}:${opts.opacity ?? 1}`;
    return this.mat(key, () => {
      const m = new THREE.MeshStandardMaterial({
        color: c,
        roughness: opts.roughness ?? 0.8,
        metalness: opts.metalness ?? 0,
        side: opts.side ?? THREE.FrontSide,
      });
      if (opts.opacity !== undefined && opts.opacity < 1) {
        m.transparent = true;
        m.opacity = opts.opacity;
      }
      return m;
    });
  }

  dispose(): void {
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    for (const t of this.texs.values()) t.dispose();
    this.geos.clear();
    this.mats.clear();
    this.texs.clear();
  }
}

// --- how a figure looks --------------------------------------------------------------------

/** What a seated figure sits on: furniture, or nothing ('ground': cross-legged on the floor). */
export type SeatKind = 'stool' | 'chair' | 'bench' | 'ground';

export interface Look {
  cloth: string;
  legs: string;
  hair: string;
  outfit: 'tunic' | 'robe';
  hood: boolean;
  /** A telegrapher's green eyeshade. */
  visor: boolean;
  /** A telephone operator's headset: a receiver on a headband, a transmitter horn on a breastplate. */
  headset: boolean;
  cap: boolean;
  satchel: boolean;
  /** A pen tucked behind the ear (a clerk). */
  earPen: boolean;
  /** What the right hand writes with. */
  tool: 'pen' | 'quill' | 'reed';
  /** 'impress': a scribe pressing a reed into a clay tablet held in the other hand. */
  writing: 'pen' | 'impress';
  /** What the right hand cuts with: a small knife (a penknife), or a struck flint flake. */
  blade: 'knife' | 'flint';
  /** What a call is made on: a candlestick stand with its receiver on a cord (from the 1890s), or a one-piece handset (in general use in the US from the late 1920s). */
  phone: 'candlestick' | 'handset';
  /** What the hand holds out in hand-over. */
  gives: 'letter' | 'tablet';
  /** 0.86 for a boy or girl. */
  stature: number;
  seated: boolean;
  /** What the figure sits on when seated. */
  seat: SeatKind;
}

const CLOTH = ['#7b4a36', '#4f6274', '#6e6a3a', '#8e6b3a', '#5f4b6e', '#3f5e4b', '#97583a', '#4b5068', '#70503a', '#3d5a72'];
const HAIR = ['#2b211b', '#3b2a20', '#4a3326', '#5c3f27', '#1d1a17', '#6b4a2e', '#80776b', '#3a3029'];
const LEGS = ['#3b332b', '#2f3136', '#463a2e', '#35302a', '#2e2a26'];

/** A small deterministic hash, so the same name always looks the same. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Role hints (matched in `role`, or in the name when there is no role):
 * scribe → robe, a reed, a clay tablet to press · monk → robe and hood, a quill ·
 * messenger/courier → a satchel · clerk → a pen behind the ear ·
 * telegrapher/operator → a green eyeshade · telephone-operator (or switchboard)
 * → a headset instead · boy/girl → smaller, a boy in a peaked cap ·
 * seated/sitting → sits for desk work, on a stool unless the role says
 * 'chair' or 'bench'; 'cross-legged' (or 'on the ground') sits on the ground ·
 * tally/counter/flint → cuts with a flint flake (otherwise a small knife) ·
 * handset → telephones on a one-piece handset (otherwise a candlestick).
 */
export function lookFor(name: string, role: string | undefined, color: string | undefined): Look {
  const hint = (role ?? name).toLowerCase();
  const has = (re: RegExp) => re.test(hint);
  const h = hashString(name || role || 'someone');
  const scribe = has(/scribe/);
  const monk = has(/\bmonks?\b|friar|\bnun\b|copyist/);
  const boy = has(/\bboy\b/);
  const child = boy || has(/\bgirl\b|child/);
  const headset = has(/telephone[\s-]*operator|switchboard|exchange operator|hello girl/);
  return {
    cloth: color ?? CLOTH[h % CLOTH.length],
    legs: LEGS[(h >>> 4) % LEGS.length],
    hair: HAIR[(h >>> 8) % HAIR.length],
    outfit: scribe || monk ? 'robe' : 'tunic',
    hood: monk,
    visor: !headset && has(/operator|telegraph/),
    headset,
    cap: boy,
    satchel: has(/messenger|courier|postman|post rider/),
    earPen: has(/clerk|bookkeeper|secretary/),
    tool: scribe ? 'reed' : monk ? 'quill' : 'pen',
    writing: scribe ? 'impress' : 'pen',
    blade: has(/flint|tally|\bcounter\b|notch|hunter|stone age|prehistoric|pal(a)?eolithic/) ? 'flint' : 'knife',
    phone: has(/handset/) ? 'handset' : 'candlestick',
    gives: scribe ? 'tablet' : 'letter',
    stature: child ? 0.86 : 1,
    seated: has(/seated|sitting|cross-legged/),
    seat: has(/cross-legged|on the (ground|floor)/) ? 'ground' : has(/\bchair\b/) ? 'chair' : has(/\bbench\b/) ? 'bench' : 'stool',
  };
}

// --- where held things sit (shared with actions.ts so hands meet them) ---------------------

/**
 * page, bundle, tablet and stand are in the chest frame; receiver and handset
 * in the head frame (see pose.ts).
 */
export const HELD = {
  page: { x: 0, y: 0.026, z: 0.056, tilt: -0.75, w: 0.038, h: 0.044, fold: 0.32 },
  bundle: { x: 0, y: 0.017, z: 0.047, w: 0.044, h: 0.03, d: 0.032 },
  tablet: { x: 0.008, y: 0.03, z: 0.06, tilt: -0.5, w: 0.027, h: 0.021, d: 0.0065 },
  /** A candlestick telephone's receiver at the left ear: its ear cap, the way its body runs from there, its length, where the hand holds it. */
  receiver: { x: 0.0262, y: DIM.headCY - 0.004, z: 0.0035, dir: [0.24, -0.92, 0.32], len: 0.023, grip: 0.0125 },
  /** The candlestick stand held upright in the right hand: the grip on its pillar, with the mouthpiece (above it) just before the mouth. */
  stand: { x: -0.004, y: 0.058, z: 0.041, below: 0.021, above: 0.029 },
  /** A one-piece handset from the left ear to the mouth. */
  handset: { ear: [0.0258, DIM.headCY - 0.002, 0.004], mouth: [0.009, DIM.headCY - 0.016, 0.029], out: 0.0065 },
} as const;

export type PropName = 'tool' | 'earPen' | 'page' | 'bundle' | 'gift' | 'tablet' | 'seat' | 'blade' | 'receiver' | 'stand' | 'cord' | 'handset';

/** Every prop the figure shows or hides by what it is doing. */
export const PROP_NAMES: readonly PropName[] = ['tool', 'earPen', 'page', 'bundle', 'gift', 'tablet', 'seat', 'blade', 'receiver', 'stand', 'cord', 'handset'];

/** Where `attach` hangs things (see Rig.sockets and PersonFigure.attach). */
export type AttachPoint = 'head' | 'chest' | 'right-hand' | 'left-hand';

// --- the body ----------------------------------------------------------------------------------

const SKIN = '#d4ab82';
const SHOE = '#2b211a';
const BELT = '#3a2a1e';
const CORD = '#c4ad84';

export class Rig {
  /** Positioned, turned and scaled by whoever owns the figure. */
  readonly root = new THREE.Group();
  /** Carries the stature (a boy is 0.86). */
  readonly body = new THREE.Group();
  readonly pelvis = new THREE.Group();
  readonly spine = new THREE.Group();
  readonly neck = new THREE.Group();
  readonly head = new THREE.Group();
  readonly hip: THREE.Group[] = [];
  readonly knee: THREE.Group[] = [];
  readonly ankle: THREE.Group[] = [];
  readonly shoulder: THREE.Group[] = [];
  readonly elbow: THREE.Group[] = [];
  readonly wrist: THREE.Group[] = [];
  readonly props: Partial<Record<PropName, THREE.Object3D>> = {};
  /**
   * Where attached things hang (PersonFigure.attach), each in its own frame:
   *  - head: the hat line (the band of a hat, just above the ears), y up
   *    through the crown, z the way the face looks;
   *  - chest: on the breastbone, z out of the chest;
   *  - hand[0] right, hand[1] left: inside the closed fist, y back up the
   *    forearm (the fingers toward −y), z where the thumb points.
   */
  readonly sockets: { head: THREE.Group; chest: THREE.Group; hand: [THREE.Group, THREE.Group] };
  /** The long robe (robed figures), and the robe spread on the ground that replaces it when sitting low. */
  private robe: THREE.Mesh | null = null;
  private lowRobe: THREE.Group | null = null;
  /** The phone cord's segments (chest frame), laid out every frame while the cord shows. */
  private cordSegs: THREE.Mesh[] = [];
  /** Seat furniture made so far, by kind (the one in use is props.seat). */
  private seats: Partial<Record<SeatKind, THREE.Mesh>> = {};

  constructor(
    private readonly kit: Kit,
    readonly look: Look,
  ) {
    const k = kit;
    const cloth = k.color(look.cloth, { roughness: 0.85 });
    const legs = k.color(look.outfit === 'robe' ? shade(look.cloth, 0.55) : look.legs, { roughness: 0.9 });
    const skin = k.color(SKIN, { roughness: 0.55 });
    const hair = k.color(look.hair, { roughness: 0.75 });
    const shoe = k.color(SHOE, { roughness: 0.6 });

    this.root.add(this.body);
    this.body.scale.setScalar(look.stature);
    this.body.add(this.pelvis);

    // pelvis: tunic skirt or robe, belt, legs
    if (look.outfit === 'robe') this.robe = this.mesh(this.pelvis, this.geoLathe('robe', ROBE_PROFILE, 0.86), k.color(look.cloth, { roughness: 0.85, side: THREE.DoubleSide }));
    else this.mesh(this.pelvis, this.geoLathe('hips', HIPS_PROFILE, 0.8), cloth);
    this.mesh(
      this.pelvis,
      k.geo('belt', () => new THREE.CylinderGeometry(0.0247, 0.0247, 0.0046, 16).scale(1, 1, 0.77)),
      k.color(look.outfit === 'robe' ? CORD : BELT, { roughness: 0.7 }),
      0,
      0.0305,
    );
    for (const s of [0, 1] as const) {
      const hip = group(this.pelvis, SIDE[s] * DIM.hipW, 0, 0);
      this.mesh(hip, capsule(k, 'thigh', 0.0112, DIM.thigh), legs, 0, -DIM.thigh / 2);
      const knee = group(hip, 0, -DIM.thigh, 0);
      this.mesh(knee, capsule(k, 'shin', 0.0091, DIM.shin), legs, 0, -DIM.shin / 2);
      const ankle = group(knee, 0, -DIM.shin, 0);
      this.mesh(
        ankle,
        k.geo('foot', () => new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.0087, 0.0118, 0.0198)),
        shoe,
        0,
        -DIM.footH,
        0.0074,
      );
      this.hip.push(hip);
      this.knee.push(knee);
      this.ankle.push(ankle);
    }

    // spine: torso, shoulders, arms, neck and head
    this.spine.position.y = DIM.spineY;
    this.pelvis.add(this.spine);
    this.mesh(this.spine, this.geoLathe('torso', TORSO_PROFILE, 0.72), cloth);
    for (const s of [0, 1] as const) {
      this.mesh(this.spine, k.geo('shoulderBall', () => new THREE.SphereGeometry(0.0099, 10, 8)), cloth, SIDE[s] * DIM.shoulderW * 0.93, DIM.chestLen - 0.002);
      const sh = group(this.spine, SIDE[s] * DIM.shoulderW, DIM.chestLen, 0);
      this.mesh(sh, capsule(k, 'upperArm', 0.0083, DIM.upperArm), cloth, 0, -DIM.upperArm / 2);
      const el = group(sh, 0, -DIM.upperArm, 0);
      this.mesh(el, capsule(k, 'forearm', 0.0071, DIM.forearm), cloth, 0, -DIM.forearm / 2);
      const wr = group(el, 0, -DIM.forearm, 0);
      this.mesh(wr, k.geo('hand', () => new THREE.SphereGeometry(0.0077, 10, 8).scale(0.66, 1.32, 0.92)), skin, 0, -0.0086, 0);
      this.shoulder.push(sh);
      this.elbow.push(el);
      this.wrist.push(wr);
    }
    this.neck.position.y = DIM.chestLen;
    this.spine.add(this.neck);
    this.mesh(this.neck, k.geo('neck', () => new THREE.CylinderGeometry(0.0072, 0.0082, 0.013, 10)), skin, 0, 0.0035);
    this.head.position.y = DIM.neck;
    this.neck.add(this.head);
    this.mesh(this.head, k.geo('head', () => new THREE.SphereGeometry(DIM.headR, 18, 14).scale(1, 1.12, 1.04)), skin, 0, DIM.headCY, 0.0012);
    if (!look.hood)
      this.mesh(
        this.head,
        k.geo('hair', () => new THREE.SphereGeometry(DIM.headR * 1.07, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56).rotateX(-0.5).scale(1, 1.12, 1.04)),
        hair,
        0,
        DIM.headCY,
        0.0012,
      );

    this.sockets = {
      head: group(this.head, 0, DIM.headCY + 0.006, 0.0012),
      chest: group(this.spine, 0, 0.042, 0.0225),
      hand: [group(this.wrist[0], 0, -0.0092, 0), group(this.wrist[1], 0, -0.0092, 0)],
    };
    for (const n of ['head', 'chest'] as const) this.sockets[n].name = `attach:${n}`;
    this.sockets.hand[0].name = 'attach:right-hand';
    this.sockets.hand[1].name = 'attach:left-hand';

    this.roleProps();
    this.actionProps();
  }

  /** Turn every joint to the pose; the lower foot stands on the ground (or the figure sits). */
  apply(p: Pose): void {
    const hipY = pelvisHeight(p);
    this.pelvis.position.set(p[P.rootX], hipY, p[P.rootZ]);
    this.pelvis.rotation.set(0, p[P.pelvisTwist], p[P.pelvisTilt], 'YXZ');
    for (const s of [0, 1] as const) {
      const side = SIDE[s];
      const l = P.leg[s];
      const flex = p[l + L.flex];
      const knee = p[l + L.knee];
      this.hip[s].rotation.set(-flex, side * p[l + L.twist], side * p[l + L.abd], 'XZY');
      this.knee[s].rotation.x = knee;
      this.ankle[s].rotation.x = flex - knee + p[l + L.ankle];
      const a = P.arm[s];
      this.shoulder[s].position.y = DIM.chestLen + p[P.shrug];
      this.shoulder[s].rotation.set(-p[a + A.flex], -side * p[a + A.twist], side * p[a + A.abd], 'XZY');
      this.elbow[s].rotation.x = -p[a + A.elbow];
      this.wrist[s].rotation.set(p[a + A.wrist], p[a + A.wristTwist], 0);
    }
    this.spine.rotation.set(p[P.spineBend], p[P.spineTwist], p[P.spineSide], 'YXZ');
    this.neck.rotation.set(p[P.nod] * 0.35, p[P.turn] * 0.35, p[P.tilt] * 0.35, 'YXZ');
    this.head.rotation.set(p[P.nod] * 0.65, p[P.turn] * 0.65, p[P.tilt] * 0.65, 'YXZ');
    if (this.robe) this.dress(hipY);
    if (this.props.cord?.visible) this.poseCord(p);
  }

  /** Show or hide a prop; the blade and the telephone are made the first time they are wanted. */
  setProp(name: PropName, on: boolean): void {
    let o = this.props[name];
    if (!o && on) o = this.buildProp(name);
    if (o && o.visible !== on) o.visible = on;
  }

  private buildProp(name: PropName): THREE.Object3D | undefined {
    const had = new Set(Object.keys(this.props));
    if (name === 'blade') this.bladeProp();
    else if (name === 'receiver' || name === 'stand' || name === 'cord' || name === 'handset') this.phoneProps();
    else return undefined;
    // everything just made starts hidden; the caller shows what it asked for
    for (const [n, p] of Object.entries(this.props)) if (!had.has(n)) p.visible = false;
    return this.props[name];
  }

  hand(s: Side): THREE.Group {
    return this.wrist[s];
  }

  /** The socket an attached thing hangs from. */
  socket(to: AttachPoint): THREE.Group {
    return to === 'head' ? this.sockets.head : to === 'chest' ? this.sockets.chest : this.sockets.hand[to === 'right-hand' ? 0 : 1];
  }

  /**
   * A robe hangs straight from the hips standing or on a seat; sitting on the
   * ground or kneeling, it spreads over the folded legs to the floor instead.
   */
  private dress(hipY: number): void {
    const low = hipY < 0.062;
    if (low && !this.lowRobe) this.lowRobe = this.buildLowRobe();
    this.robe!.visible = !low;
    if (this.lowRobe) {
      this.lowRobe.visible = low;
      // stretched from the waist so the hem always reaches the floor
      if (low) this.lowRobe.scale.y = (LOW_ROBE_WAIST + hipY - 0.0015) / LOW_ROBE_DROP;
      // the folded legs are all under it
      for (const hip of this.hip) hip.visible = !low;
    }
  }

  private buildLowRobe(): THREE.Group {
    const g = group(this.pelvis, 0, LOW_ROBE_WAIST, 0);
    this.mesh(g, this.kit.geo('lowRobe', lowRobeGeometry), this.kit.color(this.look.cloth, { roughness: 0.85, side: THREE.DoubleSide }));
    g.visible = false;
    return g;
  }

  // --- props --------------------------------------------------------------------------------

  private roleProps(): void {
    const k = this.kit;
    const look = this.look;
    if (look.hood) {
      const hoodMat = k.color(look.cloth, { roughness: 0.9, side: THREE.DoubleSide });
      const open = 0.85;
      this.mesh(
        this.head,
        k.geo('hood', () =>
          new THREE.SphereGeometry(DIM.headR * 1.4, 18, 12, Math.PI / 2 + open, Math.PI * 2 - 2 * open, 0, Math.PI * 0.8).rotateX(-0.28).scale(1, 1.08, 1.06),
        ),
        hoodMat,
        0,
        DIM.headCY + 0.002,
        -0.004,
      );
      this.mesh(
        this.spine,
        k.geo('cowl', () => new THREE.TorusGeometry(0.0196, 0.0068, 8, 18).rotateX(Math.PI / 2).scale(1, 1, 0.86)),
        k.color(look.cloth, { roughness: 0.9 }),
        0,
        DIM.chestLen + 0.003,
        -0.001,
      );
    }
    if (look.visor) {
      const band = this.mesh(
        this.head,
        k.geo('visorBand', () => new THREE.CylinderGeometry(0.0226, 0.0226, 0.0055, 18, 1, true).scale(1, 1, 1.05)),
        k.color('#22513a', { roughness: 0.6, side: THREE.DoubleSide }),
        0,
        DIM.headCY + 0.0085,
        0.0012,
      );
      band.castShadow = false;
      this.mesh(
        this.head,
        k.geo('visorBrim', () => new THREE.CylinderGeometry(0.0345, 0.0345, 0.0012, 16, 1, false, -0.85, 1.7).rotateX(0.36)),
        k.color('#2f7f57', { roughness: 0.35, opacity: 0.8 }),
        0,
        DIM.headCY + 0.0072,
        0.0012,
      );
    }
    if (look.headset) this.headset();
    if (look.cap) {
      const capMat = k.color('#2b3550', { roughness: 0.7 });
      this.mesh(this.head, k.geo('capCrown', () => new THREE.SphereGeometry(0.0246, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1.07)), capMat, 0, DIM.headCY + 0.0048, 0.0006);
      this.mesh(
        this.head,
        k.geo('capBrim', () => new THREE.CylinderGeometry(0.0335, 0.0335, 0.0014, 16, 1, false, -Math.PI / 2 + 0.3, Math.PI - 0.6).rotateX(0.16)),
        k.color('#1c1f2a', { roughness: 0.5 }),
        0,
        DIM.headCY + 0.0052,
        0.003,
      );
    }
    if (look.satchel) {
      const leather = k.color('#6b4426', { roughness: 0.7 });
      const bag = new THREE.Group();
      bag.position.set(0.0355, -0.039, 0.004);
      bag.rotation.z = 0.06;
      this.spine.add(bag);
      this.mesh(bag, k.geo('satchel', () => new THREE.BoxGeometry(0.021, 0.019, 0.0086)), leather);
      this.mesh(bag, k.geo('satchelFlap', () => new THREE.BoxGeometry(0.0216, 0.0095, 0.0094)), k.color('#55351d', { roughness: 0.7 }), 0, 0.0055, 0.0004);
      this.mesh(this.spine, k.geo('strap', strapGeometry), leather);
    }
    if (look.earPen) {
      const pen = this.mesh(this.head, k.geo('earPen', () => new THREE.CylinderGeometry(0.0011, 0.0011, 0.026, 6).rotateX(Math.PI / 2 - 0.3)), k.color('#2a2018', { roughness: 0.5 }), -0.0222, DIM.headCY + 0.004, 0.003);
      this.props.earPen = pen;
    }
  }

  /**
   * A switchboard operator's set as worn around 1900: a steel headband
   * holding one receiver at an ear (here the left; a pad on the other side),
   * and a transmitter on a breastplate hung from the neck, its horn turned up
   * to the mouth, so both hands are free for the cords and keys.
   */
  private headset(): void {
    const k = this.kit;
    const steel = mat('steel');
    const black = k.color('#141416', { roughness: 0.3, metalness: 0.3 });
    const cy = DIM.headCY;
    const band = this.mesh(this.head, k.geo('hsBand', () => new THREE.TorusGeometry(0.0258, 0.0011, 6, 22, Math.PI).scale(1, 1.08, 1)), steel, 0, cy + 0.0005, 0.0006);
    band.rotation.y = 0.12; // the band sits a little behind the crown
    // the receiver at the left ear: a hard-rubber shell and its ear cap
    this.mesh(this.head, k.geo('hsEar', () => new THREE.CylinderGeometry(0.0068, 0.0058, 0.0052, 16).rotateZ(Math.PI / 2)), black, 0.0272, cy - 0.0012, 0.0016);
    this.mesh(this.head, k.geo('hsEarCap', () => new THREE.CylinderGeometry(0.0052, 0.0052, 0.0012, 16).rotateZ(Math.PI / 2)), k.color('#2a1d16', { roughness: 0.4 }), 0.0244, cy - 0.0012, 0.0016);
    // a pad against the other side of the head
    this.mesh(this.head, k.geo('hsPad', () => new THREE.CylinderGeometry(0.0034, 0.0034, 0.0018, 12).rotateZ(Math.PI / 2)), black, -0.0254, cy + 0.003, 0.0012);
    // the breastplate and its horn, on a strap round the neck
    const plate = group(this.spine, 0, 0.041, 0.0238);
    plate.rotation.x = -0.12;
    this.mesh(plate, k.geo('hsPlate', () => new THREE.BoxGeometry(0.017, 0.013, 0.0022)), black);
    const horn = group(plate, 0, 0.004, 0.0032);
    horn.rotation.x = 0.42;
    this.mesh(horn, k.geo('hsHorn', () => new THREE.CylinderGeometry(0.0052, 0.0016, 0.0125, 14, 1, true).translate(0, 0.00625, 0)), k.color('#141416', { roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide }));
    this.mesh(horn, k.geo('hsHornRim', () => new THREE.TorusGeometry(0.0052, 0.0006, 5, 16).rotateX(Math.PI / 2)), mat('nickel'), 0, 0.0125, 0);
    this.mesh(this.spine, k.geo('hsStrap', () => new THREE.TorusGeometry(0.0172, 0.0007, 4, 24).rotateX(Math.PI / 2 - 0.62).scale(1, 1, 0.82)), k.color('#2a2420', { roughness: 0.8 }), 0, 0.0545, 0.004);
  }

  private actionProps(): void {
    const k = this.kit;
    const look = this.look;
    // what the right hand writes with: along the hand, tip forward of the fingers
    const tool = new THREE.Group();
    tool.position.set(0, -0.013, -0.002);
    tool.rotation.x = 0.62;
    this.wrist[0].add(tool);
    if (look.tool === 'reed') {
      this.mesh(tool, k.geo('reed', () => new THREE.CylinderGeometry(0.0019, 0.0016, 0.03, 6)), mat('wood'), 0, -0.004);
      this.mesh(tool, k.geo('reedTip', () => new THREE.ConeGeometry(0.0016, 0.004, 3).rotateX(Math.PI)), mat('wood'), 0, -0.021);
    } else if (look.tool === 'quill') {
      this.mesh(tool, k.geo('quill', () => new THREE.CylinderGeometry(0.0009, 0.0006, 0.034, 5)), k.color('#efe6d2', { roughness: 0.6 }), 0, 0.0);
      this.mesh(
        tool,
        k.geo('quillVane', () => new THREE.PlaneGeometry(0.0045, 0.022)),
        k.color('#f4eee0', { roughness: 0.8, side: THREE.DoubleSide }),
        0.0022,
        0.006,
      );
    } else {
      this.mesh(tool, k.geo('pen', () => new THREE.CylinderGeometry(0.0012, 0.0008, 0.026, 6)), k.color('#2a2018', { roughness: 0.45 }), 0, -0.003);
    }
    this.props.tool = tool;

    // a folded sheet held up to read, open toward the reader (chest frame)
    const pg = HELD.page;
    const page = new THREE.Group();
    page.position.set(pg.x, pg.y, pg.z);
    page.rotation.x = pg.tilt;
    this.spine.add(page);
    for (const sx of [-1, 1]) {
      const half = this.mesh(page, k.geo('pageHalf', () => new THREE.BoxGeometry(pg.w / 2, 0.0007, pg.h).translate(pg.w / 4, 0, 0)), mat('paper'));
      half.rotation.set(0, sx < 0 ? Math.PI : 0, pg.fold);
    }
    this.props.page = page;

    // a bundle carried in both arms (chest frame)
    const b = HELD.bundle;
    const bundle = new THREE.Group();
    bundle.position.set(b.x, b.y, b.z);
    this.spine.add(bundle);
    this.mesh(bundle, k.geo('bundle', () => new THREE.BoxGeometry(b.w, b.h, b.d)), k.color('#b39b70', { roughness: 0.95 }));
    this.mesh(
      bundle,
      k.geo('bundleString', () =>
        mergeGeometries([new THREE.BoxGeometry(b.w + 0.0012, b.h + 0.0012, 0.0016), new THREE.BoxGeometry(0.0016, b.h + 0.0012, b.d + 0.0012)]),
      ),
      k.color('#5a3d22', { roughness: 0.8 }),
    );
    this.props.bundle = bundle;

    // what the hand holds out: a folded letter, or a scribe's tablet in its envelope
    const gift =
      look.gives === 'tablet'
        ? this.mesh(this.wrist[0], k.geo('giftTablet', () => new THREE.BoxGeometry(0.02, 0.024, 0.008)), mat('clay'), 0, -0.02, -0.004)
        : this.mesh(this.wrist[0], k.geo('letter', () => new THREE.BoxGeometry(0.0013, 0.024, 0.017).rotateY(0.7)), mat('paper'), 0, -0.021, -0.002);
    this.props.gift = gift;

    // the clay tablet a scribe presses (chest frame, held in the left hand)
    if (look.writing === 'impress') {
      const tb = HELD.tablet;
      const tablet = this.mesh(this.spine, k.geo('tablet', () => new THREE.BoxGeometry(tb.w, tb.d, tb.h)), mat('clay-wet'), tb.x, tb.y, tb.z);
      tablet.rotation.x = tb.tilt;
      this.props.tablet = tablet;
    }

    if (look.seated) this.ensureSeat(look.seat);
    for (const name of PROP_NAMES) if (name !== 'earPen') this.setProp(name, false);
  }

  /** What the right hand cuts with: a small knife with a wooden handle, or a flint flake held at its butt. */
  private bladeProp(): void {
    const k = this.kit;
    // along the hand and on past the fingers, tilted a little toward the thumb, edge down
    const blade = new THREE.Group();
    blade.position.set(0, -0.0105, 0.0012);
    blade.rotation.x = -0.3;
    this.wrist[0].add(blade);
    if (this.look.blade === 'flint') {
      this.mesh(
        blade,
        k.geo('flintFlake', () => new THREE.ConeGeometry(0.0034, 0.02, 4).rotateX(Math.PI).scale(0.42, 1, 1).translate(0, -0.012, 0.0006)),
        k.color('#4a4038', { roughness: 0.32 }),
      );
    } else {
      this.mesh(blade, k.geo('knifeHandle', () => new THREE.BoxGeometry(0.0026, 0.0105, 0.0034)), k.color('#5a3a22', { roughness: 0.6 }), 0, -0.0015);
      this.mesh(blade, k.geo('knifeBlade', () => new THREE.ConeGeometry(0.0026, 0.0165, 4).rotateX(Math.PI).scale(0.3, 1, 1)), k.color('#c9ccd0', { roughness: 0.25, metalness: 0.6 }), 0, -0.0148, 0.0007);
    }
    this.props.blade = blade;
  }

  /**
   * The telephone in the hands: a candlestick stand held upright in the right
   * hand (chest frame) with its receiver at the left ear (head frame) on a
   * cord, or a one-piece handset from the ear to the mouth (head frame). Sizes
   * are the real ones at figure scale: the stand about 30 cm, the receiver 13.
   */
  private phoneProps(): void {
    const k = this.kit;
    const black = k.color('#141416', { roughness: 0.3, metalness: 0.3 });
    const rubber = k.color('#2a1d16', { roughness: 0.35 });
    if (this.look.phone === 'handset') {
      const hs = HELD.handset;
      const handset = new THREE.Group();
      this.head.add(handset);
      const ear = new THREE.Vector3(...hs.ear);
      const mouth = new THREE.Vector3(...hs.mouth);
      const centre = new THREE.Vector3(0, DIM.headCY, 0.0012);
      // the handle bows out from the cheek
      const mid = ear.clone().lerp(mouth, 0.5);
      const bow = mid.clone().add(mid.clone().sub(centre).normalize().multiplyScalar(hs.out));
      this.mesh(handset, k.geo('handsetBar', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([ear, bow, mouth]), 12, 0.0026, 8)), black);
      // the ear cup against the ear, the mouth cup before the mouth, each facing the head
      for (const [p, key, r] of [
        [ear, 'handsetEar', 0.0058],
        [mouth, 'handsetMouth', 0.0052],
      ] as const) {
        const cup = this.mesh(handset, k.geo(key, () => new THREE.CylinderGeometry(r, r * 0.7, 0.0046, 14)), black);
        cup.position.copy(p);
        cup.quaternion.setFromUnitVectors(UP, centre.clone().sub(p).normalize());
      }
      this.props.handset = handset;
      return;
    }

    // the receiver at the left ear
    const rc = HELD.receiver;
    const dir = new THREE.Vector3(...rc.dir).normalize();
    const receiver = new THREE.Group();
    receiver.position.set(rc.x, rc.y, rc.z);
    receiver.quaternion.setFromUnitVectors(DOWN, dir); // its body runs down local −y
    this.head.add(receiver);
    this.mesh(receiver, k.geo('rxCap', () => new THREE.CylinderGeometry(0.0053, 0.0046, 0.0032, 16)), rubber, 0, -0.0016);
    this.mesh(receiver, k.geo('rxBody', () => new THREE.CylinderGeometry(0.0021, 0.0027, 0.0185, 10)), rubber, 0, -0.0125);
    this.mesh(receiver, k.geo('rxEnd', () => new THREE.CylinderGeometry(0.0012, 0.0019, 0.0026, 8)), rubber, 0, -(rc.len - 0.0013));
    this.props.receiver = receiver;

    // the stand: base, pillar, the transmitter with its mouthpiece turned back to the mouth, the empty hook
    const st = HELD.stand;
    const stand = group(this.spine, st.x, st.y, st.z);
    this.mesh(stand, k.geo('stBase', () => new THREE.CylinderGeometry(0.0062, 0.0088, 0.0042, 18)), black, 0, -st.below + 0.0021);
    this.mesh(stand, k.geo('stPillar', () => new THREE.CylinderGeometry(0.0017, 0.0019, st.below + st.above - 0.006, 10)), black, 0, (st.above - st.below) / 2 - 0.0015);
    const tx = group(stand, 0, st.above - 0.0035, -0.0008);
    tx.rotation.x = 0.25; // tilted up a little toward the face
    this.mesh(tx, k.geo('stCase', () => new THREE.CylinderGeometry(0.0058, 0.0058, 0.0042, 18).rotateX(Math.PI / 2)), black, 0, 0, -0.0028);
    this.mesh(tx, k.geo('stFace', () => new THREE.TorusGeometry(0.0055, 0.0007, 5, 18)), mat('nickel'), 0, 0, -0.0051);
    this.mesh(tx, k.geo('stMouthBack', () => new THREE.CylinderGeometry(0.0052, 0.0024, 0.0062, 16, 1, true).rotateX(-Math.PI / 2)), k.color('#141416', { roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide }), 0, 0, -0.0083);
    this.mesh(stand, k.geo('stHook', () => new THREE.BoxGeometry(0.0085, 0.0011, 0.0016)), mat('nickel'), 0.0055, st.above - 0.0125, 0);
    this.props.stand = stand;

    // the cord from the foot of the receiver to the back of the base (laid out every frame, see poseCord)
    const cord = new THREE.Group();
    this.spine.add(cord);
    const cordMat = k.color('#2e2620', { roughness: 0.9 });
    const segGeo = k.geo('cordSeg', () => new THREE.CylinderGeometry(0.00062, 0.00062, 1, 5, 1, true).translate(0, 0.5, 0));
    for (let i = 0; i < CORD_SEGS; i++) {
      const m = new THREE.Mesh(segGeo, cordMat);
      m.castShadow = false;
      cord.add(m);
      this.cordSegs.push(m);
    }
    this.props.cord = cord;
  }

  /** Hang the cord between the receiver's foot and the stand's base, sagging below both (chest frame). */
  private poseCord(p: Pose): void {
    const rc = HELD.receiver;
    const st = HELD.stand;
    const d = tmpD.set(...rc.dir).normalize().multiplyScalar(rc.len + 0.0006);
    const f = headToChest(p, rc.x + d.x, rc.y + d.y, rc.z + d.z, tmpV);
    const a = tmpA.set(f.x, f.y, f.z);
    const b = tmpB.set(st.x + 0.0012, st.y - st.below + 0.0024, st.z - 0.0068);
    const c = tmpC.set((a.x + b.x) / 2 + 0.007, Math.min(a.y, b.y) - 0.022, (a.z + b.z) / 2 + 0.008);
    let px = a.x;
    let py = a.y;
    let pz = a.z;
    for (let i = 0; i < CORD_SEGS; i++) {
      const u = (i + 1) / CORD_SEGS;
      const w0 = (1 - u) * (1 - u);
      const w1 = 2 * (1 - u) * u;
      const w2 = u * u;
      const nx = w0 * a.x + w1 * c.x + w2 * b.x;
      const ny = w0 * a.y + w1 * c.y + w2 * b.y;
      const nz = w0 * a.z + w1 * c.z + w2 * b.z;
      const seg = this.cordSegs[i];
      seg.position.set(px, py, pz);
      tmpD.set(nx - px, ny - py, nz - pz);
      const len = tmpD.length();
      seg.scale.set(1, Math.max(1e-5, len), 1);
      if (len > 1e-7) seg.quaternion.setFromUnitVectors(UP, tmpD.multiplyScalar(1 / len));
      px = nx;
      py = ny;
      pz = nz;
    }
  }

  /** The furniture for a seat kind, made the first time the figure sits on one; none for the ground. */
  ensureSeat(kind: SeatKind): void {
    const was = this.props.seat;
    if (kind === 'ground') {
      if (was) was.visible = false;
      delete this.props.seat;
      return;
    }
    let seat = this.seats[kind];
    if (!seat) {
      const geo = kind === 'chair' ? this.kit.geo('chair', chairGeometry) : kind === 'bench' ? this.kit.geo('bench', benchGeometry) : this.kit.geo('stool', stoolGeometry);
      seat = this.mesh(this.root, geo, kind === 'stool' ? mat('wood') : mat('walnut'), 0, 0, -0.006);
      seat.scale.setScalar(this.look.stature);
      seat.receiveShadow = true;
      seat.name = kind;
      seat.visible = false;
      this.seats[kind] = seat;
    }
    if (was && was !== seat) {
      seat.visible = was.visible;
      was.visible = false;
    }
    this.props.seat = seat;
  }

  // --- helpers -------------------------------------------------------------------------------

  private mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  private geoLathe(key: string, profile: readonly (readonly [number, number])[], depth: number): THREE.BufferGeometry {
    return this.kit.geo(key, () => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 18).scale(1, 1, depth));
  }
}

// --- shapes ---------------------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpV = { x: 0, y: 0, z: 0 };
const CORD_SEGS = 12;

/** The low robe hangs from the waist (this far above the hip joints), its hem this far below the waist when sitting on the ground. */
const LOW_ROBE_WAIST = 0.034;
const LOW_ROBE_DROP = LOW_ROBE_WAIST + DIM.groundY - 0.0015;

/**
 * A robe spread over legs folded on the ground: from the waist it swells over
 * the thighs and knees and falls to a wide hem on the floor, further in front
 * (over the knees) than behind. Built hanging from the waist (y = 0).
 */
function lowRobeGeometry(): THREE.BufferGeometry {
  // [radius, height below the waist as a fraction of the drop]
  const profile: [number, number][] = [
    [0.0238, 0],
    [0.0268, 0.28],
    [0.033, 0.48],
    [0.044, 0.56],
    [0.055, 0.63],
    [0.0645, 0.74],
    [0.0698, 0.88],
    [0.0716, 1],
  ];
  const g = new THREE.LatheGeometry(
    profile.map(([r, f]) => new THREE.Vector2(r, -f * LOW_ROBE_DROP)),
    22,
  );
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const f = -pos.getY(i) / LOW_ROBE_DROP;
    const z = pos.getZ(i) * 0.84 + 0.018 * clamp((f - 0.25) / 0.5, 0, 1);
    pos.setZ(i, z);
  }
  g.computeVertexNormals();
  return g;
}

/** A plain wooden chair with a slatted back, its seat at a stool's height (so the same desks suit it). */
function chairGeometry(): THREE.BufferGeometry {
  const top = DIM.seatY - 0.012;
  const w = 0.05;
  const d = 0.046;
  const t = 0.005;
  const z0 = -0.002;
  const legH = top - t;
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(w, t, d).translate(0, top - t / 2, z0)];
  const backZ = z0 - d / 2 + 0.0026;
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.0028);
    parts.push(new THREE.BoxGeometry(0.0045, legH, 0.0045).translate(x, legH / 2, z0 + d / 2 - 0.0028));
    // the back legs run on up into the back posts, leaning back a little
    const post = new THREE.BoxGeometry(0.0045, legH + 0.098, 0.0045).translate(0, (legH + 0.098) / 2, 0);
    post.rotateX(-0.05);
    post.translate(x, 0, backZ);
    parts.push(post);
    // a stretcher between the legs on each side
    parts.push(new THREE.BoxGeometry(0.0028, 0.003, d - 0.006).translate(x, 0.022, z0));
  }
  // the back: a top rail and a slat between the posts
  for (const [y, hgt] of [
    [top + 0.086, 0.012],
    [top + 0.05, 0.0065],
  ] as const) {
    const rail = new THREE.BoxGeometry(w - 0.0045, hgt, 0.0028);
    rail.translate(0, y, backZ - Math.sin(0.05) * y);
    parts.push(rail);
  }
  return mergeGeometries(parts);
}

/** A plain plank bench on two slab legs, at a stool's height, long enough for two. */
function benchGeometry(): THREE.BufferGeometry {
  const top = DIM.seatY - 0.012;
  const t = 0.0055;
  const len = 0.15;
  const d = 0.042;
  const legH = top - t;
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(len, t, d).translate(0, top - t / 2, 0)];
  for (const sx of [-1, 1]) parts.push(new THREE.BoxGeometry(0.0045, legH, d - 0.008).translate(sx * (len / 2 - 0.016), legH / 2, 0));
  parts.push(new THREE.BoxGeometry(len - 0.032, 0.007, 0.0035).translate(0, legH * 0.45, 0));
  return mergeGeometries(parts);
}

/** [radius, height] from the waist pivot up (chest frame). */
const TORSO_PROFILE = [
  [0.0, -0.007],
  [0.0232, -0.006],
  [0.0242, 0.008],
  [0.0262, 0.022],
  [0.0292, 0.036],
  [0.0308, 0.047],
  [0.0298, 0.055],
  [0.0262, 0.0605],
  [0.0185, 0.0645],
  [0.0085, 0.0668],
  [0.0, 0.0675],
] as const;

/** Tunic skirt over the hips (pelvis frame). */
const HIPS_PROFILE = [
  [0.0238, 0.034],
  [0.0252, 0.022],
  [0.0272, 0.008],
  [0.0296, -0.008],
  [0.0314, -0.02],
  [0.0322, -0.027],
] as const;

/** A robe to the ankles (pelvis frame). */
const ROBE_PROFILE = [
  [0.0238, 0.034],
  [0.0258, 0.016],
  [0.0292, -0.012],
  [0.034, -0.045],
  [0.0395, -0.08],
  [0.0442, -0.112],
  [0.0456, -0.121],
] as const;

function group(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function capsule(k: Kit, key: string, r: number, len: number): THREE.BufferGeometry {
  return k.geo(key, () => new THREE.CapsuleGeometry(r, Math.max(0.001, len - 1.2 * r), 4, 10));
}

/** A darker, duller version of a colour (for hose under a robe). */
function shade(hex: string, l: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s * 0.6, hsl.l * l);
  return '#' + c.getHexString();
}

/** A messenger's satchel strap: over the right shoulder, across the chest and back to the left hip. */
function strapGeometry(): THREE.BufferGeometry {
  const front = new THREE.CatmullRomCurve3(
    [
      [-0.0262, 0.0668, 0.002],
      [-0.0172, 0.0545, 0.0212],
      [-0.0015, 0.036, 0.0232],
      [0.0165, 0.0135, 0.0212],
      [0.0302, -0.0125, 0.0182],
      [0.0352, -0.0295, 0.0102],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const back = new THREE.CatmullRomCurve3(
    [
      [-0.0262, 0.0668, 0.002],
      [-0.0172, 0.0545, -0.0212],
      [-0.0015, 0.036, -0.0232],
      [0.0165, 0.0135, -0.0212],
      [0.0302, -0.0125, -0.0182],
      [0.0352, -0.0295, -0.0015],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  return mergeGeometries([new THREE.TubeGeometry(front, 20, 0.0012, 4), new THREE.TubeGeometry(back, 20, 0.0012, 4)]);
}

/** A three-legged stool whose seat is just under a seated figure's hips. */
function stoolGeometry(): THREE.BufferGeometry {
  const top = DIM.seatY - 0.012;
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.024, 0.024, 0.0055, 16).translate(0, top - 0.00275, 0)];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    const leg = new THREE.CylinderGeometry(0.0026, 0.003, top - 0.005, 6);
    leg.rotateZ(0.08 * Math.cos(a));
    leg.rotateX(-0.08 * Math.sin(a));
    leg.translate(Math.cos(a) * 0.0165, (top - 0.005) / 2, Math.sin(a) * 0.0165);
    parts.push(leg);
  }
  return mergeGeometries(parts);
}

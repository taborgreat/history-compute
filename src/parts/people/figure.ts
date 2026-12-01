/**
 * One person on the bench (PersonFigure). Holds what the figure is doing, walks
 * it with `Motion` on the sim clock, blends between actions, and shows a name
 * tag and speech bubbles. The director (index.ts) calls `update` every frame.
 */
import * as THREE from 'three';
import { disposeTree, type Stage } from '../../bench/stage';
import type { PersonAction, PersonFigure } from '../../contracts/view';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { BLEND_IN, gaitFor, newTrack, OFF_SEAT, poseFor, WALK_SPEED, type Act, type ActCtx } from './actions';
import { armIK, blend, FIGURE_H, newPose, smoothstep } from './pose';
import { hashString, lookFor, PROP_NAMES, Rig, type AttachPoint, type Kit, type Look, type PropName, type SeatKind } from './rig';

export interface FigureEnv {
  stage: Stage;
  sim: Sim;
  kit: Kit;
  /** The director stops updating a figure once it is disposed. */
  forget(f: Figure): void;
}

export interface FigureOptions {
  name: string;
  role?: string;
  color?: string;
  position?: [number, number, number];
  scale?: number;
  /** Show the name tag (default true when there is a name). Figures on journey maps have none. */
  label?: boolean;
}

/** Options for `do` (see PersonFigureExt in index.ts). */
export interface DoOptions {
  /**
   * Drive the action from the model instead of its own loop, read every frame:
   * key and press: 0–1 (how far down); crank: the crank's angle in radians;
   * type: 0–1 strike (each new strike changes hand); listen: 0–1 click;
   * write: 0–1 where the pen is along the line (a scribe's reed: along the
   * row), each move a letter, each drop back toward 0 a new line; kneel: 0–1
   * where the hand works across the low work, from the worker's left, each
   * move setting something down; cut: 0–1 along the stroke, 0 drawn back
   * toward the body, 1 pushed away; phone: 0–1, 1 speaking, 0 listening.
   */
  drive?: () => number;
  /**
   * write, kneel: how far the pen, reed or hand is down on the work (0 lifted,
   * 1 on it), read every frame, for a model that moves its own nib (the pen's
   * `nib`, the stylus's `press`). Without it the figure presses once for each
   * step of `drive`, or writes on its own rhythm.
   */
  down?: () => number;
}

type Label = ReturnType<Stage['label']>;

/** Name tags sit this far above the head (figure units). */
const TAG_Y = FIGURE_H + 0.032;
/** Turning rate while walking, radians per simulated second. */
const WALK_TURN = 9;

const candlestick = (a: Act, look: Look) => a === 'phone' && !look.headset && look.phone === 'candlestick';

/** When each prop shows (earPen: whenever the pen isn't in the hand). */
const NEEDS: Record<PropName, (a: Act, look: Look) => boolean> = {
  tool: (a) => a === 'write',
  earPen: (a) => a !== 'write',
  page: (a) => a === 'read',
  bundle: (a) => a === 'carry',
  gift: (a) => a === 'hand-over',
  tablet: (a, look) => a === 'write' && look.writing === 'impress',
  seat: (a, look) => look.seated && look.seat !== 'ground' && !OFF_SEAT.has(a),
  blade: (a) => a === 'cut',
  receiver: candlestick,
  stand: candlestick,
  cord: candlestick,
  handset: (a, look) => a === 'phone' && !look.headset && look.phone === 'handset',
};

/** The figure's own props held in the right hand; a thing a station attaches there takes their place. */
const RIGHT_HAND: ReadonlySet<PropName> = new Set<PropName>(['tool', 'blade', 'gift']);

/** Blend time when a figure sits down, stands up or changes seat (s). */
const SEAT_BLEND = 0.45;

export class Figure implements PersonFigure {
  readonly object: THREE.Group;
  readonly name: string;
  readonly rig: Rig;
  private base: Act = 'idle';
  private shown: Act = 'idle';
  private before: Act = 'idle';
  private readonly snap = newPose();
  private readonly target = newPose();
  private readonly out = newPose();
  private blendT0 = -1e9;
  private blendDur = 0.25;
  /** When the action last changed and how long its blend takes (props switch halfway; a seat change doesn't move this). */
  private actT0 = -1e9;
  private actDur = 0.25;
  private walk: { endsAt: Time; speed: number; yaw: number } | null = null;
  private turn: { yaw: number; rate: number } | null = null;
  private readonly mx: Motion;
  private readonly mz: Motion;
  private readonly ctx: ActCtx;
  private readonly offset: number;
  private gait = 0;
  private inPlace = WALK_SPEED;
  private driveFn: (() => number) | null = null;
  private downFn: (() => number) | null = null;
  /** The seat the figure was last posed on ('' standing), so sitting down or standing up blends. */
  private seatKey = '';
  private tag: Label | null = null;
  private bubble: { label: Label; el: HTMLElement; left: number } | null = null;
  private zs: THREE.Sprite[] | null = null;
  private disposed = false;
  /** Until its clock first moves, a new figure takes up its action at once (no blend from idle). */
  private fresh = true;

  constructor(
    private readonly env: FigureEnv,
    opts: FigureOptions,
    animT: number,
  ) {
    this.name = opts.name;
    const look = lookFor(opts.name, opts.role, opts.color);
    this.rig = new Rig(env.kit, look);
    this.object = this.rig.root;
    this.object.name = opts.name ? `person:${opts.name}` : 'person';
    this.object.scale.setScalar(opts.scale ?? 1);
    const [x, y, z] = opts.position ?? [0, 0, 0];
    this.object.position.set(x, y, z);
    this.mx = new Motion(env.sim, x);
    this.mz = new Motion(env.sim, z);
    const h = hashString(`${opts.name}|${opts.role ?? ''}|${opts.color ?? ''}`);
    this.offset = (h % 997) / 37;
    const k = [0, 1, 2, 3, 4, 5].map((i) => (((h >>> (i * 5)) % 628) + i * 97) % 628 / 100);
    this.ctx = { t: 0, dt: 0, gait: 0, amp: 0.4, run: 0, drive: null, down: null, look, k, typeHand: 0, lastDrive: 0, trk: newTrack() };
    this.seatKey = look.seated ? look.seat : '';
    if (opts.label !== false && opts.name)
      this.tag = env.stage.label(this.object, opts.name, { offset: [0, TAG_Y * look.stature, 0], className: 'person-label person-name' });
    this.update(animT, 0, 0, 0);
  }

  // --- PersonFigure -----------------------------------------------------------------------

  do(action: PersonAction, opts?: DoOptions): void {
    this.act(action, opts);
  }

  walkTo(x: number, z: number, duration: Time): void {
    if (this.disposed) return;
    const o = this.object;
    // mid-walk, start from where the walk has got to now (the last frame may be a little behind)
    const x0 = this.walk ? this.mx.at() : o.position.x;
    const z0 = this.walk ? this.mz.at() : o.position.z;
    const dist = Math.hypot(x - x0, z - z0);
    this.mx.set(x0);
    this.mz.set(z0);
    this.turn = null;
    if (!(duration > 0) || dist < 1e-6) {
      o.position.x = x;
      o.position.z = z;
      this.mx.set(x);
      this.mz.set(z);
      this.walk = null;
      return;
    }
    this.mx.go(x, duration, 'linear');
    this.mz.go(z, duration, 'linear');
    this.walk = { endsAt: this.env.sim.now + duration, speed: dist / (duration / 1e6), yaw: Math.atan2(x - x0, z - z0) };
  }

  say(text: string, ms?: number): void {
    if (this.disposed) return;
    this.bubble?.label.dispose();
    const label = this.env.stage.label(this.object, '', { offset: [0, TAG_Y * this.rig.look.stature, 0], className: 'person-say-anchor' });
    const el = document.createElement('div');
    el.className = 'person-say' + (this.tag ? ' over-tag' : '');
    el.textContent = text;
    label.el.append(el);
    this.bubble = { label, el, left: (ms ?? Math.max(1800, 900 + 55 * text.length)) / 1000 };
  }

  setVisible(v: boolean): void {
    this.object.visible = v;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tag?.dispose();
    this.bubble?.label.dispose();
    this.bubble = null;
    if (this.zs) for (const z of this.zs) z.material.dispose();
    // what was attached goes with the figure, freed as the stage frees what it holds (the session's
    // people are disposed before the stage clears its root, so nothing else would free it)
    const s = this.rig.sockets;
    for (const socket of [s.head, s.chest, ...s.hand])
      for (const o of [...socket.children]) {
        socket.remove(o);
        o.traverse((x) => {
          if ((x as { isCSS2DObject?: boolean }).isCSS2DObject) (x as unknown as { element: HTMLElement }).element.remove();
        });
        disposeTree(o);
      }
    this.object.removeFromParent();
    this.env.forget(this);
  }

  // --- beyond the contract (see PersonFigureExt) ------------------------------------------------

  /** Any action, including 'ride' (journey maps only). */
  act(action: Act, opts?: DoOptions): void {
    if (this.disposed) return;
    this.base = action;
    this.driveFn = opts?.drive ?? null;
    this.downFn = opts?.down ?? null;
    if (this.fresh) this.shown = this.before = action;
  }

  /** Turn to face `yaw` (radians about y; 0 faces +z, toward the viewer) over `duration` µs of sim time. */
  face(yaw: number, duration: Time = 400_000): void {
    if (!(duration > 0)) {
      // turn at once (an infinite rate times a zero time step would be NaN)
      this.object.rotation.y = yaw;
      this.turn = null;
      return;
    }
    const d = Math.abs(Math.atan2(Math.sin(yaw - this.object.rotation.y), Math.cos(yaw - this.object.rotation.y)));
    this.turn = { yaw, rate: d / (duration / 1e6) };
  }

  /**
   * Put a hand on something on the bench: a key, a crank handle, a lever. The
   * target is a world point (or a function giving one each frame, null to let
   * go); the arm reaches it with two-bone IK over whatever the action is doing,
   * blending in and out over a fifth of a second.
   */
  reach(target: THREE.Vector3 | (() => THREE.Vector3 | null) | null, hand: 'right' | 'left' = 'right'): void {
    const s = hand === 'right' ? 0 : 1;
    const r = this.reaches[s];
    const fn = target === null ? null : typeof target === 'function' ? target : () => target;
    if (fn) {
      if (!r.fn) r.t0 = this.animNow;
      r.fn = fn;
      r.releasing = false;
    } else if (r.fn) {
      r.releasing = true;
      r.t0 = this.animNow;
    }
  }

  private readonly reaches: { fn: (() => THREE.Vector3 | null) | null; t0: number; releasing: boolean; last: THREE.Vector3 }[] = [
    { fn: null, t0: 0, releasing: false, last: new THREE.Vector3() },
    { fn: null, t0: 0, releasing: false, last: new THREE.Vector3() },
  ];
  private animNow = 0;
  private readonly reachPose = newPose();

  /** After the action's pose: move reaching arms onto their targets (pelvis frame, see armIK). */
  private applyReach(animT: number): void {
    this.animNow = animT;
    if (!this.reaches[0].fn && !this.reaches[1].fn) return;
    this.object.updateMatrixWorld(true);
    this.reachPose.set(this.out);
    let any = false;
    let weight = 0;
    for (const s of [0, 1] as const) {
      const r = this.reaches[s];
      if (!r.fn) continue;
      const u = smoothstep(0, 1, (animT - r.t0) / 0.2);
      const k = r.releasing ? 1 - u : u;
      if (r.releasing && u >= 1) {
        r.fn = null;
        r.releasing = false;
        continue;
      }
      const world = r.releasing ? r.last : r.fn();
      if (!world) continue;
      if (!r.releasing) r.last.copy(world);
      const p = this.rig.pelvis.worldToLocal(world.clone());
      armIK(this.reachPose, s, p.x, p.y, p.z, true);
      any = true;
      weight = Math.max(weight, k);
    }
    if (!any) return;
    if (weight >= 1) this.out.set(this.reachPose);
    else blend(this.out, this.out.slice() as typeof this.out, this.reachPose, weight);
    this.rig.apply(this.out);
  }

  /**
   * Hold or wear a thing: it hangs from that part's socket and follows it.
   * Its position and rotation are in the socket's frame, in figure units (a
   * figure at scale 1; the figure's `scale` applies on top): a hat built with
   * its band at the origin sits on the head, a tool built round the origin
   * sits in the fist. See index.ts for each frame. Attaching again moves it;
   * `object.removeFromParent()` takes it off. When the figure is disposed (and
   * when the bench resets), what is still attached is freed with it.
   */
  attach(object: THREE.Object3D, to: AttachPoint): void {
    if (this.disposed) return;
    this.rig.socket(to).add(object);
  }

  /**
   * Sit for desk work, or stand (the figure stands up to walk or kneel, and
   * sits again after). `seat` changes what it sits on; left out, the figure
   * sits on whatever it last sat on (a stool to start with, or what its role
   * says).
   */
  setSeated(on: boolean, seat?: SeatKind): void {
    if (this.disposed) return;
    const look = this.rig.look;
    look.seated = on;
    if (seat) look.seat = seat;
    if (on || seat) this.rig.ensureSeat(look.seat);
  }

  /** How fast the figure walks when walking in place ('walk', 'carry'), figure metres a second. */
  setInPlaceSpeed(v: number): void {
    this.inPlace = v;
  }

  get action(): Act {
    return this.base;
  }

  get walking(): boolean {
    return this.walk !== null;
  }

  // --- every frame ----------------------------------------------------------------------------

  update(animT: number, animDt: number, simDt: number, wallDt: number): void {
    if (this.disposed) return;
    if (animDt > 0) this.fresh = false;
    const o = this.object;
    if (this.walk) {
      const now = this.env.sim.now;
      o.position.x = this.mx.at(now);
      o.position.z = this.mz.at(now);
      this.turnToward(this.walk.yaw, WALK_TURN * simDt);
      if (now >= this.walk.endsAt) {
        o.rotation.y = this.walk.yaw;
        this.walk = null;
      }
    } else if (this.turn) {
      if (this.turnToward(this.turn.yaw, this.turn.rate * simDt)) this.turn = null;
    }

    const moving = this.walk !== null;
    const act: Act = moving ? (this.base === 'carry' ? 'carry' : 'walk') : this.base;
    const look = this.rig.look;
    if (act !== this.shown) {
      this.snap.set(this.out);
      this.blendT0 = this.actT0 = animT;
      this.blendDur = this.actDur = BLEND_IN[act] ?? 0.25;
      this.before = this.shown;
      this.shown = act;
    }
    // sitting down, standing up, moving to another seat
    const seatKey = look.seated ? look.seat : '';
    if (seatKey !== this.seatKey) {
      this.seatKey = seatKey;
      if (!this.fresh && !OFF_SEAT.has(act)) {
        this.snap.set(this.out);
        this.blendT0 = animT;
        this.blendDur = Math.max(SEAT_BLEND, this.blendDur);
      }
    }

    const c = this.ctx;
    if (act === 'walk' || act === 'carry' || act === 'ride') {
      const unit = Math.max(1e-6, o.scale.x * this.rig.look.stature);
      const g = gaitFor(this.walk ? this.walk.speed / unit : this.inPlace);
      this.gait += g.f * animDt;
      c.amp = g.amp;
      c.run = g.run;
    }
    c.t = animT + this.offset;
    c.dt = animDt;
    c.gait = this.gait;
    c.drive = this.driveFn ? this.driveFn() : null;
    c.down = this.downFn ? this.downFn() : null;
    poseFor(act, this.target, c);
    const w = smoothstep(0, 1, (animT - this.blendT0) / this.blendDur);
    if (w >= 1) this.out.set(this.target);
    else blend(this.out, this.snap, this.target, w);
    // props follow whichever action is mostly showing (set before the pose goes on, so the phone cord is laid out with it);
    // a hand holds one thing: while a station's own thing shows in the right hand, the figure's pen, blade or letter stays away
    const a = animT - this.actT0 >= 0.5 * this.actDur ? act : this.before;
    const rightHeld = this.rig.socket('right-hand').children.some((c) => c.visible);
    for (const p of PROP_NAMES) this.rig.setProp(p, NEEDS[p](a, look) && !(rightHeld && RIGHT_HAND.has(p)));
    this.rig.apply(this.out);
    this.applyReach(animT);

    this.tickBubble(wallDt);
    this.tickZs(animT, act === 'sleep' && w > 0.6);
  }

  /** Turn toward a yaw by at most `step` radians; true when there. */
  private turnToward(yaw: number, step: number): boolean {
    const o = this.object;
    const d = Math.atan2(Math.sin(yaw - o.rotation.y), Math.cos(yaw - o.rotation.y));
    if (Math.abs(d) <= step) {
      o.rotation.y = yaw;
      return true;
    }
    o.rotation.y += Math.sign(d) * step;
    return false;
  }

  private tickBubble(dt: number): void {
    const b = this.bubble;
    if (!b) return;
    b.left -= dt;
    if (b.left <= 0.25) b.el.classList.add('leaving');
    if (b.left <= 0) {
      b.label.dispose();
      this.bubble = null;
    }
  }

  /** Three z's rising from a dozing head. */
  private tickZs(animT: number, on: boolean): void {
    if (!on) {
      if (this.zs) for (const z of this.zs) z.visible = false;
      return;
    }
    if (!this.zs) {
      const tex = this.env.kit.tex('z', zTexture);
      this.zs = [0, 1, 2].map(() => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        this.object.add(s);
        return s;
      });
    }
    const hs = this.rig.look.stature;
    for (let i = 0; i < 3; i++) {
      const z = this.zs[i];
      const u = (((animT + this.offset) * 0.4 + i / 3) % 1 + 1) % 1;
      z.visible = true;
      z.position.set(0.012 + 0.026 * u, (FIGURE_H - 0.03 + 0.075 * u) * hs, 0.03);
      z.scale.setScalar((0.016 + 0.018 * u) * hs);
      z.material.opacity = Math.sin(Math.PI * u) * 0.85;
    }
  }
}

function zTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'italic bold 54px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(20,18,15,0.85)';
  g.strokeText('z', 32, 30);
  g.fillStyle = '#f3ecdc';
  g.fillText('z', 32, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

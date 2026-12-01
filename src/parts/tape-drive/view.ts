/**
 * The tape drive's look, and its Inside view: the UNISERVO's front panel. Two
 * reels (the full one on the left, the take-up on the right) turn as the tape
 * winds from one to the other; between them the tape drops into two loops on
 * floating pulleys, so the light capstan can start and stop it in 10 ms while
 * the heavy reels follow; across the middle the head, and the capstan that
 * pulls the tape over it. A small window shows the block under the head.
 *
 * Inside: the tape under the head magnified: eight channels of magnetized
 * patches (a pulse is a patch magnetized one way, red, between patches in the
 * erase polarity, blue), the sprocket channel with a pulse in every line, the
 * blank gaps between blocks, all moving as the tape moves.
 *
 * At scale 1 the panel is about 0.7 m wide and 1.2 m tall and the reels as the
 * tape's length and thickness make them (a scale model: the cabinet's real
 * dimensions are not the bench's).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { TapeDrive } from './model';

defineMaterial('tape-bronze', { color: 0x9c7a46, metalness: 0.85, roughness: 0.35 });
defineMaterial('tape-panel', { color: 0x6f7377, metalness: 0.35, roughness: 0.5 });
defineMaterial('tape-flange', { color: 0xc9ccd0, metalness: 0.8, roughness: 0.3, transparent: true, opacity: 0.55 });
defineMaterial('tape-cork', { color: 0xb08a5a, metalness: 0, roughness: 0.9 });

const IN = 0.0254;

export interface TapeDriveViewOptions {
  name?: string;
  /** 1 = the bench's full size (a panel about 1.2 m tall). */
  scale?: number;
  /** The wanted block, drawn amber in the magnified tape. */
  wanted?: () => number | null;
}

export interface TapeDriveView extends PartView {
  /** The magnified tape (Inside), for a camera. */
  readonly strip: THREE.Object3D;
  /** The head, for a label. */
  readonly head: THREE.Object3D;
}

/** A straight piece of tape between two points (in the panel's plane), as a thin box. */
class TapePiece {
  readonly mesh: THREE.Mesh;
  constructor(parent: THREE.Object3D) {
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.0012, 0.0127), mat('tape-bronze'));
    this.mesh.castShadow = true;
    parent.add(this.mesh);
  }
  set(a: THREE.Vector2, b: THREE.Vector2, z = 0.02): void {
    const len = a.distanceTo(b);
    this.mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, z);
    this.mesh.rotation.set(0, 0, Math.atan2(b.y - a.y, b.x - a.x));
    this.mesh.scale.set(Math.max(1e-4, len), 1, 1);
  }
}

/** The point where a tape leaving a circle (centre c, radius r) heads straight to point p, on the given side. */
function tangentFrom(c: THREE.Vector2, r: number, p: THREE.Vector2, side: 1 | -1): THREE.Vector2 {
  const d = p.clone().sub(c);
  const dist = Math.max(r * 1.0001, d.length());
  const a = Math.atan2(d.y, d.x) + side * Math.acos(r / dist);
  return new THREE.Vector2(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
}

export function buildTapeDriveView(stage: Stage, drive: TapeDrive, o: TapeDriveViewOptions = {}): TapeDriveView {
  const g = new THREE.Group();
  g.name = o.name ?? 'tape-drive';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const W = 0.7;
  const H = 1.2;
  // the cabinet and its front panel
  const cab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, H, 0.5), mat('enamel-grey'));
  cab.position.set(0, H / 2, -0.25);
  cab.castShadow = true;
  cab.receiveShadow = true;
  body.add(cab);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.1, 0.01), mat('tape-panel'));
  panel.position.set(0, H / 2 + 0.02, 0.005);
  body.add(panel);
  const s = drive.spec;
  const fullR = drive.reelRadius(s.reelFeet * 12) * IN;
  const hubR = s.hubIn * IN;
  const reelY = H - 0.2;
  const cL = new THREE.Vector2(-0.19, reelY);
  const cR = new THREE.Vector2(0.19, reelY);
  // the reels: a hub, the pack of tape (its radius as the tape on it), two flanges
  const reel = (c: THREE.Vector2) => {
    const r = new THREE.Group();
    r.position.set(c.x, c.y, 0.03);
    r.rotation.x = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(hubR, hubR, 0.016, 24), mat('steel'));
    const pack = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.0127, 48), mat('tape-bronze'));
    for (const z of [-0.0075, 0.0075]) {
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(fullR + 0.008, fullR + 0.008, 0.0015, 48), mat('tape-flange'));
      fl.position.y = z;
      r.add(fl);
    }
    // spokes, so the turning shows
    for (let k = 0; k < 3; k++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(fullR * 1.9, 0.0025, 0.012), mat('steel'));
      sp.position.y = 0.0085;
      sp.rotation.y = (k * Math.PI) / 3;
      r.add(sp);
    }
    r.add(hub, pack);
    body.add(r);
    return { r, pack };
  };
  const left = reel(cL);
  const right = reel(cR);
  // the capstan (cork-coated) and the head between the loops
  const capY = reelY - fullR - 0.11;
  const capR = 0.022;
  const capstan = new THREE.Mesh(new THREE.CylinderGeometry(capR, capR, 0.02, 32), mat('tape-cork'));
  capstan.rotation.x = Math.PI / 2;
  capstan.position.set(0.05, capY, 0.03);
  body.add(capstan);
  const capMark = new THREE.Mesh(new THREE.BoxGeometry(capR * 1.6, 0.004, 0.021), mat('iron-dark'));
  capMark.position.copy(capstan.position);
  body.add(capMark);
  const head = new THREE.Group();
  head.position.set(-0.05, capY + capR + 0.012, 0.03);
  const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.024, 0.03), mat('iron-dark'));
  head.add(headBlock);
  const headGlowMat = new THREE.MeshStandardMaterial({ color: 0x40464e, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0 });
  const gap = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.004, 0.014), headGlowMat);
  gap.position.y = -0.012;
  head.add(gap);
  body.add(head);
  // guides above the loops, and the floating loop pulleys with their arms
  const guideL = new THREE.Vector2(-0.12, capY + capR);
  const guideR = new THREE.Vector2(0.12, capY + capR);
  const pulleyR = 0.03;
  const loopBase = capY - 0.32;
  const pulley = (x: number) => {
    const p = new THREE.Group();
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(pulleyR, pulleyR, 0.018, 24), mat('steel'));
    wheel.rotation.x = Math.PI / 2;
    p.add(wheel);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.16, 0.006), mat('brass-dark'));
    arm.position.set(0, 0.09, -0.01);
    p.add(arm);
    p.position.set(x, loopBase, 0.03);
    body.add(p);
    return p;
  };
  const pL = pulley(-0.2);
  const pR = pulley(0.2);
  for (const v of [guideL, guideR]) {
    const gd = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 16), mat('nickel'));
    gd.rotation.x = Math.PI / 2;
    gd.position.set(v.x, v.y - 0.008, 0.03);
    body.add(gd);
  }
  // the tape: reel → down to its loop → up to the guide → over the head and capstan → guide → loop → reel
  const pieces = Array.from({ length: 6 }, () => new TapePiece(body));
  // the window: which block is under the head
  const win = stage.surface({ width: 0.24, height: 0.06, pxPerMetre: 2400, emissive: true, name: 'tape window' });
  win.mesh.position.set(0, 0.12, 0.012);
  body.add(win.mesh);
  // Inside: the tape under the head, magnified
  const LINES = 48;
  const stripC = document.createElement('canvas');
  stripC.width = LINES * 2 * 8;
  stripC.height = 8 * 12;
  const sctx = stripC.getContext('2d')!;
  const stripTex = new THREE.CanvasTexture(stripC);
  stripTex.colorSpace = THREE.SRGBColorSpace;
  stripTex.magFilter = THREE.NearestFilter;
  const stripMat = new THREE.MeshBasicMaterial({ map: stripTex, toneMapped: false });
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.07), stripMat);
  strip.position.set(0, capY - 0.16, 0.06);
  strip.visible = false;
  body.add(strip);
  const stripFrame = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.09, 0.004), mat('enamel-black'));
  stripFrame.position.set(0, capY - 0.16, 0.057);
  stripFrame.visible = false;
  body.add(stripFrame);
  stage.tagPart(g, 'tape-drive', () => drive.card());
  stage.tagPart(strip, 'magnetic-recording', () => ({
    'under the head': drive.activeBlock !== null ? `block ${drive.activeBlock}` : drive.position() < 0 ? 'the leader' : 'a gap between blocks',
    channels: 'sprocket, check, two zone, four excess-three',
    'a pulse': 'a patch magnetized one way (red) between patches in the erase polarity (blue): two flux changes',
  }));
  let inside = false;
  let winSig = '';
  let stripSig = '';
  const drawWindow = () => {
    const blk = drive.position() < 0 ? 'LEADER' : `BLOCK ${String(drive.headBlock()).padStart(4, '0')}`;
    const sig = `${blk}|${drive.state}`;
    if (sig === winSig) return;
    winSig = sig;
    const c = win.ctx;
    c.fillStyle = '#0d0f0c';
    c.fillRect(0, 0, win.canvas.width, win.canvas.height);
    c.fillStyle = drive.state === 'stopped' ? '#9fe3a0' : '#ffd27a';
    c.font = `bold ${Math.round(win.canvas.height * 0.42)}px "Courier New", monospace`;
    c.fillText(blk, win.canvas.width * 0.05, win.canvas.height * 0.48);
    c.font = `${Math.round(win.canvas.height * 0.3)}px sans-serif`;
    c.fillText(drive.state.toUpperCase(), win.canvas.width * 0.05, win.canvas.height * 0.88);
    win.update();
  };
  const drawStrip = () => {
    const r = drive.reel;
    const pos = drive.position();
    const lineAt = Math.floor(pos * s.density);
    const wanted = o.wanted?.() ?? null;
    const sig = `${lineAt}|${r?.version ?? -1}|${wanted}`;
    if (sig === stripSig) return;
    stripSig = sig;
    const c = sctx;
    const cw = 8;
    const ch = 12;
    c.fillStyle = '#20242a';
    c.fillRect(0, 0, stripC.width, stripC.height);
    if (r) {
      for (let k = -LINES / 2; k < LINES / 2; k++) {
        const line = lineAt + k;
        const inches = line / s.density;
        const b = Math.floor(inches / r.pitch);
        const within = Math.round((inches - b * r.pitch) * s.density);
        const blk = b >= 0 && b < r.blocks.length && within >= 0 && within < s.blockChars ? r.blocks[b] : null;
        for (let chn = 0; chn < 8; chn++) {
          for (let half = 0; half < 2; half++) {
            const x = (k + LINES / 2) * 2 * cw + half * cw;
            let col = '#283a5a';
            if (blk) {
              const v = blk.tracks[chn].cells[2 * within + half];
              col = v > 0 ? (b === wanted ? '#ffd27a' : '#e0504a') : '#3a6ad0';
            }
            c.fillStyle = col;
            c.fillRect(x + 1, chn * ch + 1, cw - 1, ch - 2);
          }
        }
      }
    }
    // the head's gap
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.fillRect(stripC.width / 2 - 1, 0, 2, stripC.height);
    stripTex.needsUpdate = true;
  };
  const v2 = (x: number, y: number) => new THREE.Vector2(x, y);
  return {
    partId: 'tape-drive',
    object: g,
    strip,
    head,
    update() {
      const lens = drive.reelLengths();
      const rl = drive.reelRadius(lens.left) * IN;
      const rr = drive.reelRadius(lens.right) * IN;
      left.pack.scale.set(rl, 1, rl);
      right.pack.scale.set(Math.max(hubR, rr), 1, Math.max(hubR, rr));
      left.r.rotation.y = drive.reelAngle(lens.left);
      right.r.rotation.y = -drive.reelAngle(lens.right);
      const pos = drive.position();
      capstan.rotation.z = -(pos * IN) / capR;
      capMark.rotation.z = capstan.rotation.z;
      // the loops: the left shortens as the capstan pulls forward, the right lengthens (the reels catch up)
      const v = drive.speed() / s.ips;
      const yl = loopBase + 0.06 * v;
      const yr = loopBase - 0.06 * v;
      pL.position.y = yl;
      pR.position.y = yr;
      const pl = v2(-0.2, yl);
      const pr = v2(0.2, yr);
      const a1 = tangentFrom(cL, rl, v2(pl.x - pulleyR, pl.y), -1);
      pieces[0].set(a1, v2(pl.x - pulleyR, pl.y));
      pieces[1].set(v2(pl.x + pulleyR, pl.y), v2(guideL.x - 0.008, guideL.y));
      pieces[2].set(v2(guideL.x, guideL.y), v2(head.position.x, capY + capR));
      pieces[3].set(v2(head.position.x, capY + capR), v2(guideR.x, guideR.y));
      pieces[4].set(v2(guideR.x + 0.008, guideR.y), v2(pr.x - pulleyR, pr.y));
      const a2 = tangentFrom(cR, Math.max(hubR, rr), v2(pr.x + pulleyR, pr.y), 1);
      pieces[5].set(v2(pr.x + pulleyR, pr.y), a2);
      headGlowMat.emissiveIntensity = drive.activeBlock !== null ? 1.6 : 0;
      drawWindow();
      if (inside) drawStrip();
    },
    setInside(on) {
      inside = on;
      strip.visible = on;
      stripFrame.visible = on;
      if (on) {
        stripSig = '';
        drawStrip();
      }
    },
    state: () => drive.card(),
    dispose() {
      headGlowMat.dispose();
      stripTex.dispose();
      stripMat.dispose();
    },
  };
}

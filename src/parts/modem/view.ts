/**
 * The modem's looks (born at H5): an acoustic coupler with a telephone
 * handset pressed into its rubber cups, and the sound of the line.
 *
 *   const coupler = buildCouplerView(stage, line.originate, { name: 'coupler', onClick: () => … });
 *   stage.root.add(coupler.object);
 *   const desk = buildDeskSetView(stage, set, { dial });   // the telephone part's 500 set (or buildHandsetView alone)
 *   coupler.seat(desk.handset.object);        // into the cups; desk.cradle() takes it back
 *   const sound = new ModemSound(audio, line); // every frame: sound.update(ctx.clock)
 *
 * Real size: the coupler is about 26 × 13 cm, its cups 7 cm across and 16 cm
 * apart, to take the handset of a Western Electric 500 set (earpiece and
 * mouthpiece about 16 cm apart). Front: CARRIER, SEND and RECEIVE lamps and
 * the ORIGINATE · ANSWER switch. Inside (the case goes see-through): the
 * small loudspeaker under the mouthpiece cup that plays the modem's tones
 * into the handset, the microphone under the earpiece cup that hears the far
 * modem's, and the modem's board: the oscillator, the receive filter, the two
 * tone detectors and the slicer.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { AudioEngine } from '../../contracts/view';
import { defineMaterial, glowMaterial, mat } from '../materials';
import { EarpiecePlayer } from '../telephone/audio-io';
import { buildHandsetView } from '../telephone/desk';
import type { Bell103, ModemLine } from './model';
import './modem.css';

defineMaterial('coupler-case', { color: 0x4a4f55, metalness: 0.25, roughness: 0.45 });
defineMaterial('coupler-face', { color: 0xc8c2b0, metalness: 0.05, roughness: 0.5 });
defineMaterial('coupler-rubber', { color: 0x161616, metalness: 0, roughness: 0.95 });
defineMaterial('handset-black', { color: 0x111113, metalness: 0.15, roughness: 0.35 });

export interface CouplerView {
  readonly object: THREE.Group;
  /** Where a handset sits in the cups, in the coupler's own space (earpiece in the left cup). */
  readonly seatPose: { position: THREE.Vector3; rotation: THREE.Euler };
  /** Put a handset into the cups (it becomes the coupler's child). */
  seat(handset: THREE.Object3D): void;
  update(): void;
  setInside(on: boolean): void;
  dispose(): void;
}

const W = 0.26;
const HGT = 0.065;
const D = 0.13;
const CUP_X = 0.08;
const CUP_R = 0.036;
const CUP_H = 0.034;

/** A one-piece desk-set handset: the telephone part's G-type handset of the 500 set (src/parts/telephone/desk.ts); about 21 cm, its earpiece at −x. */
export function buildHandset(name = 'handset'): THREE.Group {
  return buildHandsetView({ name }).object;
}

export function buildCouplerView(stage: Stage, modem: Bell103, o: { name?: string; onClick?: () => void } = {}): CouplerView {
  const g = new THREE.Group();
  g.name = o.name ?? 'coupler';
  // the case: a grey box with a cream face
  const box = new THREE.Mesh(new THREE.BoxGeometry(W, HGT, D), mat('coupler-case'));
  box.position.y = HGT / 2;
  box.castShadow = true;
  box.receiveShadow = true;
  box.userData.casing = true;
  g.add(box);
  const face = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, HGT * 0.6, 0.002), mat('coupler-face'));
  face.position.set(0, HGT * 0.45, D / 2 + 0.001);
  face.userData.casing = true;
  g.add(face);
  // the cups
  for (const x of [-CUP_X, CUP_X]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(CUP_R, CUP_R * 0.9, CUP_H, 28, 1, true), mat('coupler-rubber'));
    cup.position.set(x, HGT + CUP_H / 2 - 0.004, 0);
    cup.castShadow = true;
    g.add(cup);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(CUP_R, 0.004, 8, 28), mat('coupler-rubber'));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, HGT + CUP_H - 0.004, 0);
    g.add(rim);
  }
  // lamps: CARRIER, SEND, RECEIVE
  const lamp = (x: number, color: number) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x000000, emissiveIntensity: 1.4 });
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 12), m);
    l.rotation.x = Math.PI / 2;
    l.position.set(x, HGT * 0.5, D / 2 + 0.003);
    g.add(l);
    return { m, color };
  };
  const lamps = { carrier: lamp(-0.09, 0x3fe06a), send: lamp(-0.06, 0xffb347), receive: lamp(-0.03, 0xffb347) };
  const labels: { dispose(): void }[] = [];
  labels.push(stage.label(g, 'CARRIER  SEND  RECEIVE', { offset: [-0.06, HGT * 0.5 - 0.018, D / 2 + 0.01], className: 'modem-face' }));
  // the ORIGINATE · ANSWER switch, at originate
  const sw = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.012, 0.006), mat('steel'));
  sw.position.set(0.07, HGT * 0.5, D / 2 + 0.005);
  sw.rotation.z = modem.mode === 'originate' ? 0.4 : -0.4;
  g.add(sw);
  labels.push(stage.label(g, `${modem.mode === 'originate' ? 'ORIG' : 'ANS'}`, { offset: [0.07, HGT * 0.5 - 0.018, D / 2 + 0.01], className: 'modem-face' }));

  // inside: the loudspeaker under the mouthpiece cup (right), the microphone under the earpiece cup (left), the board
  const inside = new THREE.Group();
  inside.name = 'coupler-inside';
  const speaker = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.014, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x9a7b4f, side: THREE.DoubleSide, roughness: 0.8 }));
  speaker.rotation.x = Math.PI;
  speaker.position.set(CUP_X, HGT - 0.012, 0);
  inside.add(speaker);
  const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 16), mat('nickel'));
  mic.position.set(-CUP_X, HGT - 0.01, 0);
  inside.add(mic);
  const board = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.003, D * 0.7), new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.6 }));
  board.position.set(0, 0.012, 0);
  inside.add(board);
  const chip = (x: number, z: number, label: string, off: [number, number, number]) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, 0.018), mat('iron-dark'));
    c.position.set(x, 0.017, z);
    inside.add(c);
    labels.push(stage.label(c, label, { offset: off, inside: true, className: 'modem-inside' }));
    return c;
  };
  chip(0.055, 0.028, `oscillator ${modem.tx.space}/${modem.tx.mark}`, [0.07, -0.012, 0.09]);
  chip(-0.055, 0.028, `filter ${modem.rx.space}–${modem.rx.mark}`, [-0.07, -0.012, 0.09]);
  chip(-0.055, -0.03, 'detectors · slicer', [-0.07, 0.07, -0.03]);
  // the tone the oscillator is making, as a glowing ring on the speaker; what the detectors decide, on the board
  const ringMat = glowMaterial(0x6fd3ff, 1.2);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0025, 8, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(CUP_X, HGT - 0.006, 0);
  inside.add(ring);
  const slicerMat = glowMaterial(0x7ee081, 1.2);
  const slicer = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.012), slicerMat);
  slicer.position.set(0.0, 0.017, -0.03);
  inside.add(slicer);
  labels.push(stage.label(speaker, 'speaker → mouthpiece', { offset: [0.06, 0.075, 0], inside: true, className: 'modem-inside' }));
  labels.push(stage.label(mic, 'earpiece → microphone', { offset: [-0.06, 0.075, 0], inside: true, className: 'modem-inside' }));
  g.add(inside);
  inside.visible = false;

  stage.tagPart(g, 'acoustic-coupler', () => ({ ...modem.stateCard() }));
  stage.tagPart(board, 'modem', () => modem.stateCard());
  if (o.onClick) stage.interact(g, { cursor: 'pointer', onClick: () => o.onClick?.() });

  const seatPose = { position: new THREE.Vector3(0, HGT + CUP_H + 0.006, 0), rotation: new THREE.Euler(0, 0, 0) };
  let lastTd = true;
  let tdAt = 0;
  let rdAt = 0;
  return {
    object: g,
    seatPose,
    seat(handset) {
      g.add(handset);
      handset.position.copy(seatPose.position);
      handset.rotation.copy(seatPose.rotation);
    },
    update() {
      const now = performance.now();
      const td = modem.td?.value ?? true;
      if (td !== lastTd || !td) tdAt = now;
      lastTd = td;
      if (!modem.rd.value) rdAt = now;
      lamps.carrier.m.emissive.setHex(modem.carrier.value ? lamps.carrier.color : 0x000000);
      lamps.send.m.emissive.setHex(modem.sending && now - tdAt < 120 ? lamps.send.color : 0x000000);
      lamps.receive.m.emissive.setHex(modem.carrier.value && now - rdAt < 120 ? lamps.receive.color : 0x000000);
      const f = modem.tone.value;
      ring.visible = f > 0;
      ringMat.emissive.setHex(f === modem.tx.mark ? 0x7ee081 : 0x6fd3ff);
      slicerMat.emissive.setHex(!modem.carrier.value ? 0x333333 : modem.decision ? 0x7ee081 : 0xff8f3c);
    },
    setInside(on) {
      inside.visible = on;
    },
    dispose() {
      for (const l of labels) l.dispose();
    },
  };
}

/**
 * The line's sound, played through the bench's one audio engine (so the
 * shared mute and limiter apply), at real speed only: tones can't be heard
 * slowed down. Call `update(ctx.clock)` every frame.
 */
export class ModemSound {
  /** Hear the line (the person may turn it off). */
  enabled = true;
  private readonly ear: EarpiecePlayer;
  private readAt: number;

  constructor(
    audio: AudioEngine,
    private readonly line: ModemLine,
    volume = 0.3,
  ) {
    this.ear = new EarpiecePlayer(audio);
    this.ear.volume = volume;
    this.readAt = line.sound.written;
  }

  set volume(v: number) {
    this.ear.volume = v;
  }

  update(clock: { readonly running: boolean; readonly speed: number }): void {
    const { samples, next } = this.line.sound.read(this.readAt);
    this.readAt = next;
    const real = clock.running && Math.abs(clock.speed - 1) < 0.05;
    if (real && this.enabled && samples.length) this.ear.push(samples, 0.45);
    else this.ear.reset();
  }

  dispose(): void {
    this.ear.dispose();
  }
}

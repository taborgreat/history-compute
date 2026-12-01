/**
 * The clay envelope's look.
 *
 *  bulla: a hollow clay ball about 6–7 cm across. Open, it is a bowl with the
 *         tokens in it; each token pressed on the outside leaves its mark in a
 *         ring around the ball; closed, the top goes on and a cylinder seal is
 *         rolled around its middle. Broken, it falls open in shards.
 *  case:  a clay skin around a tablet, the address pressed on its face and a
 *         seal rolled along it. Broken, the case lifts off in pieces.
 *
 * Inside: the shell turns see-through (a casing), so you can see what is in it
 * without breaking it, as a CT scan sees into unopened envelopes today.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { writeText } from '../../../codes/cuneiform';
import { mat } from '../../materials';
import '../materials';
import { buildImpression, buildToken } from '../tokens/view';
import { CLAY_CSS, paintClay, pressSign, signWidth } from '../tablet/draw';
import type { ClayEnvelope } from './model';

export interface EnvelopeViewOptions {
  name?: string;
}

export interface EnvelopeView extends PartView {
  /** Where a token dropped in lands, in the envelope's space. */
  dropPoint(): THREE.Vector3;
}

/** A seal's rolled frieze: a band of little figures (deterministic), as a texture. */
function friezeTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 48;
  const g = c.getContext('2d')!;
  paintClay(g, c.width, c.height, CLAY_CSS.dry[0], CLAY_CSS.dry[1], seed);
  g.strokeStyle = 'rgba(70,40,22,0.85)';
  g.lineWidth = 3;
  g.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const x = 20 + i * 64;
    // a horned animal and a standing figure, alternately, as on Uruk-period seals
    g.beginPath();
    if (i % 2 === 0) {
      g.moveTo(x, 34);
      g.lineTo(x + 28, 34);
      g.moveTo(x + 4, 34);
      g.lineTo(x + 4, 42);
      g.moveTo(x + 24, 34);
      g.lineTo(x + 24, 42);
      g.moveTo(x + 28, 34);
      g.lineTo(x + 34, 24);
      g.quadraticCurveTo(x + 40, 12, x + 30, 8);
    } else {
      g.arc(x + 14, 12, 5, 0, Math.PI * 2);
      g.moveTo(x + 14, 17);
      g.lineTo(x + 14, 34);
      g.lineTo(x + 8, 44);
      g.moveTo(x + 14, 34);
      g.lineTo(x + 20, 44);
      g.moveTo(x + 6, 24);
      g.lineTo(x + 22, 22);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function buildEnvelopeView(stage: Stage, env: ClayEnvelope, o: EnvelopeViewOptions = {}): EnvelopeView {
  const g = new THREE.Group();
  g.name = o.name ?? 'envelope';
  const content = new THREE.Group();
  content.name = 'envelope-contents';
  g.add(content);
  const shell = new THREE.Group();
  shell.name = 'envelope-shell';
  shell.userData.casing = true;
  g.add(shell);
  const shards = new THREE.Group();
  g.add(shards);
  let built = '';
  let frieze: THREE.CanvasTexture | null = null;

  const R = env.size / 2;
  const clayMat = mat('clay-wet');

  const clear = (grp: THREE.Group) => {
    for (const c of [...grp.children]) {
      grp.remove(c);
      c.traverse((x) => {
        const m = x as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    }
  };

  const buildBulla = () => {
    // the tokens inside, in a little heap
    env.tokens.forEach((k, i) => {
      const t = buildToken(k, 'clay-dry');
      const a = i * 2.39996;
      const rr = Math.min(R * 0.55, 0.004 + 0.0035 * Math.sqrt(i));
      t.position.set(Math.cos(a) * rr, -R * 0.62 + Math.floor(i / 9) * 0.004, Math.sin(a) * rr);
      t.rotation.y = a * 1.3;
      content.add(t);
    });
    if (env.broken) {
      // two halves fallen apart
      for (const s of [-1, 1]) {
        const half = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 14, s < 0 ? 0 : Math.PI, Math.PI), mat('clay-dry'));
        half.rotation.z = s * 1.2;
        half.position.set(s * R * 0.9, -R * 0.35, 0);
        half.castShadow = true;
        shards.add(half);
      }
      return;
    }
    const closed = env.closed;
    // the bowl (and the lid once it is closed); open, it shows its inside
    // open, the bowl shows its inside too (its own material, so the shared clay keeps one side)
    const bowlMat = closed ? mat('clay') : new THREE.MeshStandardMaterial({ color: 0x8f5d3c, roughness: 0.6, side: THREE.DoubleSide });
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 16, 0, Math.PI * 2, closed ? 0 : Math.PI * 0.42, closed ? Math.PI : Math.PI * 0.58), bowlMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    shell.add(bowl);
    if (!closed) {
      // the hollow inside, darker (its own material: shared library materials are never changed)
      const inner = new THREE.Mesh(new THREE.SphereGeometry(R * 0.93, 24, 14, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58), new THREE.MeshStandardMaterial({ color: 0x6e4a30, roughness: 1, side: THREE.BackSide }));
      shell.add(inner);
    }
    // the marks on the outside: a ring around the upper half
    const marks = env.outsideTokens;
    marks.forEach((k, i) => {
      const lon = (i / Math.max(8, marks.length)) * Math.PI * 2 + 0.3;
      const lat = closed ? 0.45 : -0.15;
      const m = buildImpression(k);
      const n = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
      m.position.copy(n).multiplyScalar(R * 1.002);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      m.scale.setScalar(0.85);
      shell.add(m);
    });
    if (closed) {
      frieze ??= friezeTexture(3);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.004, R * 1.004, R * 0.34, 32, 1, true), new THREE.MeshStandardMaterial({ map: frieze, roughness: 0.95, transparent: true, opacity: 0.92 }));
      band.position.y = -R * 0.05;
      shell.add(band);
    }
  };

  const buildCase = () => {
    const tb = env.tablet;
    if (!tb) return;
    const m = env.size;
    const W = tb.width + m * 2;
    const H = tb.height + m * 2;
    const T = tb.thickness + m * 2;
    if (env.broken) {
      // the case lifted off in pieces beside the tablet
      const pieces: [number, number, number, number][] = [
        [-W * 0.75, 0, -H * 0.1, 0.5],
        [W * 0.72, 0, H * 0.18, -0.7],
        [-W * 0.2, 0, H * 0.78, 1.2],
      ];
      pieces.forEach(([x, , z, rot], i) => {
        const p = new THREE.Mesh(new RoundedBoxGeometry(W * (0.42 + 0.1 * i), T * 0.32, H * 0.42, 2, T * 0.12), mat('clay-dry'));
        p.position.set(x, T * 0.16, z);
        p.rotation.y = rot;
        p.castShadow = true;
        shards.add(p);
      });
      return;
    }
    const box = new THREE.Mesh(new RoundedBoxGeometry(W, T, H, 4, Math.min(T * 0.45, 0.01)), env.closed ? mat('clay') : clayMat);
    box.position.y = T / 2 - m;
    box.castShadow = true;
    box.receiveShadow = true;
    shell.add(box);
    // the address and the seal on its face
    const ppm = 7000;
    const face = stage.surface({ width: W * 0.86, height: H * 0.86, pxPerMetre: ppm, name: 'case-face' });
    face.mesh.rotation.x = -Math.PI / 2;
    face.mesh.position.y = T - m + 0.0003;
    const ctx = face.ctx;
    const cw = face.canvas.width;
    const chh = face.canvas.height;
    paintClay(ctx, cw, chh, CLAY_CSS[env.closed ? 'leather-hard' : 'wet'][0], CLAY_CSS.wet[1], 11);
    const px = 0.0055 * ppm;
    let x = px * 0.4;
    let y = px * 0.4;
    for (const mark of env.outside) {
      if (mark.kind === 'address' && mark.text) {
        for (const { word } of writeText(mark.text)) {
          if (!word) continue;
          for (const s of word.signs) {
            const w = signWidth(ctx, s.sign.glyph, s.value, px);
            if (x + w > cw - px * 0.4) {
              x = px * 0.4;
              y += px * 1.3;
            }
            pressSign(ctx, s.sign.glyph, s.value, x, y, px);
            x += w + px * 0.08;
          }
          x += px * 0.4;
        }
      }
      if (mark.kind === 'seal') {
        frieze ??= friezeTexture(5);
        const img = frieze.image as HTMLCanvasElement;
        ctx.globalAlpha = 0.85;
        ctx.drawImage(img, 0, 0, img.width, img.height, 0, chh * 0.62, cw * 1.8, chh * 0.22);
        ctx.globalAlpha = 1;
      }
    }
    face.update();
    shell.add(face.mesh);
  };

  const sync = () => {
    const key = `${env.tokens.length}|${env.outside.length}|${env.closed}|${env.broken}|${!!env.tablet}`;
    if (key === built) return;
    built = key;
    clear(content);
    clear(shell);
    clear(shards);
    if (env.kind === 'bulla') buildBulla();
    else buildCase();
    stage.applyCasings();
  };
  sync();
  const off = env.changed.on(sync);
  stage.tagPart(g, 'clay-envelope', () => env.state());
  return {
    partId: 'clay-envelope',
    object: g,
    update: sync,
    setInside() {},
    state: () => env.state(),
    dropPoint: () => new THREE.Vector3(0, -R * 0.4, 0),
    dispose() {
      off();
      frieze?.dispose();
    },
  };
}

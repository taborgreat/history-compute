/**
 * The sky behind M1's bench: a painted screen standing at the back of the
 * table, looking south over low hills, east on the left. It shows the time of
 * day (sky colour, the sun, the stars) and the moon at its phase and its place:
 * the moon lags the sun by about 49 minutes a day, so the thin crescent sets
 * soon after the sun, and the full moon rises as the sun sets.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { SYNODIC_MONTH, type Moon } from './model';

export interface Sky {
  readonly group: THREE.Group;
  /** Redraw for the time t (sim µs) and the time of day in hours. */
  draw(t: number, hourOfDay: number): void;
}

const W = 1.5;
const H = 0.7;

export function buildSky(stage: Stage, moon: Moon): Sky {
  const group = new THREE.Group();
  group.name = 'sky';
  const surface: CanvasSurface = stage.surface({ width: W, height: H, pxPerMetre: 640, emissive: true, name: 'sky-screen' });
  group.add(surface.mesh);
  // a plain wooden frame and two feet, so it reads as a painted screen on the bench
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.8 });
  const bar = (w: number, h: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), frameMat);
    m.position.set(x, y, -0.006);
    group.add(m);
  };
  bar(W + 0.04, 0.02, 0, H / 2 + 0.01);
  bar(W + 0.04, 0.02, 0, -H / 2 - 0.01);
  bar(0.02, H + 0.04, -W / 2 - 0.01, 0);
  bar(0.02, H + 0.04, W / 2 + 0.01, 0);
  for (const sx of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.16), frameMat);
    foot.position.set(sx * W * 0.42, -H / 2 - 0.07, 0.04);
    group.add(foot);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.02), frameMat);
    post.position.set(sx * W * 0.42, -H / 2 - 0.035, 0);
    group.add(post);
  }

  const c = surface.canvas;
  const g = surface.ctx;
  const cw = c.width;
  const ch = c.height;
  const horizon = ch * 0.78;
  // stars and hills, fixed
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const stars = Array.from({ length: 160 }, () => ({ x: rnd() * cw, y: rnd() * horizon * 0.95, r: 0.6 + rnd() * 1.6, a: 0.4 + rnd() * 0.6 }));
  const hills: number[] = [];
  for (let x = 0; x <= cw; x += 8) hills.push(horizon - 18 - 22 * Math.sin(x / 140) - 12 * Math.sin(x / 47 + 1.3) - 8 * Math.sin(x / 23));

  /** Height above the horizon (−1..1) and x across the sky for a body whose "hour" is h (the sun's is the clock). */
  const place = (h: number) => {
    const hh = ((h % 24) + 24) % 24;
    const alt = Math.sin((2 * Math.PI * (hh - 6)) / 24);
    // across the screen from east (left, rising at 6) to west (right, setting at 18)
    const u = (hh - 6) / 12;
    return { alt, x: cw * (0.06 + 0.88 * u), y: horizon - alt * horizon * 0.82 };
  };

  const draw = (t: number, hour: number) => {
    const sun = place(hour);
    // sky colour: night, dusk, day
    const day = Math.max(0, Math.min(1, (sun.alt + 0.08) / 0.3));
    const dusk = Math.max(0, 1 - Math.abs(sun.alt) / 0.16);
    const top = mix([12, 16, 34], [96, 150, 214], day);
    const low = mix(mix([22, 26, 46], [170, 200, 230], day), [236, 140, 84], dusk * 0.85);
    const grd = g.createLinearGradient(0, 0, 0, horizon);
    grd.addColorStop(0, rgb(top));
    grd.addColorStop(1, rgb(low));
    g.fillStyle = grd;
    g.fillRect(0, 0, cw, ch);
    // stars, when it is dark enough
    const dark = 1 - Math.max(day, dusk * 0.7);
    if (dark > 0.05) {
      for (const st of stars) {
        g.globalAlpha = st.a * dark;
        g.fillStyle = '#fffbe8';
        g.beginPath();
        g.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    // the sun
    if (sun.alt > -0.05) {
      g.fillStyle = 'rgba(255,236,170,0.95)';
      g.beginPath();
      g.arc(sun.x, sun.y, 19, 0, Math.PI * 2);
      g.fill();
    }
    // the moon: it lags the sun by its age
    const age = moon.age(t);
    const mh = hour - (24 * age) / SYNODIC_MONTH;
    const mp = place(mh);
    if (mp.alt > -0.06) drawMoon(g, mp.x, mp.y, 22, age, dark);
    // the hills
    g.fillStyle = rgb(mix([10, 10, 14], [64, 74, 52], day));
    g.beginPath();
    g.moveTo(0, ch);
    hills.forEach((y, i) => g.lineTo(i * 8, y));
    g.lineTo(cw, ch);
    g.closePath();
    g.fill();
    g.fillStyle = rgb(mix([6, 6, 9], [44, 52, 36], day));
    g.fillRect(0, horizon + 4, cw, ch - horizon);
    // east and west, faintly
    g.fillStyle = 'rgba(240,230,210,0.55)';
    g.font = '15px Georgia, serif';
    g.fillText('east', 14, horizon + 30);
    g.textAlign = 'right';
    g.fillText('west', cw - 14, horizon + 30);
    g.textAlign = 'left';
    surface.update();
  };

  return { group, draw };
}

function drawMoon(g: CanvasRenderingContext2D, x: number, y: number, r: number, age: number, dark: number): void {
  const phase = (2 * Math.PI * age) / SYNODIC_MONTH; // 0 new, π full
  // the unlit disc, faintly (earthshine), then the lit part
  g.fillStyle = `rgba(60,64,80,${0.25 + 0.4 * dark})`;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  const lit = '#f6f0dc';
  const waxing = age < SYNODIC_MONTH / 2;
  // half the disc lit on the sun's side (the west, the right, while waxing), then the terminator's ellipse
  g.fillStyle = lit;
  g.beginPath();
  g.arc(x, y, r, -Math.PI / 2, Math.PI / 2, !waxing);
  g.closePath();
  g.fill();
  const k = Math.cos(phase); // 1 new … −1 full
  const ex = Math.abs(k) * r;
  g.beginPath();
  g.ellipse(x, y, Math.max(0.01, ex), r, 0, 0, Math.PI * 2);
  if (k > 0) {
    // a crescent: the ellipse darkens part of the lit half
    g.fillStyle = `rgba(60,64,80,${0.25 + 0.4 * dark})`;
    g.save();
    g.beginPath();
    g.rect(waxing ? x : x - r, y - r, r, 2 * r);
    g.clip();
    g.beginPath();
    g.ellipse(x, y, Math.max(0.01, ex), r, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  } else {
    // gibbous: the ellipse adds light to the other half
    g.fillStyle = lit;
    g.fill();
  }
  // a soft halo at night
  if (dark > 0.3) {
    g.fillStyle = `rgba(246,240,220,${0.08 * dark})`;
    g.beginPath();
    g.arc(x, y, r * 1.8, 0, Math.PI * 2);
    g.fill();
  }
}

function mix(a: number[], b: number[], u: number): number[] {
  return a.map((x, i) => x + (b[i] - x) * u);
}
function rgb(c: number[]): string {
  return `rgb(${c.map((x) => Math.round(x)).join(',')})`;
}

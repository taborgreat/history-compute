/**
 * The letters on the bench: the sheet on the writing desk (the letter being
 * written, or the one that came in), the boy who carries them, and the strip
 * map of his walk across town (people.journey). Everything is posed from the
 * Post's timetable at sim.now.
 */
import * as THREE from 'three';
import type { ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { sec } from '../../core/time';
import type { Letter, Post } from './post';

type V3 = [number, number, number];

export interface LetterBench {
  /** What the person at the desk is doing with a letter now: writing it, reading it, or nothing. */
  activity(): 'writing' | 'reading' | null;
  status(): string;
  frame(): void;
  dispose(): void;
}

export function buildLetterBench(ctx: ViewContext, post: Post, o: { desk: V3; door: V3; map: V3 }): LetterBench {
  const { stage, people, sim } = ctx;
  const g = new THREE.Group();
  g.name = 'letters';
  stage.root.add(g);

  // the writing desk: a sheet, an inkwell, a quill
  const sheet = stage.surface({ width: 0.12, height: 0.16, pxPerMetre: 3600, name: 'the letter' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.rotation.z = 0.08;
  sheet.mesh.position.set(o.desk[0], 0.0012, o.desk[2]);
  g.add(sheet.mesh);
  const well = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.026, 16), mat('enamel-black'));
  well.position.set(o.desk[0] + 0.09, 0.013, o.desk[2] - 0.05);
  well.castShadow = true;
  const quill = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0004, 0.15, 6), mat('paper'));
  quill.position.set(o.desk[0] + 0.095, 0.06, o.desk[2] - 0.055);
  quill.rotation.set(-0.2, 0, 0.45);
  const wax = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.05), new THREE.MeshStandardMaterial({ color: 0x8e1b16, roughness: 0.5 }));
  wax.position.set(o.desk[0] + 0.1, 0.006, o.desk[2] + 0.04);
  wax.rotation.y = 0.4;
  g.add(well, quill, wax);

  // the boy
  const boy = people.figure({ name: 'a boy', role: 'messenger boy', position: [...o.door] }) as PersonFigureExt;
  boy.face(Math.PI / 2, 0);

  let journey: JourneyView | null = null;
  let shownLetter: Letter | null = null;
  let boyState = '';
  let drawn = '';

  const drawSheet = (l: Letter | null) => {
    const now = sim.now;
    let text = '';
    let note = '';
    if (l) {
      if (l.dir === 'out') {
        const k = l.writeTo !== null && now < l.writeTo ? Math.floor(((now - (l.writeFrom ?? now)) / Math.max(1, l.writeTo - (l.writeFrom ?? 0))) * Array.from(l.written).length) : Array.from(l.written).length;
        text = Array.from(l.written).slice(0, Math.max(0, k)).join('');
        note = now < l.departsAt ? (l.writeTo !== null && now < l.writeTo ? 'writing…' : 'folding and sealing') : 'sent';
      } else if (now >= l.arrivesAt) {
        text = l.written;
        note = now < l.readAt ? 'reading…' : 'read';
      } else note = 'a letter is on its way';
    }
    const sig = `${l?.id}:${text.length}:${note}`;
    if (sig === drawn) return;
    drawn = sig;
    const { ctx: x, canvas } = sheet;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = '#f3ecd9';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#2b2620';
    x.font = `italic ${Math.round(H * 0.052)}px "Segoe Script", "Bradley Hand", Georgia, cursive`;
    let line = '';
    let y = H * 0.12;
    for (const word of text.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (x.measureText(t).width > W * 0.86 && line) {
        x.fillText(line, W * 0.07, y);
        line = word;
        y += H * 0.075;
      } else line = t;
    }
    if (line) x.fillText(line, W * 0.07, y);
    x.fillStyle = 'rgba(80,60,40,0.6)';
    x.font = `${Math.round(H * 0.04)}px Georgia, serif`;
    x.fillText(note, W * 0.07, H * 0.95);
    sheet.update();
  };

  return {
    activity() {
      const l = post.last;
      if (!l) return null;
      const now = sim.now;
      if (l.dir === 'out' && now < l.departsAt) return 'writing';
      if (l.dir === 'in' && now >= l.arrivesAt && now < l.readAt) return 'reading';
      return null;
    },
    status() {
      const l = post.last;
      if (!l) return 'none yet';
      const ph = post.phase(l);
      return `${l.dir === 'in' ? 'from' : 'to'} ${l.dir === 'in' ? l.from : l.to}: ${ph}`;
    },
    frame() {
      const l = post.last;
      const now = sim.now;
      // the journey map for the newest letter
      if (l && l !== shownLetter) {
        shownLetter = l;
        journey?.dispose();
        journey = people.journey({ from: l.from, to: l.to, km: l.km, by: l.by, departsAt: l.departsAt, arrivesAt: l.arrivesAt, position: [...o.map] });
      }
      drawSheet(l);
      // the boy, from the letter's timetable: waits at the door, walks off with a letter, or brings one in
      let phase = 'waiting';
      if (l) {
        if (l.dir === 'out') phase = now < l.departsAt ? 'waiting' : now < l.departsAt + sec(4) ? 'leaving' : now < l.arrivesAt ? 'away' : 'waiting';
        else phase = now < l.arrivesAt ? 'away' : now < l.arrivesAt + sec(5) ? 'coming' : now < l.readAt + sec(2) ? 'handing' : 'waiting';
      }
      if (phase !== boyState) {
        boyState = phase;
        const edge: [number, number] = [o.door[0] - 0.4, o.door[2]];
        switch (phase) {
          case 'leaving':
            boy.setVisible(true);
            boy.do('carry');
            boy.walkTo(edge[0], edge[1], Math.max(0, l!.departsAt + sec(4) - now));
            break;
          case 'away':
            boy.setVisible(false);
            boy.walkTo(edge[0], edge[1], 0);
            break;
          case 'coming':
            boy.setVisible(true);
            boy.do('carry');
            boy.walkTo(o.desk[0] - 0.05, o.desk[2] - 0.12, Math.max(0, l!.arrivesAt + sec(5) - now));
            break;
          case 'handing':
            boy.setVisible(true);
            boy.do('hand-over');
            break;
          default:
            boy.setVisible(true);
            boy.do('idle');
            boy.walkTo(o.door[0], o.door[2], sec(3));
        }
      }
    },
    dispose() {
      journey?.dispose();
      boy.dispose();
    },
  };
}

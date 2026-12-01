/**
 * H6's bench: four Unix machines in a row, as scale models (alder, yours, at
 * the left; dogwood, your friend's, at the right), each with its Bell 103
 * data set and its automatic calling unit; the telephone lines between
 * neighbours on poles along the back; a window on the night sky and a clock
 * with the date; each machine's spool as a stack of cards; your friend's
 * mailbox. At the front left, 1971: two TENEX machines at BBN and their IMP.
 *
 * A line lights while its two machines are on a call; a machine's lamps flash
 * while its modem talks. At 1× speed you can hear a call's tones.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { ModemSound } from '../../parts/modem/view';
import type { UucpCall } from '../../systems/net/uucp';
import { h } from '../../ui/dom';
import { MACHINES, type H6Model, type MachineName } from './model';
import './h6.css';

defineMaterial('h6-pdp11', { color: 0x8a3b3b, metalness: 0.15, roughness: 0.5 });
defineMaterial('h6-rack', { color: 0xc9c2b0, metalness: 0.1, roughness: 0.55 });
defineMaterial('h6-tenex', { color: 0x3c5d82, metalness: 0.15, roughness: 0.5 });
defineMaterial('h6-box', { color: 0x6b6f73, metalness: 0.2, roughness: 0.5 });
defineMaterial('h6-card', { color: 0xe9dfc0, metalness: 0, roughness: 0.9 });

const X: Record<MachineName, number> = { alder: -0.84, birch: -0.28, cedar: 0.28, dogwood: 0.84 };
const Z = -0.12;
const POLE_Z = -0.42;
const LINE_Y = 0.28;

export function buildUucpView(ctx: ViewContext, model: H6Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const root = new THREE.Group();
  root.name = 'h6';
  stage.root.add(root);
  const labels: { dispose(): void; set?(t: string): void }[] = [];
  const disposers: (() => void)[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- the window on the sky, and the clock ---------------------------------------------------------------------------------
  const sky = stage.surface({ width: 1.2, height: 0.42, pxPerMetre: 700, emissive: true, name: 'sky' });
  sky.mesh.position.set(0, 0.5, -0.66);
  root.add(sky.mesh);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.48, 0.02), mat('walnut'));
  frame.position.set(0, 0.5, -0.675);
  root.add(frame);
  const clockTag = stage.label(sky.mesh, '', { offset: [0.42, -0.13, 0.03], className: 'h6-clock' });
  labels.push(clockTag);
  const stars = Array.from({ length: 60 }, (_, i) => [((i * 97) % 100) / 100, ((i * 53) % 100) / 160]);
  let skyKey = '';
  const drawSky = (hour: number) => {
    const key = hour.toFixed(1);
    if (key === skyKey) return;
    skyKey = key;
    const { ctx: g, canvas } = sky;
    const day = Math.max(0, Math.min(1, Math.cos(((hour - 13) / 12) * Math.PI) * 1.6 + 0.5));
    const top = `rgb(${Math.round(8 + 90 * day)},${Math.round(12 + 140 * day)},${Math.round(30 + 190 * day)})`;
    const bottom = `rgb(${Math.round(20 + 150 * day)},${Math.round(24 + 170 * day)},${Math.round(50 + 180 * day)})`;
    const grad = g.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    g.fillStyle = grad;
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (day < 0.4) {
      g.fillStyle = `rgba(255,255,235,${0.9 - day * 2})`;
      for (const [x, y] of stars) g.fillRect(x * canvas.width, y * canvas.height, 2, 2);
      g.beginPath();
      g.arc(canvas.width * 0.82, canvas.height * 0.25, 14, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = 'rgba(255,240,180,0.9)';
      g.beginPath();
      g.arc(canvas.width * (0.1 + 0.8 * ((hour - 6) / 12)), canvas.height * 0.3, 18, 0, Math.PI * 2);
      g.fill();
    }
    // rooftops
    g.fillStyle = 'rgba(10,10,14,0.85)';
    for (let i = 0; i < 14; i++) {
      const w = canvas.width / 14;
      const hgt = 18 + ((i * 37) % 30);
      g.fillRect(i * w, canvas.height - hgt, w - 3, hgt);
    }
    sky.update();
  };

  // ---- the four machines ----------------------------------------------------------------------------------------------------
  interface MachineObj {
    group: THREE.Group;
    lamps: THREE.MeshStandardMaterial[];
    dsLamp: THREE.MeshStandardMaterial;
    cards: THREE.Mesh[];
    spoolTag: { set(t: string): void };
    /** Inside: the spool directory, L.sys, and a call's g protocol. */
    insideTag: { set(t: string): void };
    pole: THREE.Vector3;
  }
  const objs = new Map<MachineName, MachineObj>();
  const cardGeo = new THREE.BoxGeometry(0.05, 0.003, 0.03);
  for (const spec of MACHINES) {
    const g = new THREE.Group();
    g.name = `machine-${spec.name}`;
    const x = X[spec.name];
    // a PDP-11 in a rack: about 1:6
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.13), mat('h6-rack'));
    rack.position.set(0, 0.15, 0);
    rack.castShadow = true;
    rack.userData.casing = true;
    g.add(rack);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.003), mat('h6-pdp11'));
    panel.position.set(0, 0.22, 0.066);
    g.add(panel);
    const lamps: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x331111, emissive: 0x000000, emissiveIntensity: 1.3 });
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.002), m);
      l.position.set(-0.04 + i * 0.0115, 0.235, 0.069);
      g.add(l);
      lamps.push(m);
    }
    // the disk below the panel
    const disk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.004), mat('h6-box'));
    disk.position.set(0, 0.1, 0.066);
    g.add(disk);
    // the Bell 103 data set and the 801 calling unit beside it
    const ds = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.06), mat('h6-box'));
    ds.position.set(0.11, 0.02, 0.03);
    ds.castShadow = true;
    g.add(ds);
    const dsLamp = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x000000, emissiveIntensity: 1.5 });
    const dl = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.006, 0.002), dsLamp);
    dl.position.set(0.11, 0.03, 0.061);
    g.add(dl);
    const acu = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.05), mat('enamel-grey'));
    acu.position.set(0.11, 0.0175, -0.045);
    g.add(acu);
    stage.tagPart(ds, 'modem', () => ({ machine: spec.name, 'on a call': model.machine(spec.name).onPhone.value ? 'yes' : 'no', speed: '300 baud, Bell 103' }));
    stage.tagPart(acu, 'automatic-calling-unit', () => ({ number: model.machine(spec.name).machine.phone }), {
      name: 'Automatic calling unit (Bell 801)',
      rule: 'Dials the telephone for the computer: uucico hands it the number from L.sys, and it sends the dial pulses itself. With it a machine can call another at 2 a.m. with nobody there.',
    });
    // the spool: a card for each job
    const cards: THREE.Mesh[] = [];
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Mesh(cardGeo, mat('h6-card'));
      c.position.set(-0.11, 0.003 + i * 0.0045, 0.06);
      c.visible = false;
      g.add(c);
      cards.push(c);
    }
    g.position.set(x, 0, Z);
    root.add(g);
    stage.tagPart(rack, 'unix-machine', () => {
      const m = model.machine(spec.name);
      return { machine: spec.name, user: spec.user, place: spec.place, spool: m.sys.spool.map((j) => j.summary).join('; ') || 'empty', mail: [...m.sys.mailboxes.values()].reduce((s, b) => s + b.length, 0), news: m.sys.news.length };
    }, { name: `${spec.name}: a Unix machine with UUCP`, rule: 'Its mail program puts a letter for another machine in the spool, with an execute file saying what the far machine should do with it. At the hour in L.sys, cron starts uucico, which has the calling unit dial the neighbour and copies the files over the g protocol; the far machine’s uuxqt runs rmail, which delivers the letter or queues it for the next machine.' });
    labels.push(stage.label(g, `${spec.name}\n${spec.user} · ${spec.place}`, { offset: [0, 0.4, 0], className: 'h6-machine' }));
    const spoolTag = stage.label(g, '', { offset: [-0.11, 0.09, 0.08], className: 'h6-spool' });
    labels.push(spoolTag);
    const insideTag = stage.label(g, '', { offset: [0, 0.56, 0.05], className: 'h6-inside', inside: true });
    labels.push(insideTag);
    objs.set(spec.name, { group: g, lamps, dsLamp, cards, spoolTag, insideTag, pole: v3(x + 0.11, LINE_Y, POLE_Z) });
  }

  // ---- the telephone lines between neighbours ----------------------------------------------------------------------------------
  interface LineObj {
    mat: THREE.MeshStandardMaterial;
    a: MachineName;
    b: MachineName;
    tag: { el: HTMLElement; set(t: string): void };
  }
  const lines: LineObj[] = [];
  for (const p of Object.values(X)) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, LINE_Y + 0.01, 8), mat('pole-wood'));
    pole.position.set(p + 0.11, (LINE_Y + 0.01) / 2, POLE_Z);
    pole.castShadow = true;
    root.add(pole);
  }
  for (const s of model.schedule) {
    const A = objs.get(s.from)!;
    const B = objs.get(s.to)!;
    const m = new THREE.MeshStandardMaterial({ color: 0x2a2a28, emissive: 0x000000, emissiveIntensity: 1.2, roughness: 0.7 });
    const pa = A.pole;
    const pb = B.pole;
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    mid.y -= 0.03;
    const curve = new THREE.CatmullRomCurve3([v3(X[s.from] + 0.11, 0.04, Z), pa, mid, pb, v3(X[s.to] + 0.11, 0.04, Z)]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.0022, 6), m);
    tube.name = `line-${s.from}-${s.to}`;
    root.add(tube);
    const tag = stage.label(tube, '', { offset: [mid.x, mid.y - 0.1, mid.z + 0.05], className: 'h6-call' });
    labels.push(tag);
    lines.push({ mat: m, a: s.from, b: s.to, tag });
  }

  // ---- your friend's mailbox, at dogwood ---------------------------------------------------------------------------------
  const mailbox = new THREE.Group();
  mailbox.name = 'mailbox';
  const env = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 0.04), mat('paper'));
  mailbox.add(env);
  mailbox.position.set(X.dogwood - 0.02, 0.003, Z + 0.16);
  root.add(mailbox);
  const mailTag = stage.label(mailbox, '', { offset: [0, 0.05, 0], className: 'h6-spool' });
  labels.push(mailTag);

  // ---- 1971: two TENEX machines at BBN and their IMP ------------------------------------------------------------------------
  const bbn = new THREE.Group();
  bbn.name = 'bbn-1971';
  const tenex = (x: number, name: string) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.05), mat('h6-tenex'));
    c.position.set(x, 0.06, 0);
    c.castShadow = true;
    c.name = name;
    bbn.add(c);
  };
  tenex(-0.07, 'BBN-TENEXA');
  tenex(0.07, 'BBN-TENEXB');
  const imp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.04), mat('enamel-grey'));
  imp.position.set(0, 0.04, -0.04);
  bbn.add(imp);
  const impLamp = glowMaterial(0x333333, 0.2);
  const il = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 0.002), impLamp);
  il.position.set(0, 0.065, -0.019);
  bbn.add(il);
  for (const x of [-0.07, 0.07]) bbn.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(x, 0.01, 0), v3(x / 2, 0.006, -0.02), v3(0, 0.01, -0.04)]), 10, 0.0018, 5), mat('rubber')));
  bbn.position.set(-0.98, 0, 0.36);
  root.add(bbn);
  labels.push(stage.label(bbn, '1971 · BBN: two PDP-10s\njoined only through the ARPANET', { offset: [0, 0.2, 0], className: 'h6-machine' }));
  const bbnTag = stage.label(bbn, '', { offset: [0.07, 0.14, 0.03], className: 'h6-spool' });
  labels.push(bbnTag);
  stage.tagPart(bbn, 'arpanet-mail', () => ({ 'FRIEND@BBN-TENEXB': `${model.arpanet.mailbox.length} message(s)` }), {
    name: 'Mail with @ (Tomlinson, 1971)',
    rule: 'SNDMSG takes your message and an address, user@host; CPYNET sends it over the ARPANET to the host after the @, which adds it to the user’s MAILBOX file. One name for the machine: the network finds the way.',
  });

  // ---- people ------------------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'seated', position: [X.alder - 0.02, 0, Z + 0.3], scale: 1 });
  you.setSeated(true, 'chair');
  you.object.rotation.y = Math.PI;
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [X.dogwood + 0.06, 0, Z + 0.32], scale: 1 });
  friend.setSeated(true, 'chair');
  friend.object.rotation.y = Math.PI;
  let youDoing = '';
  let friendDoing = '';
  let lettersSeen = 0;

  // ---- sound: the call on the line now, at real speed --------------------------------------------------------------------
  let sound: ModemSound | null = null;
  let soundFor: UucpCall | null = null;

  // ---- cameras ------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.85, 1.55], target: [0, 0.16, -0.1] });
  stage.addView('alder (yours)', { position: [X.alder + 0.15, 0.4, 0.55], target: [X.alder, 0.15, Z] });
  stage.addView('dogwood (your friend’s)', { position: [X.dogwood - 0.15, 0.4, 0.55], target: [X.dogwood, 0.15, Z] });
  stage.addView('The lines', { position: [0, 0.45, 0.4], target: [0, 0.22, POLE_Z] });
  stage.addView('1971 at BBN', { position: [-0.85, 0.3, 0.75], target: [-0.98, 0.06, 0.36] });
  stage.setView('Overview', false);

  // ---- HUD ---------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'UUCP at night', corner: 'tr', className: 'h6-panel' });
  const setNow = hud.readout(panel, 'Now', '');
  const setCall = hud.readout(panel, 'Calling', '');
  const setSched = hud.readout(panel, 'Calls', '');
  const setMail = hud.readout(panel, 'Friend’s mail', '');
  const row = h('div', { class: 'h6-hud-row' });
  row.append(
    h('button', { class: 'btn small primary', title: 'Mail your message to birch!cedar!dogwood!friend', onclick: () => model.adapter.carry?.() }, 'Mail your message'),
    h('button', { class: 'btn small', title: 'Post an article to net.general from alder', onclick: () => model.post('Is anyone out there?', 'Posted from alder.') }, 'Post to net.general'),
    h('button', { class: 'btn small', title: '1971: SNDMSG to FRIEND@BBN-TENEXB', onclick: () => model.arpanet.send('QWERTYUIOP') }, '1971: mail with @'),
  );
  panel.append(row, h('div', { class: 'h6-hint' }, 'Run the clock fast through the night. Change who calls whom, and when, in the Code lens. At 1× you can hear a call.'));

  // ---- Inside: what is in each machine's spool, its L.sys, and the call's g protocol -----------------------------------------
  let insideAt = 0;
  const insideText = (name: MachineName): string => {
    const m = model.machine(name);
    const lines: string[] = ['/usr/spool/uucp'];
    for (const j of m.sys.spool.slice(0, 4)) lines.push(` ${j.data.name}→${j.to}`);
    if (m.sys.spool.length > 4) lines.push(` … ${m.sys.spool.length - 4} more`);
    if (!m.sys.spool.length) lines.push(' (empty)');
    lines.push('L.sys');
    for (const nb of m.sys.neighbors.values()) lines.push(nb.callAt === null ? ` ${nb.name} (calls us)` : ` ${nb.name} ${formatTimeOfDay(nb.callAt)}`);
    const cur = model.current;
    if (cur && (cur.from === name || cur.to === name)) {
      const sess = cur.from === name ? cur.call.caller : cur.call.called;
      const st = sess?.link.stats;
      lines.push(`uucico: ${cur.call.stage}`);
      if (st) lines.push(` g ${st.sent} out ${st.received} in`, ` ${st.bad} bad ${st.resent} again`);
    }
    return lines.join('\n');
  };

  // ---- every frame -------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  return {
    frame() {
      const now = performance.now();
      const c = model.clock();
      drawSky(c.hour);
      // the calls: lines light while their two machines talk
      const cur = model.current;
      for (const l of lines) {
        const on = !!cur && ((cur.from === l.a && cur.to === l.b) || (cur.from === l.b && cur.to === l.a));
        l.mat.emissive.setHex(on ? (cur!.call.stage === 'talking' ? 0x2f9f5a : 0x9f6f2f) : 0x000000);
        l.tag.el.style.visibility = on ? 'visible' : 'hidden';
        if (on) l.tag.set(`${cur!.from} → ${cur!.to}: ${cur!.call.stage}`);
      }
      for (const spec of MACHINES) {
        const o = objs.get(spec.name)!;
        const m = model.machine(spec.name);
        const talking = m.onPhone.value;
        o.lamps.forEach((mt, i) => mt.emissive.setHex(talking ? ((i + Math.floor(now / 80)) % 3 === 0 ? 0xff6040 : 0x401010) : (i + Math.floor(now / 900)) % 5 === 0 ? 0x802020 : 0x200808));
        o.dsLamp.emissive.setHex(talking ? 0x3fe06a : 0x000000);
        const n = m.sys.spool.length;
        o.cards.forEach((card, i) => (card.visible = i < n));
        o.spoolTag.set(n ? `spool: ${n} job${n === 1 ? '' : 's'}` : 'spool: empty');
        if (stage.mode === 'inside' && now - insideAt > 250) o.insideTag.set(insideText(spec.name));
      }
      if (now - insideAt > 250) insideAt = now;
      const box = model.friendMail;
      mailTag.set(`friend’s mailbox: ${box.length}`);
      bbnTag.set(model.arpanet.mailbox.length ? `FRIEND’s MAILBOX: ${model.arpanet.mailbox.length}` : model.arpanet.sending ? 'sending…' : '');
      impLamp.emissive.setHex(model.arpanet.sending ? 0xffc04a : 0x222222);
      // sound: the call now
      const call = cur?.call ?? null;
      if (call !== soundFor) {
        sound?.dispose();
        sound = call ? new ModemSound(audio, call.line, 0.25) : null;
        soundFor = call;
      }
      sound?.update(ctx.clock);
      // people: you write in the evening; your friend sleeps at night and reads in the morning
      const yNow = c.hour >= 21 || c.hour < 7 ? (c.hour >= 21 && c.hour < 23.5 ? 'type' : 'sleep') : 'idle';
      if (yNow !== youDoing) {
        youDoing = yNow;
        you.do(yNow as 'type' | 'sleep' | 'idle');
      }
      const fNow = c.hour >= 23 || c.hour < 7.5 ? 'sleep' : box.length ? 'read' : 'idle';
      if (fNow !== friendDoing) {
        friendDoing = fNow;
        friend.do(fNow as 'sleep' | 'read' | 'idle');
      }
      if (box.length > lettersSeen && !(c.hour >= 23 || c.hour < 7.5)) {
        lettersSeen = box.length;
        friend.say('A letter from alder, by way of birch and cedar!', 2600);
      }
      if (now - hudAt > 150) {
        hudAt = now;
        clockTag.set(`${c.date.slice(0, 10)} · ${formatTimeOfDay(c.hour)}${c.night ? ' · night' : ''}`);
        setNow(`${c.date.slice(0, 10)} ${formatTimeOfDay(c.hour)}`);
        setCall(cur ? `${cur.from} → ${cur.to} (${cur.call.stage})` : 'nobody');
        setSched(model.schedule.map((s) => `${s.from}→${s.to} ${formatTimeOfDay(s.hour)}`).join(' · '));
        setMail(box.length ? `${box.length}: from ${box[box.length - 1].from}` : 'none yet');
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const l of labels) l.dispose();
      sound?.dispose();
    },
  };
}

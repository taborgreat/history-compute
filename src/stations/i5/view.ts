/**
 * I5's bench: your Sun-3/50 (sun1) on the left, your friend's (sun2) on the
 * right, the file server (fs) at the far left, and the lab's Ethernet along
 * the back with a tap for each machine. Each Sun's screen is painted from
 * its frame buffer's bits; its keyboard and its optical mouse on its pad
 * stand in front. You and your friend are figurines at your desks.
 *
 * Point at a Sun's screen and its mouse slides on the pad to bring the
 * cursor under your pointer; press to press its left button (Shift and press,
 * or your right button, for its right button: the menu on the background).
 * Your keyboard types on the Sun your hands are at (the HUD's choice, or the
 * last screen you pointed at). In Inside, each screen outlines the rasterop
 * it is doing, the server's cabinet opens on its Eagle's platters and arm,
 * and the cable lights where a frame is.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration, ms, type Time } from '../../core/time';
import { bindComputerKeys, bindCtrlKeys, InputClock } from '../../parts/keyboard/view';
import type { PersonFigureExt } from '../../parts/people';
import type { SunWorkstation } from '../../systems/sun';
import { buildSunView, SUN_GLASS, type SunView } from '../../systems/sun/view';
import { NFS_PROGRAM, NFSPROC } from '../../systems/unix/nfs';
import { CABLE_M, FS, SUN1, SUN2 } from './lab';
import type { DeskId, I5Model } from './model';
import { buildCoax, buildServer } from './view-machines';
import './i5.css';

/** Where things stand on the table, m. */
const AT: Record<DeskId, [number, number]> = { sun1: [-0.45, -0.02], sun2: [0.6, -0.02] };
const SERVER_AT: [number, number] = [-1.08, -0.3];
const CABLE_Z = -0.78;
/** Metres along the cable to x on the table. */
const tapX = (m: number) => -1.246 + 0.0615 * m;

export function buildI5View(ctx: ViewContext, m: I5Model): StationView {
  const { stage, hud, people, audio, sim, clock } = ctx;
  const root = stage.root;
  const offs: (() => void)[] = [];

  // ---- the Suns -------------------------------------------------------------------------------------------------------------
  const suns: Record<DeskId, SunView> = {
    sun1: buildSunView(stage, m.lab.sun1, { name: 'sun1', at: AT.sun1, maxHz: 20, onUse: () => use('sun1') }),
    sun2: buildSunView(stage, m.lab.sun2, { name: 'sun2', at: AT.sun2, maxHz: 8, onUse: () => use('sun2') }),
  };
  for (const v of Object.values(suns)) root.add(v.group);
  stage.label(suns.sun1.group.getObjectByName('sun1-machine')!, 'sun1: your Sun-3/50', { offset: [0, 0.6, 0] });
  stage.label(suns.sun2.group.getObjectByName('sun2-machine')!, 'sun2: your friend’s Sun-3/50', { offset: [0, 0.6, 0] });

  // ---- the server and the cable ------------------------------------------------------------------------------------------------
  const server = buildServer();
  server.group.position.set(SERVER_AT[0], 0, SERVER_AT[1]);
  root.add(server.group);
  stage.tagPart(server.group, 'fs-server', () => ({ ...serverState() }), {
    name: 'fs: the file server (a Sun-3/160S)',
    rule: 'A 68020 at 16.67 MHz with a Fujitsu Eagle disk (380 MB as Sun formatted it, 3,961 rpm). Everyone’s home directory and mailbox are on it. Four nfsd processes wait in its kernel; each takes a request, does it against the disk as the user who asked, and sends the reply. It remembers nothing between requests: a request names the file by a handle that says which file system and which i-node.',
  });
  stage.label(server.group, 'fs: the file server (Sun-3/160S, Eagle disk)', { offset: [0, 0.7, 0] });
  stage.label(server.platters, 'the Eagle: six platters', { inside: true, offset: [0, 0.1, 0] });
  const coax = buildCoax({
    x0: tapX(0),
    x1: tapX(CABLE_M),
    z: CABLE_Z,
    taps: [
      { x: tapX(FS.tap), to: new THREE.Vector3(SERVER_AT[0], 0.05, SERVER_AT[1] - 0.3) },
      { x: tapX(SUN1.tap), to: new THREE.Vector3(AT.sun1[0], 0.05, AT.sun1[1] - 0.44) },
      { x: tapX(SUN2.tap), to: new THREE.Vector3(AT.sun2[0], 0.05, AT.sun2[1] - 0.44) },
    ],
  });
  root.add(coax.group);
  stage.tagPart(coax.group, 'ethernet', () => ({ frames: m.lab.segment.totals.frames, collisions: m.lab.segment.totals.collisions }), {
    name: 'The lab’s Ethernet, 10 Mbit/s',
    rule: 'One coaxial cable that every machine taps into (H3). Each frame is heard by every machine; the one it is addressed to keeps it. TCP/IP rides in the frames (H4): the mail tool’s SMTP on TCP, NFS’s calls and replies on UDP. An NFS reply of 8 KB is too big for one frame (1,500 bytes): IP cuts it into six fragments, and the workstation puts them back together.',
  });
  stage.label(coax.group, 'Ethernet, 10 Mbit/s', { offset: [tapX(1.5), 0.03, CABLE_Z] });

  // ---- the people ------------------------------------------------------------------------------------------------------------------
  const seat = (d: DeskId): [number, number, number] => [AT[d][0] - 0.3, 0, AT[d][1] + 0.38];
  const figs: Record<'you' | 'friend', PersonFigureExt> = {
    you: people.figure({ name: 'you', position: seat('sun1') }) as PersonFigureExt,
    friend: people.figure({ name: 'your friend', position: seat('sun2') }) as PersonFigureExt,
  };
  for (const f of Object.values(figs)) {
    f.setSeated(true, 'chair');
    f.face(Math.PI * 0.8, 0);
    f.do('idle');
  }
  const figAt: Record<'you' | 'friend', DeskId | 'gone'> = { you: 'sun1', friend: 'sun2' };

  // ---- cameras ---------------------------------------------------------------------------------------------------------------------
  const scr = (d: DeskId) => suns[d].screenCentre;
  stage.addView('The bench', { position: [-0.32, 1.1, 2.0], target: [-0.26, 0.22, -0.3] });
  stage.addView('Your Sun', { position: [AT.sun1[0], 0.48, 0.75], target: [AT.sun1[0], 0.32, -0.1] });
  stage.addView('Your Sun’s screen', { position: [scr('sun1').x, scr('sun1').y + 0.01, scr('sun1').z + 0.56], target: [scr('sun1').x, scr('sun1').y, scr('sun1').z], minDistance: 0.08 });
  stage.addView('Your friend’s Sun', { position: [AT.sun2[0], 0.48, 0.75], target: [AT.sun2[0], 0.32, -0.1] });
  stage.addView('Your friend’s screen', { position: [scr('sun2').x, scr('sun2').y + 0.01, scr('sun2').z + 0.56], target: [scr('sun2').x, scr('sun2').y, scr('sun2').z], minDistance: 0.08 });
  stage.addView('The server and the cable', { position: [-0.95, 0.75, 0.55], target: [-0.9, 0.25, -0.45] });
  // close looks at a part of a screen (its windows are where each person's ~/.suntools puts them)
  const dotAt = (d: DeskId, x: number, y: number): [number, number, number] => {
    const c = scr(d);
    return [c.x - SUN_GLASS.w / 2 + x / 3200, c.y + SUN_GLASS.h / 2 - y / 3200, c.z];
  };
  const close = (name: string, d: DeskId, x: number, y: number, dist: number) => {
    const t = dotAt(d, x, y);
    stage.addView(name, { position: [t[0], t[1] + 0.005, t[2] + dist], target: t, minDistance: 0.05 });
  };
  close('Your shell, close', 'sun1', 342, 210, 0.3);
  close('Your mail tool, close', 'sun1', 910, 300, 0.32);
  close('Your friend’s mail tool, close', 'sun2', 910, 300, 0.32);
  stage.setView(m.active === 'sun2' ? 'Your friend’s Sun' : 'The bench', false);

  // ---- your hands: the keyboard of the Sun you're at ----------------------------------------------------------------------------
  const input = new InputClock(sim);
  let keysOff: (() => void) | null = null;
  const bindKeys = () => {
    keysOff?.();
    const sun = m.desks[m.active].sun;
    const a = bindComputerKeys(stage, sun.kbd.keyboard, { at: (w) => input.now(w) });
    const b = bindCtrlKeys(stage, (code) => sun.type(String.fromCharCode(code), { cps: 30 }));
    keysOff = () => {
      a();
      b();
    };
  };
  const use = (d: DeskId) => {
    if (m.active === d) return;
    m.setActive(d);
    bindKeys();
  };
  bindKeys();
  offs.push(() => keysOff?.());
  for (const d of ['sun1', 'sun2'] as DeskId[]) offs.push(m.desks[d].sun.kbd.keyboard.pressed.on(() => audio.play('key-down', { volume: 0.18 })));

  // ---- the HUD ---------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Sun workstations, 1986', corner: 'tl' });
  const hint = document.createElement('div');
  hint.className = 'i5-hint';
  hint.textContent = 'Point at a Sun’s screen: its optical mouse follows you. Drag a window by its title; the keyboard goes to the window under the cursor. Right-click (or Shift-click) the background for the menu. Type in the shell: ls, cat notes, mount. Send your message from the mail tool: Write, the name, Return, the text, Send.';
  panel.append(hint);
  const read: Record<string, (s: string) => void> = {};
  read.hands = hud.readout(panel, 'Your hands', '—');
  read.sun1 = hud.readout(panel, 'sun1', '—');
  read.sun2 = hud.readout(panel, 'sun2', '—');
  read.nfs = hud.readout(panel, 'NFS', '—');
  read.rop = hud.readout(panel, 'Rasterop', '—');
  const row = () => {
    const r = document.createElement('div');
    r.className = 'i5-row';
    panel.append(r);
    return r;
  };
  const r1 = row();
  const auto = hud.button(r1, 'Send the message', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { primary: true, title: 'The writer writes the rest of your message in the mail tool and sends it; the reader’s mail tool finds it on the server' });
  hud.button(r1, 'Log in here', () => {
    const d = m.active;
    const owner = m.desks[d].sun.sessionUser ? null : d === 'sun2' && !m.desks.sun2.person ? 'you' : m.desks[d].owner;
    if (owner) m.logIn(d, owner);
  }, { title: 'The person at this Sun types their name at its “login:”' });
  hud.button(r1, 'Watch a window move', () => {
    const sun = m.desks[m.active].sun;
    const w = sun.ws.desk.windows.filter((x) => !x.menu).slice(-1)[0];
    if (!w) return;
    clock.setSpeed(0.02);
    clock.setRunning(true);
    const op = m.desks[m.active].person?.op;
    const tx = w.rect.x + 40;
    const ty = w.rect.y + 8;
    const step = (dt: number, fn: () => void) => sim.after(dt, fn, 'the hand drags a window');
    if (op) op.stop();
    sun.pointTo(tx, ty);
    step(ms(120), () => sun.button(0, true));
    for (let k = 1; k <= 6; k++) step(ms(120) + k * ms(60), () => sun.pointTo(tx + k * 20, ty + k * 12));
    step(ms(600), () => sun.button(0, false));
  }, { title: 'Slows the clock to 1/50 and drags the front window: watch the bits move (try the Inside lens)' });
  hud.button(r1, 'Watch NFS read a file', () => {
    const d = m.desks[m.active];
    const op = d.person?.op;
    const shell = op?.shellWindow();
    if (!op || !shell || !d.sun.sessionUser) return;
    watching?.off();
    watching = null;
    clock.setRunning(true);
    op.stop();
    // the person types the command; then the clock slows, RETURN goes down, and the clock stops with the
    // READ's call and its reply side by side in the Wire lens
    op.run([
      { label: 'pointing at the shell', doing: 'pointing', act: () => op.glide(shell.win.rect.x + 220, shell.win.rect.y + 120) },
      { label: 'typing “cat notes”', doing: 'typing', act: () => d.sun.type('cat notes') + ms(100) },
      { label: 'about to press RETURN', act: () => void (watching = watchNfs(d.sun)) },
    ]);
  }, { title: 'Your shell runs cat notes with the clock slowed to 1/100, and the clock stops when the file’s bytes are in: the READ call and its reply side by side in the Wire lens (drag the lens to the right for the LOOKUPs before it; a second time, the client’s caches answer most of it)' });
  /**
   * The NFS watch, a frame at a time (a speed set while the sim runs counts only from the next frame): slow the
   * clock to 1/100; press RETURN; then stop the clock exactly where the Wire lens, at its first width, begins just
   * before the READ call (or, with no READ, the first call), so the call and its reply are both in view and
   * nothing earlier writes over their labels.
   */
  interface Watch {
    sun: SunWorkstation;
    phase: 'slow' | 'return' | 'reading';
    stopAt: Time | null;
    /** No READ, no call at all: stop here anyway. */
    latest: Time;
    off: () => void;
  }
  let watching: Watch | null = null;
  const watchNfs = (sun: SunWorkstation): Watch => {
    const w: Watch = { sun, phase: 'slow', stopAt: null, latest: Infinity, off: () => {} };
    const span = ctx.wire.span;
    let lastIn = -Infinity; // when the reply before the READ's call came in
    let readAt: Time | null = null;
    let first = true;
    w.off = sun.rpc.events.on((e) => {
      if (w.phase !== 'reading' || e.prog !== NFS_PROGRAM) return;
      if (e.what === 'send call' && readAt === null) {
        const before = Math.min(ms(0.5), (e.t - lastIn) / 2);
        if (e.proc === NFSPROC.READ) {
          readAt = e.t;
          w.stopAt = null; // wait for its reply
        } else if (first) w.stopAt = e.t - before + span;
        first = false;
      } else if (e.what === 'receive reply' && readAt === null) lastIn = e.t;
      else if (e.what === 'receive reply' && e.proc === NFSPROC.READ && readAt !== null && w.stopAt === null)
        w.stopAt = Math.max(sim.now + 1, readAt - Math.min(ms(0.5), (readAt - lastIn) / 2) + span);
    });
    return w;
  };
  const watchStep = () => {
    const w = watching;
    if (!w || !clock.running) return;
    if (w.phase === 'slow') {
      clock.setSpeed(0.01);
      w.phase = 'return';
      return;
    }
    if (w.phase === 'return') {
      w.phase = 'reading';
      w.latest = sim.now + ms(150);
      w.sun.kbd.keyboard.tap('cr', ms(70), 'auto');
      return;
    }
    // the next frame might run past the stop (a frame runs at most a quarter second's worth): run to it here and stop
    const stop = Math.min(w.stopAt ?? Infinity, w.latest);
    if (sim.now + 0.25e6 * clock.speed < stop) return;
    if (stop > sim.now) sim.runUntil(stop);
    clock.setRunning(false);
    w.off();
    watching = null;
  };
  const r2 = row();
  const handButtons: Record<DeskId, HTMLButtonElement> = {
    sun1: hud.button(r2, 'Hands at sun1', () => use('sun1'), { title: 'Your keyboard types on sun1' }),
    sun2: hud.button(r2, 'Hands at sun2', () => use('sun2'), { title: 'Your keyboard types on sun2' }),
  };
  hud.button(r2, 'Right button', () => {
    const sun = m.desks[m.active].sun;
    const down = sun.mouse.mouse.buttons[2];
    sun.button(2, !down);
  }, { title: 'Hold (or let go) the Sun’s right button where its cursor is: on the background, the menu' });

  const serverState = () => ({
    nfsd: `${m.lab.fs.nfs.idle} of 4 waiting`,
    'requests served': m.lab.fs.nfs.served.length,
    'disk arm at cylinder': m.lab.fs.unix.rootDisk.head,
    'disk busy': m.lab.fs.unix.rootDisk.busy,
  });

  // ---- inside ----------------------------------------------------------------------------------------------------------------------
  offs.push(
    stage.onMode((mode) => {
      const on = mode === 'inside';
      for (const v of Object.values(suns)) v.setInside(on);
    }),
  );

  // ---- every frame -----------------------------------------------------------------------------------------------------------------
  let spin = 0;
  const describe = (d: DeskId): string => {
    const desk = m.desks[d];
    const s = desk.sun;
    const who = desk.person ? `${desk.person.who === 'you' ? 'you' : 'your friend'}${desk.person.op.task ? `: ${desk.person.op.task}` : ''}` : 'nobody there';
    const st = s.sessionUser ? `${s.sessionUser} in the window system, ${s.ws.desk.windows.length} windows` : s.mounted ? 'at its login' : 'mounting the server’s files';
    return `${st} · ${who}`;
  };
  return {
    frame(dt) {
      watchStep();
      input.frame();
      for (const v of Object.values(suns)) v.frame();
      // the cable
      const spans: [number, number][] = [];
      const seg = m.lab.segment;
      for (const b of seg.bursts) for (const s of seg.extent(b, sim.now)) spans.push([tapX(s[0]), tapX(s[1])]);
      coax.setLit(spans);
      // the server's disk
      const disk = m.lab.fs.unix.rootDisk;
      server.lamp.emissiveIntensity = disk.busy ? 1.8 : 0.1;
      if (clock.running) spin += dt * 2 * Math.PI * Math.min(66, 66 * clock.speed) * 0.02;
      server.platters.rotation.y = spin;
      server.arm.rotation.y = -0.15 - (disk.head / Math.max(1, disk.spec.cylinders)) * 0.55;
      // the people
      for (const who of ['you', 'friend'] as const) {
        const f = figs[who];
        const d = (Object.values(m.desks).find((x) => x.person?.who === who) ?? null) as (typeof m.desks)[DeskId] | null;
        const at = d ? d.id : 'gone';
        if (at !== figAt[who]) {
          figAt[who] = at;
          if (at === 'gone') {
            f.setSeated(false);
            f.do('walk');
            f.walkTo(1.6, 1.2, ms(4000));
          } else {
            const p = seat(at);
            f.setVisible(true);
            f.setSeated(false);
            f.do('walk');
            f.walkTo(p[0], p[2], ms(2500));
          }
        }
        if (d && !f.walking) {
          f.setSeated(true, 'chair');
          f.face(Math.PI * 0.8, ms(300));
          const doing = d.person!.op.doing;
          f.do(doing === 'typing' ? 'type' : doing === 'reading' ? 'read' : doing === 'pointing' ? 'look' : 'idle');
        }
        if (!d && !f.walking && figAt[who] === 'gone') f.setVisible(false);
      }
      // the HUD
      read.hands(`at ${m.active}${m.desks[m.active].sun.sessionUser ? '' : ' (its console)'}`);
      read.sun1(describe('sun1'));
      read.sun2(describe('sun2'));
      const s = m.stats();
      const lastRow = m.nfs[m.nfs.length - 1];
      read.nfs(`${s.nfsCalls} calls, ${s.nfsBytes.toLocaleString('en-US')} bytes${lastRow ? ` · last: ${lastRow.client} ${lastRow.call} ⇠ ${lastRow.reply} (${formatDuration(lastRow.took)})` : ''}`);
      const q = m.desks[m.active].sun.queue;
      const sh = q.showing();
      read.rop(sh ? `${sh.rec.label}: ${sh.rec.opWords}, ${sh.rec.dst.w} × ${sh.rec.dst.h}${sh.running ? ' (running)' : ''} · ${q.totals.rops} so far` : '—');
      auto.textContent = m.autoRunning ? 'Stop' : 'Send the message';
      for (const d of ['sun1', 'sun2'] as DeskId[]) handButtons[d].classList.toggle('primary', m.active === d);
    },
    dispose() {
      for (const off of offs) off();
      for (const v of Object.values(suns)) v.dispose();
    },
  };
}

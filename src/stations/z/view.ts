/**
 * Z's bench: the lab as a scale model, about 1:6, so the people figurines
 * stand at its scale. Built in real metres inside one group scaled down.
 *
 *   front         five desks, a VT100 on each (the terminal system's own 3D
 *                 terminal, I1), five people; yours on the left
 *   back left     the machine room behind glass: the VAX-11/780's cabinets,
 *                 the RP06 (the disk-drive part), the TU77 (the tape-drive
 *                 part), the modem (the modem part) on the telephone line
 *   back right    the band printer (the line-printer part), pat's Sun (I5's
 *                 Sun-3/50, drawn by systems/sun's own view: its screen
 *                 painted from its frame buffer, its keyboard, its optical
 *                 mouse on its pad), the window, the wall clock
 *   right         the coffee machine, and the door
 *
 * Inside: the VAX's cabinets open (its boards: integrated circuits, gates,
 * flip-flops, memory in bytes), and above them a board drawn from the
 * kernel: who is running and what, the load average through the day, and
 * the printer driver's count against what is really in its ring. The Sun
 * opens too: its board, and the rasterop it is doing outlined on its screen.
 *
 * Your keyboard types on your VT100; the HUD's button gives it to pat's Sun
 * (its windows take the keys under the pointer), and back. Pointing at the
 * Sun's screen slides its mouse on the pad.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { DiskFile, RP06_PACK, rp06Track } from '../../parts/disk-drive';
import { buildDiskFileView } from '../../parts/disk-drive/view';
import { bindComputerKeys, bindCtrlKeys, InputClock } from '../../parts/keyboard/view';
import { buildLinePrinterView } from '../../parts/line-printer/view';
import { mat } from '../../parts/materials';
import { Bell103 } from '../../parts/modem';
import { buildCouplerView, type CouplerView } from '../../parts/modem/view';
import type { PersonFigureExt } from '../../parts/people';
import { TapeDrive, TapeReel, TU77 } from '../../parts/tape-drive';
import { buildTapeDriveView } from '../../parts/tape-drive/view';
import { buildSunView, SUN_GLASS } from '../../systems/sun/view';
import { bindGlassKeys, buildGlassTerminalView, type GlassView } from '../../systems/terminal/glass/view';
import { bsdProcTable } from '../../systems/unix/bsd';
import { PEOPLE } from './lab';
import type { ZModel } from './model';
import { tagLab } from './parts';
import type { Place } from './people';
import { box, buildClock, buildCoffee, buildDesk, buildPartition, buildShell, buildVax, skyColor } from './room';

/** The room's scale. */
const S = 1 / 6;
/** Desks along the front, real metres. */
const DESK_X = [-3.4, -1.7, 0, 1.7, 3.4];
const DESK_Z = 1.3;
const SEAT_Z = DESK_Z + 0.72;
const SUN_AT = { x: 3.2, z: -1.7 };
/** The desks' tops, m. */
const DESK_TOP = 0.74;
/** Where the Sun's monitor stands on pat's desk, from the desk's middle (its keyboard and mouse in front: lab.ts SUN_MOUSE_AT). */
const SUN_ON_DESK: [number, number] = [-0.12, 0.035];
const PRINTER_AT = { x: 0.9, z: -2.65 };
const COFFEE_AT = { x: 4.05, z: 0.3 };
const VAX_AT = { x: -3.15, z: -2.85 };
const DOOR_AT = { x: 4.1, z: 3.1 };

export function buildLabView(ctx: ViewContext, model: ZModel): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const room = new THREE.Group();
  room.name = 'the lab';
  room.scale.setScalar(S);
  stage.root.add(room);
  const owned: { dispose(): void }[] = [];
  const W = (x: number, z: number): [number, number, number] => [x * S, 0, z * S];

  room.add(buildShell(), buildPartition());

  // ---- the window and the clock on the back wall ----------------------------------------------------------------------------
  const skyMat = new THREE.MeshStandardMaterial({ color: 0x9cc8e8, emissive: 0x9cc8e8, emissiveIntensity: 0.5, roughness: 0.6 });
  owned.push({ dispose: () => skyMat.dispose() });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), skyMat);
  win.position.set(3.0, 1.55, -3.49);
  room.add(win);
  room.add(box(2.3, 0.05, 0.08, 'z-steel', 3.0, 0.98, -3.48), box(2.3, 0.05, 0.08, 'z-steel', 3.0, 2.08, -3.48));
  const clock = buildClock();
  clock.object.position.set(1.0, 2.15, -3.47);
  room.add(clock.object);

  // ---- the five desks and their VT100s -------------------------------------------------------------------------------------
  const terminals: GlassView[] = [];
  model.terms.forEach((t, i) => {
    const desk = buildDesk();
    desk.position.set(DESK_X[i], 0, DESK_Z);
    room.add(desk);
    const yours = t.person.id === 'you';
    const v = buildGlassTerminalView({ stage, audio, sim }, t.term, { name: yours ? 'your terminal' : `${t.person.name}’s terminal`, interactive: yours, volume: yours ? 0.5 : 0.08, insideLabels: yours });
    v.object.position.set(DESK_X[i], 0.74, DESK_Z + 0.12);
    room.add(v.object);
    terminals.push(v);
    owned.push(v);
    const lab = stage.label(v.object, `${t.person.name} · ${t.tty().name}`, { offset: [0, 0.5, 0.1], className: 'small', inside: true });
    owned.push(lab);
  });
  // your keyboard: your VT100's keys, unless the HUD has given it to pat's Sun
  let hands: 'vt100' | 'sun' = 'vt100';
  const keys = bindGlassKeys(stage, sim, model.terminal('you')!.term, { enabled: () => hands === 'vt100' });
  owned.push(keys);

  // the terminals' serial lines, in a bundle along the floor to the VAX (start and stop bits, 9600 baud)
  const cablePts = [new THREE.Vector3(3.4, 0.02, DESK_Z - 0.2), new THREE.Vector3(-3.4, 0.02, DESK_Z - 0.2), new THREE.Vector3(-3.9, 0.02, 0.3), new THREE.Vector3(-3.9, 0.02, -2.4), new THREE.Vector3(-2.6, 0.02, -2.45)];
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 60, 0.025, 6, false), mat('z-cable'));
  cable.name = 'serial lines';
  room.add(cable);
  tagLab(stage, cable, 'start-stop', () => ({ lines: model.terms.map((t) => t.tty().name).join(', '), speed: '9600 baud: a start bit, 8 data bits, a stop bit, 1.04 ms a character', 'logged in': model.users().join(', ') || 'nobody' }));

  // ---- the VAX and its peripherals, behind the glass ------------------------------------------------------------------------
  const vax = buildVax();
  vax.object.position.set(VAX_AT.x, 0, VAX_AT.z);
  room.add(vax.object);
  tagLab(stage, vax.cpuBoards, 'integrated-circuit', () => ({ machine: 'VAX-11/780 (KA780)', 'running now': model.kernel.running ? `${model.kernel.running.pid} ${model.kernel.running.name}` : 'idle' }));
  for (const c of vax.cpuBoards.children.filter((o) => (o as THREE.Mesh).geometry instanceof THREE.BoxGeometry).slice(1, 4)) tagLab(stage, c, 'gate');
  tagLab(stage, vax.registers, 'flip-flop', () => ({ 'its registers': 'sixteen 32-bit general registers, the PSL, the processor priority (IPL)', 'priority now': model.driver.ipl }));
  tagLab(stage, vax.memory, 'byte', () => ({ memory: '4 Mbytes, every byte its own address', 'used by processes': `${Math.round(model.kernel.live.reduce((a, p) => a + p.bytes, 0) / 1024)} Kbytes` }));
  stage.label(vax.object, 'VAX-11/780 · 4.3BSD', { offset: [0, 1.75, 0.3], className: 'small' });

  // the RP06: the disk-drive part with DEC's pack, its arm following the kernel's transfers
  const rp06 = new DiskFile(sim, { name: 'RP06', spec: RP06_PACK });
  const diskView = buildDiskFileView(stage, rp06, { name: 'rp06', scale: 0.62 });
  diskView.object.position.set(-1.6, 0, -2.75);
  room.add(diskView.object);
  owned.push(diskView);
  let surface = 0;
  owned.push({
    dispose: model.unix.rootDisk.started.on((op) => {
      if (rp06.state !== 'idle') return;
      surface = (surface + 1) % (RP06_PACK.disks * 2 - 2);
      rp06.read(Math.min(RP06_PACK.disks - 1, Math.floor(surface / 2)) * 1000 + rp06Track(op.block) * 10 + (op.block % 5) + (surface % 2) * 5);
    }),
  });
  stage.label(diskView.object, 'RP06 disk pack', { offset: [0, 1.0, 0.3], className: 'small', inside: true });

  // the TU77: the tape-drive part, a dump tape on it
  const tu77 = new TapeDrive(sim, { name: 'TU77', spec: TU77, reel: TapeReel.of('dump, level 0, 14 Oct 1986', ['/usr: 4.3BSD dump, level 0', 'the project, the mail, the spool'], TU77) });
  const tapeView = buildTapeDriveView(stage, tu77, { name: 'tu77', scale: 1.0 });
  tapeView.object.position.set(-4.0, 0, -1.7);
  tapeView.object.rotation.y = Math.PI / 2;
  room.add(tapeView.object);
  owned.push(tapeView);
  stage.label(tapeView.object, 'TU77 tape', { offset: [0, 1.4, 0], className: 'small', inside: true });

  // the modem on its table by the VAX, on the telephone line; the calling unit dials with pulses
  const modemTable = box(0.6, 0.7, 0.45, 'z-desk', -0.6, 0, -1.55);
  room.add(modemTable);
  const acu = box(0.22, 0.12, 0.2, 'z-dec-white', -0.75, 0.7, -1.55);
  acu.name = 'calling unit';
  room.add(acu);
  tagLab(stage, acu, 'dial-pulses', () => ({ 'calling unit': 'a Bell 801: it dials the number in L.sys with pulses, ten a second', calling: model.uucp.current ? `hostvax, ${model.uucp.current.call.dialled.join('')}` : 'nobody' }));
  const idleModem = new Bell103(sim, 'originate', 'labvax’s modem');
  let modemView: CouplerView | null = null;
  let modemFor: Bell103 | null = null;
  const modemGroup = new THREE.Group();
  modemGroup.name = 'modem';
  modemGroup.position.set(-0.45, 0.7, -1.55);
  modemGroup.scale.setScalar(1.6);
  room.add(modemGroup);
  const showModem = (m: Bell103) => {
    if (modemFor === m) return;
    modemView?.dispose();
    modemGroup.clear();
    modemView = buildCouplerView(stage, m, { name: 'modem' });
    modemGroup.add(modemView.object);
    modemFor = m;
  };
  showModem(idleModem);
  owned.push({ dispose: () => modemView?.dispose() });
  stage.label(modemGroup, 'modem', { offset: [0, 0.12, 0], className: 'small' });

  // the Ethernet: the yellow cable along the back wall, from the VAX to the Sun
  const ether = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-2.4, 0.05, -3.35), new THREE.Vector3(1.8, 0.05, -3.35), new THREE.Vector3(3.2, 0.05, -2.3)]), 40, 0.03, 8, false), mat('z-ether'));
  ether.name = 'ethernet';
  room.add(ether);
  stage.label(ether, 'Ethernet: TCP/IP, SMTP', { offset: [0, 0.2, 0], className: 'small', inside: true });

  // ---- the band printer --------------------------------------------------------------------------------------------------------
  const lp = buildLinePrinterView(stage, model.printer, { scale: 0.62, name: 'line-printer', paperLines: 40 });
  lp.object.position.set(PRINTER_AT.x, 0, PRINTER_AT.z);
  room.add(lp.object);
  owned.push(lp);
  stage.label(lp.object, 'LP26 band printer', { offset: [0, 0.85, 0.3], className: 'small' });
  // the team's letter, once it has been printed: the message on paper
  const letterSheet = box(0.21, 0.004, 0.28, 'paper', PRINTER_AT.x + 0.55, 0.0, PRINTER_AT.z + 0.55);
  letterSheet.visible = false;
  letterSheet.name = 'the letter on paper';
  room.add(letterSheet);
  tagLab(stage, letterSheet, 'message', () => ({ printed: 'the team’s letter, from your mailbox, by lpr', lines: model.printer.lines.length }));

  // ---- pat's Sun: I5's Sun-3/50 as systems/sun draws it (the monitor on its base, the screen painted from the frame buffer's
  // bits, the Sun keyboard, the optical mouse on its pad), on pat's desk at the room's scale -------------------------------------
  const sunDesk = buildDesk(1.4, 0.8);
  sunDesk.position.set(SUN_AT.x, 0, SUN_AT.z);
  room.add(sunDesk);
  let toldSun = false;
  const sunView = buildSunView(stage, model.sun, {
    name: 'sun',
    at: SUN_ON_DESK,
    // a second screen in the room: repaint it a little less often than I5's own
    maxHz: 12,
    onUse: () => {
      if (hands === 'vt100' && !toldSun) {
        toldSun = true;
        hud.toast('Pointing at the Sun’s screen slides its mouse. To type on it, press “Type on pat’s Sun”.', 4200);
      }
    },
  });
  sunView.group.position.set(SUN_AT.x, DESK_TOP, SUN_AT.z);
  room.add(sunView.group);
  owned.push(sunView);
  stage.label(sunView.group.getObjectByName('sun-machine')!, 'pat’s Sun', { offset: [0, 0.62, 0], className: 'small' });

  // ---- the coffee -----------------------------------------------------------------------------------------------------------------
  const coffee = buildCoffee();
  coffee.object.position.set(COFFEE_AT.x, 0, COFFEE_AT.z);
  coffee.object.rotation.y = -Math.PI / 2;
  room.add(coffee.object);
  stage.label(coffee.object, 'coffee', { offset: [0, 1.3, 0], className: 'small' });

  // ---- Inside: the VAX at work, on a board above the machine room ----------------------------------------------------------------
  const board = stage.surface({ width: 3.6, height: 1.5, pxPerMetre: 420, emissive: true, name: 'the vax at work' });
  board.mesh.position.set(-2.4, 3.0, -2.6);
  room.add(board.mesh);
  board.mesh.visible = false;

  // ---- the people --------------------------------------------------------------------------------------------------------------------
  const spot = (id: string, place: Place): { x: number; z: number } => {
    const i = model.terms.findIndex((t) => t.person.id === id);
    if (place === 'desk') return id === 'pat' ? { x: SUN_AT.x, z: SUN_AT.z + 0.75 } : { x: DESK_X[i], z: SEAT_Z };
    if (place === 'coffee') return { x: COFFEE_AT.x - 0.6, z: COFFEE_AT.z + (i - 2) * 0.25 };
    if (place === 'printer') return { x: PRINTER_AT.x + 0.2 + i * 0.1, z: PRINTER_AT.z + 1.1 };
    if (place === 'door') return { x: DOOR_AT.x - 0.3, z: DOOR_AT.z - 0.3 };
    return { x: DOOR_AT.x + 1.0, z: DOOR_AT.z };
  };
  const figs = model.actors.map((a) => {
    const p = spot(a.id, 'away');
    const f = people.figure({ name: a.person.name, role: a.id === 'pat' ? 'clerk' : 'seated', color: a.person.color, position: W(p.x, p.z) }) as PersonFigureExt;
    f.setVisible(false);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.007, 0.018, 10), mat('paper'));
    const sheet = box(0.03, 0.002, 0.04, 'paper');
    cup.visible = false;
    sheet.visible = false;
    f.attach(cup, 'right-hand');
    f.attach(sheet, 'left-hand');
    return { a, f, cup, sheet, where: 'away' as Place, walking: false, doing: '', seated: false };
  });

  // ---- camera views ---------------------------------------------------------------------------------------------------------------
  const yourV = terminals[0].object;
  const yourScreen = yourV.localToWorld(terminals[0].spots.screen.clone());
  stage.addView('The lab', { position: [0.1, 1.15, 1.45], target: [0, 0.05, -0.12] });
  // through your own eyes: your figure steps out of the way while this view is on
  stage.addView('Your terminal', { position: [yourScreen.x, yourScreen.y + 0.006, yourScreen.z + 0.075], target: [yourScreen.x, yourScreen.y - 0.002, yourScreen.z] });
  stage.addView('The five terminals', { position: [0, 0.42, 0.95], target: [0, 0.1, 0.18] });
  stage.addView('The VAX', { position: [-0.32, 0.36, -0.05], target: [-0.5, 0.12, -0.47] });
  stage.addView('The printer', { position: [0.2, 0.2, -0.24], target: [0.15, 0.1, -0.44] });
  stage.addView('The modem', { position: [-0.02, 0.24, -0.05], target: [-0.08, 0.12, -0.26] });
  // the Sun: the whole machine with its keyboard and mouse; its screen; pat's mail tool, close (where pat's ~/.suntools puts it)
  room.updateMatrixWorld(true);
  const sunDot = (x: number, y: number) => {
    const c = sunView.screenCentre;
    return sunView.group.localToWorld(new THREE.Vector3(c.x - SUN_GLASS.w / 2 + x / 3200, c.y + SUN_GLASS.h / 2 - y / 3200, c.z));
  };
  // straight at the glass, the camera moved right a little so the screen stands clear of the HUD's panel (top right)
  const facing = (p: THREE.Vector3, dist: number) => {
    const dx = dist * 0.27;
    return { position: [p.x + dx, p.y + dist * 0.02, p.z + dist] as [number, number, number], target: [p.x + dx, p.y, p.z] as [number, number, number], minDistance: 0.02 };
  };
  // the whole Sun: from in front and a little above, between its screen and its keyboard (the same shift for the panel)
  const sunMid = sunDot(576, 900);
  stage.addView('The Sun', { position: [sunMid.x + 0.06, sunMid.y + 0.07, sunMid.z + 0.2], target: [sunMid.x + 0.03, sunMid.y - 0.005, sunMid.z + 0.02], minDistance: 0.03 });
  stage.addView('pat’s screen', facing(sunDot(576, 450), 0.085));
  stage.addView('pat’s mail tool, close', facing(sunDot(910, 320), 0.045));
  stage.addView('Inside: the VAX at work', { position: [-0.4, 0.5, 0.17], target: [-0.4, 0.5, -0.43] });
  stage.setView('The lab', false);
  const applyMode = (m: string) => {
    const inside = m === 'inside';
    board.mesh.visible = inside;
    for (const t of terminals) t.setInside(inside);
    lp.setInside(inside);
    diskView.setInside(inside);
    tapeView.setInside(inside);
    modemView?.setInside(inside);
    sunView.setInside(inside);
  };
  owned.push({ dispose: stage.onMode(applyMode) });

  // ---- HUD ---------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'The lab · VAX-11/780 · 4.3BSD', corner: 'tr' });
  const setTime = hud.readout(panel, 'Time', '');
  const setUsers = hud.readout(panel, 'Logged in', '');
  const setLoad = hud.readout(panel, 'Load average', '');
  const setCc = hud.readout(panel, 'Compiling', '');
  const setLp = hud.readout(panel, 'Printer', '');
  const setMail = hud.readout(panel, 'Mail', '');
  const setSun = hud.readout(panel, 'pat’s Sun', '');
  const setHands = hud.readout(panel, 'Your keyboard', 'types on your VT100 (tty00)');
  const row = document.createElement('div');
  row.className = 'hud-row';
  panel.append(row);
  hud.button(row, 'Everyone runs make', () => model.everyoneCompiles(), { title: 'Each of the five gets their file from SCCS and runs make, all at once' });
  hud.button(row, 'ann prints the project', () => model.printProject(), { title: 'lpr *.c: the band printer, through the lab’s new driver' });
  hud.button(row, 'Send the team’s letter', () => model.adapter.carry?.(), { title: 'You type Mail team hostvax!friend and the letter', primary: true });
  // your keyboard to pat's Sun and back: on the Sun the keys go to the window under its pointer (point at its screen to move it)
  const sunInput = new InputClock(sim);
  let sunKeysOff: (() => void) | null = null;
  const handsBtn = hud.button(row, 'Type on pat’s Sun', () => giveHands(hands === 'vt100' ? 'sun' : 'vt100'), { title: 'Your keyboard types on pat’s Sun (into the window under its pointer), or back on your VT100' });
  const giveHands = (to: 'vt100' | 'sun') => {
    hands = to;
    sunKeysOff?.();
    sunKeysOff = null;
    if (to === 'sun') {
      const sun = model.sun;
      const a = bindComputerKeys(stage, sun.kbd.keyboard, { at: (w) => sunInput.now(w) });
      const b = bindCtrlKeys(stage, (code) => sun.type(String.fromCharCode(code), { cps: 30 }));
      sunKeysOff = () => {
        a();
        b();
      };
    }
    setHands(to === 'sun' ? 'types on pat’s Sun (the window under its pointer)' : 'types on your VT100 (tty00)');
    handsBtn.textContent = to === 'sun' ? 'Type on your VT100' : 'Type on pat’s Sun';
  };
  owned.push({ dispose: () => sunKeysOff?.() });
  owned.push({ dispose: model.sun.kbd.keyboard.pressed.on(() => hands === 'sun' && audio.play('key-down', { volume: 0.12 })) });

  // ---- every frame ---------------------------------------------------------------------------------------------------------------------
  let boardAt = 0;
  const drawBoard = () => {
    const c = board.ctx;
    const w = board.canvas.width;
    const hgt = board.canvas.height;
    c.fillStyle = '#0d1117';
    c.fillRect(0, 0, w, hgt);
    c.fillStyle = '#d8e1ea';
    c.font = 'bold 40px monospace';
    c.fillText(`labvax  ${model.clock().label}   load ${model.load().map((v) => v.toFixed(2)).join(' ')}`, 24, 50);
    // processes by %CPU, as ps aux would sort them
    const rows = bsdProcTable(model.kernel)
      .filter((p) => !p.system && p.stat[0] !== 'Z' && (p.pcpu > 0.5 || p.stat[0] === 'R' || /cc|c0|c1|as|ld|make|lpd|uucico|sendmail/.test(p.args)))
      .sort((a, b) => b.pcpu - a.pcpu)
      .slice(0, 10);
    c.font = '32px monospace';
    rows.forEach((p, i) => {
      const y = 110 + i * 48;
      const who = PEOPLE.find((x) => x.uid === p.uid);
      c.fillStyle = who?.color ?? '#9aa3ad';
      c.fillRect(24, y - 28, Math.max(3, (p.pcpu / 100) * 200), 34);
      c.fillStyle = '#d8e1ea';
      c.fillText(`${(who?.name ?? String(p.uid)).padEnd(4)} ${p.pcpu.toFixed(0).padStart(3)}% ${p.args.replace(/\/tmp\/ctm\w+/g, '').slice(0, 22)}`, 236, y);
    });
    // the load through the day
    const gx = 860;
    const gy = 110;
    const gw = w - gx - 30;
    const gh = 330;
    c.strokeStyle = '#3a4350';
    c.strokeRect(gx, gy, gw, gh);
    c.fillStyle = '#9aa3ad';
    c.font = '28px monospace';
    c.fillText('load average, 9 am to 9 am', gx, gy - 14);
    const s = model.loadSamples;
    if (s.length) {
      const max = Math.max(2, ...s.map((x) => x.load[0]));
      c.strokeStyle = '#e8b04a';
      c.lineWidth = 3;
      c.beginPath();
      s.forEach((x, i) => {
        const px = gx + ((x.hour - 9) / 24) * gw;
        const py = gy + gh - (x.load[0] / max) * gh;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      });
      c.stroke();
      for (const hh of [12, 18, 24, 30]) {
        const px = gx + ((hh - 9) / 24) * gw;
        c.fillStyle = '#6b7684';
        c.fillText(hh % 24 === 0 ? 'midnight' : `${hh % 24}:00`, px - 30, gy + gh + 32);
      }
    }
    // the printer driver, and the mail
    const d = model.driver;
    c.font = '30px monospace';
    c.fillStyle = d.drift ? '#ff8f6b' : '#79d08a';
    c.fillText(`lp driver: lp_count ${d.count}, in the ring ${d.waiting}${d.drift ? ` (${d.drift > 0 ? '+' : ''}${d.drift} lost)` : ''}`, 24, hgt - 60);
    c.fillStyle = '#d8e1ea';
    c.fillText(`UUCP spool ${model.uucp.vax.spool.length} · calls ${model.uucp.calls.length} · on the Sun ${model.sunMail.length}`, 24, hgt - 20);
    board.update();
  };

  return {
    frame() {
      keys.frame();
      sunInput.frame();
      for (const t of terminals) t.update();
      lp.update();
      diskView.update();
      tapeView.update();
      sunView.frame();
      const call = model.uucp.current;
      showModem(call ? call.call.line.originate : idleModem);
      modemView?.update();
      // the clock, the window, the console lamp
      const c = model.clock();
      clock.hour.rotation.z = -((c.hour % 12) / 12) * Math.PI * 2;
      clock.minute.rotation.z = -((c.hour % 1) * Math.PI * 2);
      const sky = skyColor(c.hour);
      skyMat.color.copy(sky);
      skyMat.emissive.copy(sky);
      vax.run.emissive.setHex(model.kernel.running ? 0xffb347 : 0x000000);
      coffee.lamp.emissiveIntensity = c.night ? 0.3 : 1.2;
      letterSheet.visible = model.printer.lines.some((l) => /from the lab/.test(l.text));
      // the people
      for (const p of figs) {
        const a = p.a;
        const atSun = stage.currentView === 'The Sun' || stage.currentView.startsWith('pat’s');
        const visible = (a.where !== 'away' || a.walking) && !(a.id === 'you' && stage.currentView === 'Your terminal') && !(a.id === 'pat' && atSun);
        p.f.setVisible(visible);
        if (a.walking && !p.walking) {
          const to = spot(a.id, a.where);
          p.f.setSeated(false);
          p.seated = false;
          p.f.walkTo(to.x * S, to.z * S, Math.max(1, a.walkT1 - sim.now));
        }
        if (!a.walking && p.where !== a.where) {
          const to = spot(a.id, a.where);
          p.f.walkTo(to.x * S, to.z * S, 1);
        }
        p.walking = a.walking;
        p.where = a.where;
        if (!a.walking) {
          const atDesk = a.where === 'desk';
          if (atDesk !== p.seated) {
            p.f.setSeated(atDesk, 'chair');
            p.seated = atDesk;
          }
          const yaw = a.where === 'desk' ? Math.PI : a.where === 'coffee' ? Math.PI / 2 : a.where === 'printer' ? Math.PI : 0;
          p.f.face(yaw, 300_000);
          const doing = a.doing === 'typing' ? 'type' : a.doing === 'pen' ? 'write' : a.doing === 'reading' ? 'read' : a.doing === 'waiting' ? 'look' : a.doing === 'thinking' ? 'think' : 'idle';
          if (doing !== p.doing) {
            p.f.do(doing as 'type');
            p.doing = doing;
          }
        }
        p.cup.visible = a.holding === 'cup';
        p.sheet.visible = a.holding === 'paper';
      }
      // the HUD
      setTime(`${c.label}${c.night ? ' (night)' : ''}`);
      const users = model.users();
      setUsers(users.length ? users.join(', ') : 'nobody');
      setLoad(model.load().map((v) => v.toFixed(2)).join(', '));
      const running = model.compiles.filter((x) => x.t1 === null);
      setCc(running.length ? running.map((x) => `${x.who}: ${x.file.replace(/^-o \S+ /, '')}`).join(', ') : 'nothing');
      setLp(model.driver.open ? `printing (lp_count ${model.driver.count}, in the ring ${model.driver.waiting})` : 'idle');
      setMail(`UUCP spool ${model.uucp.vax.spool.length}${model.uucp.current ? ' · calling hostvax' : ''} · at hostvax ${model.friendMail.length} · on the Sun ${model.sunMail.length}`);
      const sun = model.sun;
      const mt = model.sunMailTool();
      setSun(sun.sessionUser ? `${sun.sessionUser} in the window system${mt ? ` · mail tool: ${mt.view.headers.length} letter${mt.view.headers.length === 1 ? '' : 's'}` : ''}` : sun.ws.active ? 'starting the windows' : 'at its login:');
      const now = performance.now();
      if (board.mesh.visible && now - boardAt > 250) {
        boardAt = now;
        drawBoard();
      }
    },
    dispose() {
      for (const o of owned) o.dispose();
      rp06.dispose?.();
      tu77.dispose?.();
      for (const p of figs) p.f.dispose();
    },
  };
}

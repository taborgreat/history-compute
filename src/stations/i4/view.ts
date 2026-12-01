/**
 * I4's bench: the Alto (v1) or the Star (v2) on the left, its keyboard and
 * mouse in front; beside it, screen memory as a bit grid, live; at the back
 * the Ethernet's coax with a tap for each machine; on the right the laser
 * printer (a quarter-size model) and the page it printed; your friend, who
 * fetches the page and reads it.
 *
 * Point at the screen and the machine's own mouse moves on the table under
 * your hand (its encoders count, the cursor follows); press and drag on a
 * window's title bar to move it. Type on your keyboard: its keys press the
 * machine's keys. Inside: the BITBLT running is outlined on the screen, and
 * the bit grid shows the band of scan lines it has copied.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration, ms } from '../../core/time';
import { paintBitmapReduced } from '../../parts/glyphs/view';
import { bindComputerKeys, buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import { buildMouseView } from '../../parts/mouse/view';
import type { PersonFigureExt } from '../../parts/people';
import { FRIEND_WALK, type I4Model } from './model';
import { ARROW } from './screen';
import { BITS_H, BITS_W, drawBits } from './view-bits';
import { buildAltoDisplay, buildCoax, buildPrinter, buildStarDisplay, lyingPage, standingCard } from './view-machines';
import './i4.css';

const ON: [number, number, number] = [0x16, 0x16, 0x15];
const OFF: [number, number, number] = [0xee, 0xec, 0xe3];

export function buildI4View(ctx: ViewContext, m: I4Model): StationView {
  const { stage, hud, people, audio, sim, clock } = ctx;
  const root = stage.root;
  const v2 = m.version === 'v2';
  const W = m.screen.memory.width;
  const H = m.screen.memory.height;
  const offs: (() => void)[] = [];

  // ---- the machine: display, keyboard, mouse ---------------------------------------------------------------------
  const disp = v2 ? buildStarDisplay(stage) : buildAltoDisplay(stage);
  const DX = v2 ? -0.3 : -0.32;
  disp.group.position.set(DX, 0, -0.2);
  root.add(disp.group);
  stage.tagPart(disp.group, v2 ? 'star' : 'alto', () => m.state(), {
    name: v2 ? 'Xerox Star (8010), 1981' : 'Xerox Alto, 1973',
    rule: v2
      ? 'A screen of 1024 × 808 dots, 72 to the inch, black on white: every dot a bit in about 100 KB of main memory, double-ported so showing it costs the processor almost nothing. A desktop of icons in one-inch squares; documents in windows that do not overlap; SELECT and ADJUST on the mouse, MOVE, COPY, PROP’S and the rest on the keyboard.'
      : 'A personal computer: a microcoded 16-bit processor (170 ns a microinstruction), 64K words of memory, a disk, the Ethernet, and a screen of 606 × 808 dots, every dot a bit in main memory: 30,704 words, about half of it. Everything on the screen is drawn there by BITBLT, which copies a rectangle of bits from anywhere to anywhere.',
  });
  stage.label(disp.group, v2 ? 'Xerox Star, 1981' : 'Xerox Alto, 1973', { offset: [0, v2 ? 0.5 : 0.53, 0] });

  const kb = buildKeyboardView(stage, m.keyboard, { name: 'keyboard' });
  kb.object.position.set(DX + (v2 ? 0.02 : 0), 0, 0.12);
  root.add(kb.object);
  const mv = buildMouseView(stage, m.mouse, { name: 'mouse' });
  root.add(mv.object);

  // ---- screen memory as a bit grid, beside it -------------------------------------------------------------------
  const card = standingCard(stage, 0.48, 0.4, BITS_W / 0.48, 'bit-grid');
  card.group.position.set(v2 ? 0.27 : 0.22, 0, -0.27);
  card.group.rotation.y = -0.22;
  root.add(card.group);
  stage.tagPart(card.group, 'screen-memory', () => {
    const r = m.screen.lastToScreen();
    return { words: m.screen.memory.words.length, 'BITBLTs so far': m.screen.totals.blts, 'last to the screen': r ? r.label : '—' };
  }, {
    name: 'Screen memory, as bits',
    rule: 'The screen is a bit map in main memory: one bit a dot, sixteen dots a word, the leftmost dot in the top bit, one scan line after another. The display shows whatever is there. BITBLT copies any rectangle of bits to any place, a scan line at a time, combining each with what is there (Replace, Paint, Invert, Erase): moving a window is one BITBLT of its rectangle of the screen.',
  });
  stage.label(card.group, 'Screen memory, live', { offset: [0, 0.46, 0] });

  // ---- the printer, the page, the Ether ------------------------------------------------------------------------------
  const PX = 0.88;
  const pr = buildPrinter(v2 ? 'printer' : 'ears', v2 ? { w: 0.1, h: 0.18, d: 0.15 } : { w: 0.11, h: 0.16, d: 0.15 });
  pr.group.position.set(PX, 0, -0.34);
  root.add(pr.group);
  stage.tagPart(pr.group, v2 ? 'print-server' : 'ears', () => ({ status: m.printing.status(), pages: m.printing.pages.length }), {
    name: v2 ? 'Print server and laser printer' : 'EARS, the laser printer',
    rule: v2
      ? 'The print server takes documents off the Ethernet, keeps the printer’s fonts, and lays each character’s picture on the page at the printer’s resolution; a laser writes the page onto a copier’s drum. (A quarter-size model.)'
      : 'Starkweather’s scanning laser on a Xerox copier: a spinning mirror sweeps the beam across the drum, 500 lines an inch, a page a second; Rider’s character generator, driven by EARS’s own Alto, turns each character into dots on the scan lines from the fonts’ pictures sent with the document. (A quarter-size model.)',
  });
  stage.label(pr.group, v2 ? 'Print server and laser printer (¼ scale)' : 'EARS: laser printer (¼ scale)', { offset: [0, 0.33, 0] });

  const page = lyingPage(stage);
  page.group.position.set(PX + 0.16, 0, 0.1);
  page.group.rotation.y = -0.12;
  root.add(page.group);
  page.group.visible = false;
  stage.tagPart(page.group, 'glyphs', () => {
    const p = m.printing.pages[m.printing.pages.length - 1];
    return p ? { page: p.number, 'dots an inch': p.dpi, dots: `${p.bitmap.width} × ${p.bitmap.height}`, letters: p.chars.length } : { page: 'none yet' };
  });

  const seg = m.printing.segment;
  const spec = m.printing.spec;
  const tapX = (metres: number) => DX + ((metres - spec.youAt) / (spec.printerAt - spec.youAt)) * (PX - 0.1 - DX);
  const coax = buildCoax({
    x0: tapX(0),
    x1: tapX(seg.lengthM),
    z: -0.62,
    taps: [
      { x: tapX(spec.youAt), to: new THREE.Vector3(DX, 0.06, -0.42) },
      { x: tapX(spec.printerAt), to: new THREE.Vector3(PX - 0.1, 0.06, -0.38) },
    ],
    material: v2 ? 'i4-coax-1980' : 'i4-coax-1973',
  });
  root.add(coax.group);
  stage.tagPart(coax.group, 'ethernet', () => ({ frames: seg.totals.frames, collisions: seg.totals.collisions }), {
    name: v2 ? 'Ethernet, 10 Mbit/s' : 'The Ether: the experimental Ethernet, 2.94 Mbit/s',
    rule: 'One coaxial cable shared by every machine (H3). A machine listens, sends its packet when the cable is quiet, and every machine hears it; the one it is addressed to keeps it. The letter goes as a file, a packet at a time; the printer answers each with an acknowledgment before the next is sent (EFTP).',
  });
  stage.label(coax.group, v2 ? 'Ethernet, 10 Mbit/s' : 'The Ether, 2.94 Mbit/s', { offset: [PX - 0.38, 0.03, -0.62] });

  // your friend, down the hall
  const home: [number, number, number] = [PX + 0.3, 0, 0.36];
  const friend = people.figure({ name: 'your friend', position: home }) as PersonFigureExt;
  friend.object.rotation.y = -Math.PI * 0.6;
  friend.do('idle');

  // ---- cameras ------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0.18, 0.82, 1.32], target: [0.28, 0.12, -0.12] });
  stage.addView(v2 ? 'The Star' : 'The Alto', v2 ? { position: [DX, 0.27, 0.36], target: [DX, 0.25, -0.16] } : { position: [DX, 0.28, 0.27], target: [DX, 0.272, -0.16] });
  // the top of the screen, near enough to read the letter
  stage.addView('The letter, close', v2 ? { position: [DX + 0.03, 0.3, 0.07], target: [DX + 0.03, 0.29, -0.16] } : { position: [DX - 0.02, 0.33, 0.05], target: [DX - 0.02, 0.33, -0.16] });
  stage.addView('Screen memory', { position: [card.group.position.x - 0.05, 0.26, 0.38], target: [card.group.position.x, 0.22, -0.26] });
  stage.addView('The printer', { position: [PX + 0.05, 0.55, 0.75], target: [PX, 0.08, -0.12] });
  stage.addView('The page', { position: [PX + 0.16, 0.32, 0.26], target: [PX + 0.16, 0, 0.09] });
  stage.setView('The bench', false);

  // ---- using it: the screen under your hand, your keyboard ------------------------------------------------------------
  const input = new InputClock(sim);
  offs.push(bindComputerKeys(stage, m.keyboard, { at: (w) => input.now(w) }));
  offs.push(m.keyboard.pressed.on(() => audio.play('key-down', { volume: 0.25 })));
  const glass = disp.glass;
  const toDots = (u: number, v: number) => ({ x: Math.round(u * W), y: Math.round((1 - v) * H) });
  let held = false;
  offs.push(
    stage.interact(disp.screen.mesh, {
      cursor: 'none',
      card: false,
      dragPlane: 'vertical',
      onMove: (e) => {
        if (!e.uv) return;
        const p = toDots(e.uv.x, e.uv.y);
        m.pointTo(p.x, p.y);
      },
      onDown: (e) => {
        if (e.uv) {
          const p = toDots(e.uv.x, e.uv.y);
          m.pointTo(p.x, p.y);
        }
        held = true;
        m.button(0, true);
      },
      onDrag: (e) => {
        if (!e.planePoint) return;
        const local = disp.screen.mesh.worldToLocal(e.planePoint.clone());
        const p = toDots(local.x / glass.w + 0.5, local.y / glass.h + 0.5);
        m.pointTo(p.x, p.y);
      },
      onUp: () => {
        if (held) m.button(0, false);
        held = false;
      },
    }),
  );

  // ---- the HUD -------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: v2 ? 'v2 · the Xerox Star, 1981' : 'v1 · the Xerox Alto, 1973', corner: 'tl' });
  const hint = document.createElement('div');
  hint.className = 'i4-hint';
  hint.textContent = v2
    ? 'Point at the screen: the Star’s mouse moves with you; press to SELECT. Click in the letter and type. Select an icon, press MOVE (left of the keyboard) and point where it goes. To print: MOVE the Letter icon onto the Printer.'
    : 'Point at the screen: the Alto’s mouse moves with you. Press and drag a window’s title bar to move it. Click in the letter and type; set the looks below; then Print the letter in the Hardcopy window.';
  panel.append(hint);
  const read: Record<string, (s: string) => void> = {};
  read.cursor = hud.readout(panel, 'Cursor', '—');
  if (v2) read.star = hud.readout(panel, 'Star', '—');
  read.blt = hud.readout(panel, 'BITBLT', '—');
  read.printer = hud.readout(panel, 'Printer', '—');
  read.friend = hud.readout(panel, 'Your friend', '—');
  const row = () => {
    const r = document.createElement('div');
    r.className = 'i4-row';
    panel.append(r);
    return r;
  };
  const r1 = row();
  const auto = hud.button(r1, 'Type the message', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { primary: true, title: 'An auto-operator types the rest of your message on the keyboard, then prints the letter' });
  if (!v2) {
    hud.button(r1, 'Watch a window move', () => {
      clock.setSpeed(0.05);
      clock.setRunning(true);
      const hc = m.desk.windows.find((w) => w.id === 'hardcopy')!;
      const to = hc.rect.y > 300 ? { x: 160, y: 150 } : { x: 300, y: 446 };
      m.dragWindow('hardcopy', to.x, to.y, ms(500));
    }, { title: 'Slows the clock to 1/20 and drags the Hardcopy window: watch the bit grid (try the Inside lens)' });
    const r2 = row();
    const looks = (label: string, patch: Parameters<I4Model['looks']>[0], title: string) => hud.button(r2, label, () => m.looks(patch), { title });
    looks('24 pt', { size: 24 }, 'The paragraph with the caret in 24-point type');
    looks('12 pt', { size: 12 }, 'The paragraph with the caret in 12-point type');
    looks('Centred', { align: 'centre' }, 'Centre the paragraph with the caret');
    looks('Left', { align: 'left' }, 'Set the paragraph with the caret from the left');
    looks('Underline', { underline: true }, 'Underline the paragraph with the caret');
    looks('No underline', { underline: false }, 'Take the underline off');
  } else {
    hud.button(r1, 'Print: MOVE onto Printer', () => m.moveIcon('letter', { icon: 'printer' }), { title: 'Select the Letter icon, press MOVE, point at the Printer icon' });
    const r2 = row();
    for (const [id, label] of [
      ['move', 'MOVE'],
      ['copy', 'COPY'],
      ['center', 'CENTER'],
      ['larger-smaller', 'LARGER/SMALLER'],
      ['underline', 'UNDERLINE'],
    ] as const)
      hud.button(r2, label, () => m.keyboard.tap(id, ms(70), 'hand'), { title: `Press the Star’s ${label} key` });
  }

  // ---- drawing the screen ------------------------------------------------------------------------------------------------
  const sctx = disp.screen.ctx;
  const img = sctx.createImageData(W, H);
  const arrow = ARROW;
  const paintScreen = (inside: boolean) => {
    const b = m.screen.memory;
    const d = img.data;
    let i = 0;
    for (let y = 0; y < H; y++) {
      const rowStart = y * b.rowWords;
      for (let x = 0; x < W; x++) {
        const c = (b.words[rowStart + (x >> 4)] >> (15 - (x & 15))) & 1 ? ON : OFF;
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = 255;
        i += 4;
      }
    }
    // the cursor, ORed over the picture where the display fetched it this field
    const { x: cx, y: cy } = m.screen.cursor;
    for (let j = 0; j < 16; j++)
      for (let k = 0; k < 16; k++) {
        if (arrow[j][k] !== '#') continue;
        const x = cx + k;
        const y = cy + j;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const p = (y * W + x) * 4;
        d[p] = ON[0];
        d[p + 1] = ON[1];
        d[p + 2] = ON[2];
      }
    sctx.putImageData(img, 0, 0);
    if (inside) {
      // the BITBLT running (or the last to the screen): source dashed amber, destination green, the copied band
      const shown = m.screen.showing();
      const run = shown?.running ? m.screen.running : null;
      const r = shown?.rec ?? null;
      if (r) {
        if (r.src && r.from === 'screen') {
          sctx.setLineDash([6, 4]);
          sctx.strokeStyle = '#ff9f1c';
          sctx.lineWidth = 2;
          sctx.strokeRect(r.src.x + 0.5, r.src.y + 0.5, r.src.w - 1, r.src.h - 1);
          sctx.setLineDash([]);
        }
        const band = run ? run.blt.doneRows() : null;
        if (band) {
          sctx.fillStyle = 'rgba(60,200,90,0.28)';
          sctx.fillRect(r.dst.x, band.from, r.dst.w, band.to - band.from);
        }
        sctx.strokeStyle = '#2fbf4f';
        sctx.lineWidth = 2;
        sctx.strokeRect(r.dst.x + 0.5, r.dst.y + 0.5, r.dst.w - 1, r.dst.h - 1);
      }
    }
    disp.screen.update();
  };

  // ---- every frame ----------------------------------------------------------------------------------------------------
  let lastKey = '';
  let lastBitsKey = '';
  let pagesSeen = 0;
  let friendState = m.friend.state;
  let mirrorAngle = 0;
  const pageAt = new THREE.Vector3();
  return {
    frame(dt) {
      input.frame();
      kb.update();
      mv.update();
      const inside = stage.mode === 'inside';
      const prog = m.screen.progress();
      const key = `${m.screen.version}|${m.screen.cursor.x},${m.screen.cursor.y}|${inside}|${inside ? (prog ?? -1).toFixed(3) : ''}`;
      if (key !== lastKey) {
        lastKey = key;
        paintScreen(inside);
      }
      const bitsKey = `${m.screen.version}|${m.screen.showing()?.rec.n ?? 0}|${(prog ?? -1).toFixed(2)}|${inside}|${m.screen.running ? '' : `${m.screen.cursor.x},${m.screen.cursor.y}`}`;
      if (bitsKey !== lastBitsKey) {
        lastBitsKey = bitsKey;
        drawBits(card.surface.ctx, m, { inside });
        card.surface.update();
      }
      // signals on the cable now
      const spans: [number, number][] = [];
      for (const b of seg.bursts) for (const s of seg.extent(b, sim.now)) spans.push([tapX(s[0]), tapX(s[1])]);
      coax.setLit(spans);
      // the printer works
      const printing = m.printing.status().includes('printing');
      pr.lamp.emissiveIntensity = printing ? 1.8 : 0.1;
      if (printing && clock.running) mirrorAngle += dt * 20 * Math.min(1, clock.speed * 50);
      pr.mirror.rotation.y = mirrorAngle;
      // a new page
      if (m.printing.pages.length !== pagesSeen) {
        pagesSeen = m.printing.pages.length;
        const p = m.printing.pages[pagesSeen - 1];
        if (p) {
          paintBitmapReduced(page.surface.ctx, p.bitmap, p.bitmap.width / page.surface.canvas.width);
          page.surface.update();
          page.group.visible = true;
          audio.play('thunk', { volume: 0.35 });
        }
      }
      // your friend
      if (m.friend.state !== friendState) {
        friendState = m.friend.state;
        page.group.getWorldPosition(pageAt);
        if (friendState === 'walking') {
          friend.do('walk');
          friend.walkTo(pageAt.x + 0.17, pageAt.z + 0.05, FRIEND_WALK);
        } else if (friendState === 'reading') {
          friend.face(-Math.PI / 2, ms(400));
          friend.do('read');
        } else if (friendState === 'read') friend.do('idle');
      }
      // the HUD
      read.cursor(`${m.io.cursorX}, ${m.io.cursorY}${m.dragging ? ` · moving the ${m.dragging.title} window` : ''}`);
      const r = m.screen.showing()?.rec ?? null;
      read.blt(r ? `${r.label}: ${r.dst.w} × ${r.dst.h}, ${r.wordsPerLine * r.lines} words, ${formatDuration(r.dur)}${m.screen.running ? ' (running)' : ''} · ${m.screen.totals.blts} so far` : '—');
      const job = m.printing.jobs[m.printing.jobs.length - 1];
      read.printer(`${m.printing.status()}${job ? ` · file ${job.bytes.toLocaleString('en-US')} bytes, ${job.acked}/${job.packets} packets` : ''}`);
      if (v2 && read.star) read.star(m.star?.note || (m.star?.selected ? `${m.star.selected.name} selected` : 'nothing selected'));
      read.friend(m.friend.state === 'waiting' ? 'at their desk' : m.friend.state === 'walking' ? 'walking to the printer' : m.friend.state === 'reading' ? 'reading your letter' : 'has read it');
      auto.textContent = m.autoRunning ? 'Stop' : 'Type the message';
    },
    dispose() {
      for (const off of offs) off();
      kb.dispose();
      mv.dispose();
    },
  };
}

export { BITS_H };

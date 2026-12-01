/**
 * I6's bench: on the left a terminal of the VT100's kind with its keyboard
 * and, beside it, its character ROM opened up as a grid; in the middle the
 * Macintosh; on the right the LaserWriter and the last page it printed; in
 * front, one letter magnified at each stage. The version picks which machine
 * draws the message; the others stand by, dark. Inside: the beam reading a
 * ROM row (v1), BitBLT copying a letter (v2), an outline being filled dot by
 * dot (v3), and the machines' cases see-through.
 */
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { benchBitmapFamily, chooseBitmapFont } from '../../parts/glyphs/bitmapfont';
import { BENCH_ROM, romAddress, romByte, romCodeFor, romRowForScan } from '../../parts/glyphs/rom';
import { paintBitmap, paintBitmapReduced, paintDotGrid } from '../../parts/glyphs/view';
import { bindComputerKeys, buildKeyboardView, InputClock } from '../../parts/keyboard/view';
import type { PersonFigureExt } from '../../parts/people';
import { beamAt, MAC, MENU_SIZES, SCAN_TIME, VT } from './common';
import type { FontsModel } from './model';
import { buildLaserWriter, buildMacintosh, buildRomChip, buildTerminal, lyingPage, standingCard } from './view-machines';
import { drawLoupe, LOUPE_H, LOUPE_W, type LoupeState } from './view-loupe';

export function buildFontsView(ctx: ViewContext, m: FontsModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const root = stage.root;
  const v = m.version;
  const offs: (() => void)[] = [];
  let dirty = true;
  offs.push(m.changed.on(() => (dirty = true)));

  // ---- the machines ---------------------------------------------------------------------------------------
  const term = buildTerminal(stage);
  term.group.position.set(-0.84, 0, -0.34);
  root.add(term.group);
  stage.tagPart(term.group, 'video-terminal', () => m.state(), {
    name: 'Video terminal (the VT100’s kind)',
    rule: 'Screen memory holds character codes, 24 rows of 80. Sixty times a second the beam paints the screen, ten scans to a text row; on each scan the character ROM gives each code’s eight dots for that scan, and they are shifted out as the beam crosses the character’s cell. A character stored now appears the next time the beam paints its row.',
  });
  stage.label(term.group, 'Terminal (the VT100’s kind), 1978', { offset: [0, 0.42, 0] });

  const chip = buildRomChip();
  chip.position.set(-0.45, 0, -0.04);
  root.add(chip);
  stage.tagPart(chip, 'glyphs', () => romState());
  const romCard = standingCard(stage, 0.21, 0.155, 3500, 'rom-card', 0.22);
  romCard.group.position.set(-0.45, 0, -0.15);
  romCard.group.rotation.y = -0.25;
  root.add(romCard.group);
  stage.tagPart(romCard.group, 'glyphs', () => romState());

  const kbView = m.keyboard ? buildKeyboardView(stage, m.keyboard, { name: 'keyboard' }) : null;
  if (kbView) {
    kbView.object.position.set(-0.84, 0, 0.06);
    root.add(kbView.object);
  }

  const mac = buildMacintosh(stage);
  mac.group.position.set(0, 0, -0.3);
  root.add(mac.group);
  stage.tagPart(mac.group, 'macintosh', () => m.state(), {
    name: 'Macintosh and QuickDraw',
    rule: 'Every dot of the 512 × 342 screen is a bit in memory (21,888 bytes). To draw a letter QuickDraw finds the font’s picture for that size and copies it into screen memory with BitBLT, ORed in, then moves the pen on by the letter’s width. With no pictures for a size, the Font Manager picks other pictures and QuickDraw stretches them: each dot becomes a block.',
  });
  stage.label(mac.group, 'Macintosh, 1984', { offset: [0, 0.4, 0] });

  const lw = buildLaserWriter();
  lw.group.position.set(0.84, 0, -0.32);
  root.add(lw.group);
  stage.tagPart(lw.group, 'laserwriter', () => m.state(), {
    name: 'LaserWriter and PostScript',
    rule: 'A computer of its own (a Motorola 68000 with 1.5 MB of memory). It runs the PostScript program the Mac sends: numbers and names on an operand stack, operators that build paths and fill them. Each letter is an outline of curves, scaled to the size asked and filled at 300 dots an inch wherever a dot’s centre falls inside; a letter filled once is kept in the font cache and copied after. showpage prints the page.',
  });
  stage.label(lw.group, 'LaserWriter, 1985', { offset: [0, 0.36, 0] });

  const page = lyingPage(stage);
  page.group.position.set(0.86, 0, 0.17);
  page.group.rotation.y = -0.08;
  root.add(page.group);
  stage.tagPart(page.group, 'glyphs', () => pageState());
  page.group.visible = false;

  const loupe = standingCard(stage, 0.66, 0.24, LOUPE_W / 0.66, 'loupe', 0.28);
  loupe.group.position.set(0, 0, 0.36);
  root.add(loupe.group);
  stage.tagPart(loupe.group, 'glyphs', () => ({ letter: letter(), version: v }));

  // your friend, who reads it
  const friend = people.figure({ name: 'your friend', position: v === 'v3' ? [1.2, 0, -0.14] : v === 'v2' ? [0.4, 0, -0.2] : [-1.2, 0, -0.12] }) as PersonFigureExt;
  friend.object.rotation.y = v === 'v3' ? -Math.PI * 0.55 : v === 'v2' ? -Math.PI * 0.75 : Math.PI * 0.85;
  friend.do('read');

  // ---- cameras ----------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [-0.22, 1.02, 1.72], target: [-0.22, 0.14, -0.06] });
  stage.addView('The terminal', { position: [-0.84, 0.23, 0.2], target: [-0.84, 0.21, -0.18] });
  stage.addView('The character ROM', { position: [-0.4, 0.22, 0.22], target: [-0.45, 0.08, -0.12] });
  stage.addView('The Macintosh', { position: [0, 0.24, 0.1], target: [0, 0.226, -0.16] });
  stage.addView('The LaserWriter', { position: [0.84, 0.62, 0.78], target: [0.84, 0.12, -0.08] });
  stage.addView('The page', { position: [0.86, 0.3, 0.27], target: [0.86, 0.0, 0.07] });
  stage.addView('One letter', { position: [-0.1, 0.25, 0.74], target: [-0.1, 0.15, 0.36] });
  stage.setView('The bench', false);

  // ---- HUD ------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: v === 'v1' ? 'v1 · the character ROM' : v === 'v2' ? 'v2 · bitmap fonts' : 'v3 · outlines and PostScript', corner: 'tl' });
  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11.5px;line-height:1.35;color:var(--panel-dim);margin:2px 0 8px;max-width:320px;white-space:normal;';
  panel.append(hint);
  const readouts: Record<string, (s: string) => void> = {};
  const row = () => {
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin:4px 0;';
    panel.append(r);
    return r;
  };
  let mainBtn: HTMLButtonElement | null = null;
  if (v === 'v1') {
    hint.textContent = 'The host sends your message at 9600 baud; the terminal keeps the codes and the beam paints them from the ROM. Type on your keyboard: the host echoes it. Inside: slow time right down to watch the beam.';
    readouts.beam = hud.readout(panel, 'Beam', '—');
    readouts.last = hud.readout(panel, 'Last letter', '—');
    const r1 = row();
    mainBtn = hud.button(r1, 'Send the message', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { primary: true });
    const r2 = row();
    hud.button(r2, 'Again, double width', () => m.showAtSize('double-width'), { title: 'The host sends ESC # 6, then the message: each dot shown twice across' });
    hud.button(r2, 'Again, double height', () => m.showAtSize('double-height'), { title: 'ESC # 3 and ESC # 4: the top half of each letter on one line, the bottom half on the next' });
    const stretchBtn = hud.button(r2, 'Dot stretching: on', () => {
      m.term!.stretch = !m.term!.stretch;
      stretchBtn.textContent = `Dot stretching: ${m.term!.stretch ? 'on' : 'off'}`;
      dirty = true;
    }, { title: 'The VT100 stretched every dot by one dot time; off shows the ROM’s own dots' });
  } else {
    hint.textContent =
      v === 'v2'
        ? 'Pick a size from the Size menu (on the screen, or below) and set your message. The font has pictures for 12 and 24 point (outlined in the menu); any other size is stretched.'
        : 'Pick a size and set your message: the screen fills the outlines at 72 dots an inch. Print sends the document to the LaserWriter as a PostScript program (see the Code lens).';
    readouts.size = hud.readout(panel, 'Size', '—');
    readouts.last = hud.readout(panel, 'Last letter', '—');
    if (v === 'v3') readouts.printer = hud.readout(panel, 'Printer', '—');
    const sizes = row();
    const fam = benchBitmapFamily();
    for (const s of MENU_SIZES) {
      const b = hud.button(sizes, fam.sizes.has(s) && v === 'v2' ? `${s}●` : String(s), () => {
        m.mac!.setSize(s);
        dirty = true;
      }, { title: v === 'v2' ? (fam.sizes.has(s) ? `${s} point: the font has pictures for this size` : `${s} point: no pictures; QuickDraw stretches others`) : `${s} point` });
      b.style.minWidth = '34px';
    }
    const r2 = row();
    hud.button(r2, 'Set the message', () => m.setMessage(), { primary: v === 'v2' });
    if (v === 'v3') hud.button(r2, 'Print', () => m.print(), { primary: true, title: 'The LaserWriter driver writes the document as PostScript and sends it over AppleTalk' });
    mainBtn = hud.button(r2, 'Carry the message', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { title: 'Let the machine carry the rest of the shared message' });
  }

  // ---- the keyboard (v1) and the Mac's screen (v2, v3) --------------------------------------------------------
  const input = new InputClock(sim);
  if (m.keyboard) {
    bindComputerKeys(stage, m.keyboard, { at: (w) => input.now(w) });
    offs.push(m.keyboard.pressed.on(() => audio.play('key-down', { volume: 0.35 })));
  }
  if (m.mac) {
    stage.interact(mac.screen.mesh, {
      cursor: 'pointer',
      onClick: (e) => {
        if (!e.uv) return;
        const p = mac.screen.toPixels(e.uv);
        m.mac!.click(Math.floor(p.x / 2), Math.floor(p.y / 2));
        dirty = true;
      },
    });
  }

  // ---- drawing ----------------------------------------------------------------------------------------------
  const termBase = document.createElement('canvas');
  termBase.width = term.screen.canvas.width;
  termBase.height = term.screen.canvas.height;
  const scanPx = termBase.height / VT.visibleScans;

  const drawTerminalBase = () => {
    const c = termBase.getContext('2d')!;
    c.fillStyle = '#0a0c0b';
    c.fillRect(0, 0, termBase.width, termBase.height);
    if (!m.term) {
      c.fillStyle = 'rgba(200,220,205,0.25)';
      c.font = '28px ui-monospace, monospace';
      c.fillText('(v1)', 20, 50);
      return;
    }
    const r = m.term.raster();
    const dx = termBase.width / VT.visibleDots;
    c.fillStyle = '#e6f1e8';
    for (let s = 0; s < r.height; s++) {
      let x = 0;
      while (x < r.width) {
        if (!r.get(x, s)) {
          x++;
          continue;
        }
        const x0 = x;
        while (x < r.width && r.get(x, s)) x++;
        c.fillRect(x0 * dx, s * scanPx, (x - x0) * dx, scanPx * 0.62);
      }
    }
    // the cursor: an underline at its cell
    const t = m.term;
    c.fillStyle = 'rgba(230,241,232,0.8)';
    const cw = t.rows[t.cursorRow].size === 'normal' ? VT.cellDots : VT.cellDots * 2;
    c.fillRect(t.cursorCol * cw * dx, (t.cursorRow * VT.scansPerRow + 9) * scanPx, cw * dx, scanPx * 0.6);
  };

  const drawTerminal = (inside: boolean) => {
    const c = term.screen.ctx;
    c.drawImage(termBase, 0, 0);
    if (inside && m.term) {
      const b = beamAt(sim.now);
      const dx = termBase.width / VT.visibleDots;
      if (b.scan < VT.visibleScans) {
        // the scan being painted, and the spot
        c.fillStyle = 'rgba(126,224,129,0.18)';
        c.fillRect(0, b.scan * scanPx, Math.min(b.dot, VT.visibleDots) * dx, scanPx * 0.62);
        if (b.visible) {
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.arc(b.dot * dx, b.scan * scanPx + scanPx * 0.3, 5, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
    term.screen.update();
  };

  const drawMac = () => {
    const c = mac.screen.ctx;
    if (!m.mac) {
      c.fillStyle = '#0d0d0c';
      c.fillRect(0, 0, mac.screen.canvas.width, mac.screen.canvas.height);
    } else paintBitmap(c, m.mac.screen, { scale: mac.screen.canvas.width / MAC.width, on: '#141414', off: '#f2f1ea' });
    mac.screen.update();
  };

  let pagesSeen = -1;
  const drawPage = () => {
    const p = m.printer?.lastPage;
    page.group.visible = !!p;
    if (!p) return;
    paintBitmapReduced(page.surface.ctx, p.page, p.page.width / page.surface.canvas.width);
    page.surface.update();
  };

  // the letter shown magnified: the one the machine drew last (v1 Inside: the one under the beam)
  // follow the beam only when time runs slowly enough to see it (less than a text row a frame)
  let simPerFrame = Infinity;
  let lastSim = sim.now;
  const following = () => stage.mode === 'inside' && simPerFrame < SCAN_TIME * VT.scansPerRow;
  /** The character the beam is painting now, and the ROM row it reads for it (when following the beam). */
  const underBeam = (): { ch: string; romRow: number } | null => {
    if (!m.term || !following()) return null;
    const b = beamAt(sim.now);
    if (b.scan >= VT.visibleScans) return null;
    const row = m.term.rows[Math.floor(b.scan / VT.scansPerRow)];
    if (!row) return null;
    const cell = row.size === 'normal' ? VT.cellDots : VT.cellDots * 2;
    const code = row.codes[Math.floor(Math.min(b.dot, VT.visibleDots - 1) / cell)];
    if (code === undefined || code <= 0x20) return null;
    return { ch: String.fromCharCode(code), romRow: romRowForScan(b.scan % VT.scansPerRow, row.size) };
  };
  const letter = (): string => {
    if (m.term) {
      const ub = underBeam();
      if (ub) return ub.ch;
      const last = [...m.term.painted].reverse().find((p) => /[A-Za-z0-9]/.test(p.ch)) ?? [...m.term.painted].reverse().find((p) => p.ch.trim());
      if (last) return last.ch;
    }
    if (m.printer?.lastFill) return m.printer.lastFill.char;
    const md = m.mac ? [...m.mac.draws].reverse().find((d) => /[A-Za-z0-9]/.test(d.ch)) : undefined;
    if (md) return md.ch;
    return Array.from(m.messageText()).find((c) => c.trim()) ?? 'A';
  };

  const romRow = (): number | null => underBeam()?.romRow ?? null;

  const romState = () => {
    const ch = letter();
    const code = romCodeFor(ch) ?? 0x3f;
    return { 'character': ch, 'code': `0x${code.toString(16).toUpperCase()}`, 'ROM': '2,048 bytes: 128 codes × 16 locations × 8 dots (10 used)', 'its rows': `0x${romAddress(code, 0).toString(16).toUpperCase()}–0x${romAddress(code, 9).toString(16).toUpperCase()}` };
  };
  const pageState = () => {
    const p = m.printer?.lastPage;
    return p ? { page: p.number, letters: p.glyphs.length, 'dots': '2,550 × 3,300 at 300 per inch', 'sizes': [...new Set(p.glyphs.map((g) => g.size))].join(', ') + ' pt' } : { page: 'none yet' };
  };

  const drawRomCard = (ch: string, row: number | null) => {
    const c = romCard.surface.ctx;
    const W = romCard.surface.canvas.width;
    const H = romCard.surface.canvas.height;
    c.fillStyle = '#1f3a2a';
    c.fillRect(0, 0, W, H);
    c.globalAlpha = v === 'v1' ? 1 : 0.55;
    const code = romCodeFor(ch) ?? 0x3f;
    c.fillStyle = '#e8f0e4';
    c.font = '600 30px system-ui, sans-serif';
    c.fillText('Character ROM · 2 KB', 24, 44);
    c.font = '22px ui-monospace, monospace';
    c.fillStyle = '#b9cdb8';
    c.fillText(`“${ch}” = 0x${code.toString(16).toUpperCase()} · address = code × 16 + scan`, 24, 80);
    const cell = 36;
    const gx = 40;
    const gy = 108;
    paintDotGrid(c, 8, 10, (col, r) => (romByte(BENCH_ROM, code, r) >> (7 - col)) & 1, { x: gx, y: gy, cell, round: true, on: '#ffd27a', off: 'rgba(255,255,255,0.08)', highlightRow: row, band: 'rgba(126,224,129,0.35)' });
    c.font = '21px ui-monospace, monospace';
    for (let r = 0; r < 10; r++) {
      c.fillStyle = row === r ? '#ffffff' : '#9fb59e';
      c.fillText(`0x${romAddress(code, r).toString(16).toUpperCase().padStart(3, '0')}  ${romByte(BENCH_ROM, code, r).toString(2).padStart(8, '0')}`, gx + 8 * cell + 26, gy + r * cell + 25);
    }
    c.globalAlpha = 1;
    romCard.surface.update();
  };

  const drawLoupeNow = (st: LoupeState) => {
    drawLoupe(loupe.surface.ctx, st);
    loupe.surface.update();
  };

  // ---- every frame -------------------------------------------------------------------------------------------
  let lastLoupeKey = '';
  let lastRomKey = '';
  let lastLampOn = false;
  return {
    frame() {
      input.frame();
      simPerFrame = sim.now - lastSim;
      lastSim = sim.now;
      kbView?.update();
      const inside = stage.mode === 'inside';
      if (dirty) {
        drawTerminalBase();
        drawMac();
        dirty = false;
        drawTerminal(inside);
      } else if (inside && m.term) drawTerminal(true);
      // the page, when a new one comes out
      const pages = m.printer?.pages.length ?? 0;
      if (pages !== pagesSeen) {
        if (pages > pagesSeen && pagesSeen >= 0) audio.play('thunk', { volume: 0.4 });
        pagesSeen = pages;
        drawPage();
      }
      // the magnified letter and the ROM card
      const ch = letter();
      const row = romRow();
      const blit = (() => {
        const d = m.mac?.last;
        if (!inside || !d || d.mode !== 'bitmap') return null;
        const p = (sim.now - d.t) / Math.max(1, d.dur);
        return p >= 0 && p < 1 ? { progress: p, size: d.size } : null;
      })();
      const fill = (() => {
        const f = m.printer?.lastFill;
        if (!inside || !f) return null;
        const p = (sim.now - f.t0) / Math.max(1, f.t1 - f.t0);
        return p >= 0 && p < 1 ? p : null;
      })();
      const key = `${ch}|${row}|${inside}|${blit ? Math.floor(blit.progress * 30) : '-'}|${fill === null ? '-' : Math.floor(fill * 60)}|${m.term?.stretch}`;
      if (key !== lastLoupeKey) {
        lastLoupeKey = key;
        drawLoupeNow({ ch, version: v, inside, romRow: row, stretch: m.term?.stretch ?? true, blit, fill });
      }
      const rk = `${ch}|${row}`;
      if (rk !== lastRomKey) {
        lastRomKey = rk;
        drawRomCard(ch, row);
      }
      // the LaserWriter's light: steady while it works
      const busy = !!m.printer?.busy;
      if (busy !== lastLampOn) {
        lastLampOn = busy;
        lw.lamp.emissiveIntensity = busy ? 1.6 : 0.1;
      }
      // HUD
      if (v === 'v1' && m.term) {
        const b = beamAt(sim.now);
        readouts.beam(b.scan < VT.visibleScans ? `scan ${b.scan} of 240 · dot ${Math.min(b.dot, 799)} (text row ${Math.floor(b.scan / 10) + 1}, its scan ${b.scan % 10})` : `returning to the top (scan ${b.scan})`);
        const p = m.term.painted[m.term.painted.length - 1];
        readouts.last(p ? `“${p.ch}” 0x${p.code.toString(16).toUpperCase()} → ROM 0x${romAddress(p.code, 0).toString(16).toUpperCase()}…, painted ${formatDuration(p.paintedAt - p.storedAt)} after it was stored` : '—');
      } else if (m.mac) {
        const c = chooseBitmapFont(m.mac.family, m.mac.size);
        readouts.size(m.mac.outlines ? `${m.mac.size} pt: outlines, filled at this size` : c.scale === 1 ? `${m.mac.size} pt: its own pictures` : `${m.mac.size} pt: the ${c.font.size}-pt pictures ×${+c.scale.toFixed(2)}`);
        const d = m.mac.last;
        readouts.last(d ? (d.mode === 'bitmap' ? `“${d.ch}”: BitBLT ${d.dst.w}×${d.dst.h} from the strike at x ${d.src?.x}${d.scale !== 1 ? `, stretched ×${+d.scale.toFixed(2)}` : ''}` : `“${d.ch}”: outline filled, ${d.picture.countOn()} dots`) : '—');
        if (m.printer) readouts.printer?.(`${m.printer.status} · ${m.printer.describeJob()}`);
      }
      if (mainBtn) mainBtn.textContent = m.autoRunning ? 'Stop' : v === 'v1' ? 'Send the message' : 'Carry the message';
    },
    dispose() {
      for (const off of offs) off();
      kbView?.dispose();
    },
  };
}

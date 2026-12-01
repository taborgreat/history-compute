/**
 * Pieces of A2's view shared by the one-wire bench (v1, v2) and the
 * quadruplex (v3): the HUD prompter; the clerk's telegram blank; place names.
 * (The layer of part views and wires, and the sound throttle, began here and
 * are now the bench's: src/bench/view-layer.ts and src/bench/sound-throttle.ts.)
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { Layer } from '../../bench/view-layer';
import type { Courier } from '../../contracts/thread';
import { isSpace, morseCodeFor, type MorseVariant } from '../../codes';
import { FLOW } from '../../parts/materials';
import type { V3 } from '../../parts/wire/view';
import { h } from '../../ui/dom';

/** The circuits' colours in the Inside lens: the line circuit amber, local circuits blue. */
export const LINE_FLOW = FLOW.current;
export const LOCAL_FLOW = FLOW.signal;

/** '· – –', with the internal space of an American spaced letter shown as a gap. */
export function prettyCode(code: string): string {
  return Array.from(code)
    .map((c) => (c === '.' ? '·' : c === '-' ? '–' : c === ' ' ? ' ' : c === '⸺' ? '——' : c === '⸻' ? '———' : c))
    .join(' ')
    .replace(/ {3}/g, '   ');
}

/** The HUD prompter: the telegram form in front of you, with the next letter and its code. */
export function prompter(panel: HTMLElement, courier: Courier, variant: () => MorseVariant): () => void {
  const ch = h('span', { class: 'a2-prompt-char' });
  const code = h('span', { class: 'a2-prompt-code' });
  const text = h('div', { class: 'a2-prompt-text' });
  panel.append(h('div', { class: 'a2-prompt' }, h('div', { class: 'a2-prompt-next' }, ch, code), text));
  let last = '';
  return () => {
    const m = courier.message;
    const v = variant();
    const sig = `${m?.id}:${m?.sent}:${v}`;
    if (sig === last) return;
    last = sig;
    if (!m) {
      ch.textContent = '';
      code.textContent = 'no message';
      text.textContent = '';
      return;
    }
    const cs = Array.from(m.text);
    let i = m.sent;
    // the next thing to key: a word space, a letter, or a sign the code lacks (skipped)
    while (i < cs.length && !isSpace(cs[i]) && morseCodeFor(cs[i], v) === null) i++;
    if (i >= cs.length) {
      ch.textContent = '✓';
      code.textContent = 'all sent';
    } else if (isSpace(cs[i])) {
      ch.textContent = '␣';
      code.textContent = 'pause: a word space';
    } else {
      ch.textContent = cs[i].toUpperCase();
      code.textContent = prettyCode(morseCodeFor(cs[i], v) ?? '');
    }
    text.replaceChildren(
      h('span', { class: 'sent' }, cs.slice(Math.max(0, m.sent - 14), m.sent).join('')),
      h('span', { class: 'now' }, cs[m.sent] ?? ''),
      cs.slice(m.sent + 1, m.sent + 40).join(''),
    );
  };
}

/** The clerk's telegram blank: a printed form he fills in as he copies. */
export class TelegramBlank {
  readonly surface: CanvasSurface;
  private shown = '';
  constructor(
    stage: Stage,
    private readonly office: string,
    w = 0.13,
    hgt = 0.095,
  ) {
    this.surface = stage.surface({ width: w, height: hgt, pxPerMetre: 4200, name: 'telegram blank' });
    this.surface.mesh.rotation.x = -Math.PI / 2;
    this.draw('');
  }

  set(text: string): void {
    if (text === this.shown) return;
    this.draw(text);
  }

  private draw(text: string): void {
    this.shown = text;
    const { ctx, canvas } = this.surface;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#f3ecd9';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#8a7a5a';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, W - 16, H - 16);
    ctx.fillStyle = '#5a4a32';
    ctx.font = `bold ${Math.round(H * 0.075)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('TELEGRAPH', W / 2, H * 0.12);
    ctx.font = `${Math.round(H * 0.05)}px Georgia, serif`;
    ctx.fillText(`${this.office} office · received`, W / 2, H * 0.19);
    ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(90,74,50,0.35)';
    ctx.lineWidth = 2;
    const top = H * 0.27;
    const lh = H * 0.09;
    for (let y = top + lh; y < H - 14; y += lh) {
      ctx.beginPath();
      ctx.moveTo(22, y);
      ctx.lineTo(W - 22, y);
      ctx.stroke();
    }
    // the clerk's pencil
    ctx.fillStyle = '#2b2620';
    ctx.font = `italic ${Math.round(lh * 0.72)}px "Segoe Script", "Bradley Hand", "Comic Sans MS", cursive`;
    const words = text.split(' ');
    let line = '';
    let y = top + lh - 6;
    for (const wd of words) {
      const t = line ? `${line} ${wd}` : wd;
      if (ctx.measureText(t).width > W - 52 && line) {
        ctx.fillText(line, 26, y);
        line = wd;
        y += lh;
        if (y > H - 14) break;
      } else line = t;
    }
    if (y <= H - 14) ctx.fillText(line, 26, y);
    this.surface.update();
  }
}

/** A place name over the bench, shown in both lenses. */
export function placeLabel(stage: Stage, layer: Layer, text: string, at: V3): void {
  const o = new THREE.Object3D();
  o.position.set(...at);
  layer.add(o);
  const l = stage.label(o, text, { className: 'a2-place' });
  layer.own(() => l.dispose());
}

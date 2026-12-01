/** The HUD: small panels over the stage, styled the same on every Bench. Owned by the lead. */
import type { Corner, Hud } from '../contracts/view';
import { h } from '../ui/dom';

export function createHud(root: HTMLElement): Hud & { dispose(): void } {
  const corners: Record<Corner, HTMLElement> = {
    tl: h('div', { class: 'hud-corner hud-tl' }),
    tr: h('div', { class: 'hud-corner hud-tr' }),
    bl: h('div', { class: 'hud-corner hud-bl' }),
    br: h('div', { class: 'hud-corner hud-br' }),
  };
  const toasts = h('div', { class: 'hud-toasts' });
  root.append(corners.tl, corners.tr, corners.bl, corners.br, toasts);
  return {
    root,
    panel(opts = {}) {
      const p = h('div', { class: 'hud-panel' + (opts.className ? ' ' + opts.className : '') });
      if (opts.title) p.append(h('div', { class: 'hud-title' }, opts.title));
      corners[opts.corner ?? 'tl'].append(p);
      return p;
    },
    readout(panel, label, initial = '') {
      const v = h('span', { class: 'hud-value' }, initial);
      panel.append(h('div', { class: 'hud-readout' }, h('span', { class: 'hud-label' }, label), v));
      return (value: string) => {
        if (v.textContent !== value) v.textContent = value;
      };
    },
    button(panel, label, onClick, opts = {}) {
      const b = h('button', { class: 'btn' + (opts.primary ? ' primary' : ''), title: opts.title ?? '', onclick: onClick }, label);
      panel.append(b);
      return b;
    },
    toast(text, ms = 2600) {
      const t = h('div', { class: 'hud-toast' }, text);
      toasts.append(t);
      setTimeout(() => t.classList.add('fade'), ms - 400);
      setTimeout(() => t.remove(), ms);
    },
    dispose() {
      root.innerHTML = '';
    },
  };
}

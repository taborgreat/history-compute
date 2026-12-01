/**
 * A control panel drawn flat (SVG), for a Code lens: the same hubs, labels
 * and wires as the 3D board, easier to wire. Click a hub, then another, to
 * plug a wire; click a wire to pull it out; lay a whole field of wires side
 * by side with the form underneath. Hover a hub for its name.
 *
 *   const p2d = mountPanel2D(el, layout, { panel: () => model.board.panel, editable: () => !model.running });
 *   model.changed.on(() => p2d.refresh());
 */
import { escapeHtml as esc, h } from '../../ui/dom';
import type { ControlPanel, Hub, HubId, PanelLayout, PatchWire } from './model';
import './plugboard.css';

const SVG = 'http://www.w3.org/2000/svg';
const COLOURS = ['#b8322a', '#d2a32a', '#2f7d46', '#2c5aa0', '#7a5aa8', '#888c92'];

export interface Panel2D {
  readonly el: HTMLElement;
  refresh(): void;
  dispose(): void;
}

export function mountPanel2D(
  el: HTMLElement,
  layout: PanelLayout,
  o: {
    panel: () => ControlPanel | null;
    editable?: () => boolean;
    /** Why it cannot be wired now (shown when `editable` is false). */
    why?: () => string;
    describe?: (hub: Hub) => string | null;
    /** Pixels per hub pitch (default 13). */
    scale?: number;
    onWire?: (added: boolean) => void;
  },
): Panel2D {
  const P = o.scale ?? 13;
  const R = P * 1.7;
  const pad = P * 1.2;
  const W = layout.width * P + 2 * pad;
  const H = layout.height * R + 2 * pad;
  const at = (hb: Hub) => ({ x: pad + hb.x * P + P / 2, y: pad + hb.y * R + R * 0.62 });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const mk = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element = svg): SVGElementTagNameMap[K] => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    parent.appendChild(e);
    return e;
  };
  const status = h('div', { class: 'status' });
  const editable = () => o.editable?.() ?? true;
  const name = (id: HubId) => layout.hubName(id);
  const say = (html: string) => (status.innerHTML = html);
  const idle = () => {
    const p = o.panel();
    if (!p) return say('No board here.');
    if (!editable()) return say(`<b>${esc(p.name)}</b>: ${p.wires.length} wires. ${esc(o.why?.() ?? 'It cannot be rewired now.')}`);
    say(`<b>${esc(p.name)}</b>: ${p.wires.length} wires. Click a hub, then another, to plug a wire; click a wire to pull it out.`);
  };

  // ---- the face: labels, hubs ---------------------------------------------------------------------------------
  const face = mk('g', {});
  mk('rect', { x: 0, y: 0, width: W, height: H, fill: '#2c3136' }, face);
  for (const grp of layout.groups) {
    const hubs = layout.list.filter((x) => x.group === grp);
    if (!hubs.length) continue;
    const f = at(hubs[0]);
    const t = mk('text', { x: f.x - P * 0.4, y: f.y - P * 0.75, fill: '#e9e2cf', 'font-size': P * 0.62, 'font-family': 'Helvetica Neue, Arial, sans-serif', 'font-weight': 600 }, face);
    t.textContent = grp.label;
    const common = Math.max(1, grp.common ?? 1);
    if (common > 1)
      for (let k = 0; k < hubs.length; k += common) {
        const set = hubs.slice(k, k + common).map(at);
        mk('line', { x1: set[0].x, y1: set[0].y + P * 0.55, x2: set[set.length - 1].x, y2: set[set.length - 1].y + P * 0.55, stroke: '#e9e2cf', 'stroke-width': 1 }, face);
      }
    for (const s of grp.spans ?? []) {
      const a = hubs.find((x) => x.index === s.from);
      const b = hubs.find((x) => x.index === s.to);
      if (!a || !b) continue;
      const tt = mk('text', { x: (at(a).x + at(b).x) / 2, y: at(a).y + P * 1.05, fill: '#cfc8b4', 'font-size': P * 0.5, 'text-anchor': 'middle', 'font-family': 'Helvetica Neue, Arial, sans-serif' }, face);
      tt.textContent = s.label;
    }
    if (!grp.spans && grp.count >= 10 && !grp.common)
      for (const x of hubs)
        if (x.index === 1 || x.index % 5 === 0) {
          const tt = mk('text', { x: at(x).x, y: at(x).y + P * 0.98, fill: '#a9a291', 'font-size': P * 0.45, 'text-anchor': 'middle', 'font-family': 'Helvetica Neue, Arial, sans-serif' }, face);
          tt.textContent = String(x.index);
        }
  }
  const hubEls = new Map<HubId, SVGCircleElement>();
  const hubLayer = mk('g', {});
  for (const x of layout.list) {
    const p = at(x);
    const gg = mk('g', { class: 'hub' }, hubLayer);
    const ring = mk('circle', { class: 'ring', cx: p.x, cy: p.y, r: P * 0.36, fill: x.kind === 'exit' ? '#b9b2a2' : '#d8d2c2', stroke: 'none' }, gg);
    mk('circle', { cx: p.x, cy: p.y, r: P * 0.2, fill: '#0d0e10' }, gg);
    hubEls.set(x.id, ring);
    gg.addEventListener('mouseenter', () => {
      const extra = o.describe?.(x) ?? x.group.hint ?? '';
      const why = pending && pending !== x.id ? layout.refusal(pending, x.id) : null;
      const wiring = !pending ? '' : why ? ` · <span class="refused">can’t be wired from <b>${esc(name(pending))}</b>: ${esc(why)}</span>` : ` · click to wire it from <b>${esc(name(pending))}</b>`;
      say(`<b>${esc(name(x.id))}</b>${extra ? ` · ${esc(extra)}` : ''}${wiring}`);
    });
    gg.addEventListener('mouseleave', () => (pending ? say(`From <b>${esc(name(pending))}</b>: now click the hub to wire it to (or the same hub to let go).`) : idle()));
    gg.addEventListener('click', () => clickHub(x));
  }
  const wireLayer = mk('g', {});

  // ---- wiring --------------------------------------------------------------------------------------------------
  let pending: HubId | null = null;
  const mark = (id: HubId | null, on: boolean) => {
    if (!id) return;
    const e = hubEls.get(id);
    if (e) e.setAttribute('stroke', on ? '#ffd36b' : 'none'), e.setAttribute('stroke-width', on ? '3' : '0');
  };
  const clickHub = (x: Hub) => {
    const p = o.panel();
    if (!p) return;
    if (!editable()) {
      say(`<b>${esc(name(x.id))}</b>. ${esc(o.why?.() ?? 'It cannot be rewired now.')}`);
      return;
    }
    if (!pending) {
      pending = x.id;
      mark(pending, true);
      say(`From <b>${esc(name(x.id))}</b>: now click the hub to wire it to (or the same hub to let go).`);
      return;
    }
    const a = pending;
    mark(pending, false);
    pending = null;
    // a wire the machine can't take: not plugged, and the status line says why
    const why = a !== x.id ? layout.refusal(a, x.id) : null;
    if (why) return say(`<b>${esc(name(a))}</b> ✕ <b>${esc(name(x.id))}</b>: <span class="refused">${esc(why)}</span>`);
    if (a !== x.id && p.connect(a, x.id)) o.onWire?.(true);
    refresh();
  };
  const colourFor = (w: PatchWire) => {
    const a = layout.hub(w.a)!;
    const b = layout.hub(w.b)!;
    const d = Math.hypot(a.x - b.x, (a.y - b.y) * 1.7);
    const k = [5, 11, 20, 35, 55].findIndex((l) => d <= l);
    return COLOURS[k === -1 ? COLOURS.length - 1 : k];
  };
  let drawn = '';
  const drawWires = () => {
    const p = o.panel();
    const key = p ? `${p.name}:${p.version}:${p.wires.length}:${editable()}` : 'none';
    if (key === drawn) return;
    drawn = key;
    while (wireLayer.firstChild) wireLayer.removeChild(wireLayer.firstChild);
    for (const w of p?.wires ?? []) {
      const a = layout.hub(w.a);
      const b = layout.hub(w.b);
      if (!a || !b) continue;
      const pa = at(a);
      const pb = at(b);
      const lift = Math.min(P * 4, 6 + Math.hypot(pa.x - pb.x, pa.y - pb.y) * 0.18);
      const d = `M${pa.x},${pa.y} C${pa.x},${pa.y - lift} ${pb.x},${pb.y - lift} ${pb.x},${pb.y}`;
      const gg = mk('g', { class: 'wire' }, wireLayer);
      mk('path', { d, stroke: 'transparent', 'stroke-width': 9, fill: 'none' }, gg);
      mk('path', { class: 'cord', d, stroke: colourFor(w), 'stroke-width': 2.4, fill: 'none', 'stroke-linecap': 'round', opacity: 0.92 }, gg);
      mk('circle', { cx: pa.x, cy: pa.y, r: P * 0.16, fill: '#d9dce0' }, gg);
      mk('circle', { cx: pb.x, cy: pb.y, r: P * 0.16, fill: '#d9dce0' }, gg);
      gg.addEventListener('mouseenter', () => say(`<b>${esc(name(w.a))}</b> → <b>${esc(name(w.b))}</b>${editable() ? ' · click to pull it out' : ''}`));
      gg.addEventListener('mouseleave', idle);
      gg.addEventListener('click', () => {
        if (!editable()) return;
        p?.disconnect(w.id);
        o.onWire?.(false);
        refresh();
      });
    }
  };

  // ---- laying a field ---------------------------------------------------------------------------------------------
  const groupSel = (id: string) => {
    const s = h('select', null, layout.groups.map((gr) => h('option', { value: gr.id }, `${gr.label}${layout.groups.filter((x) => x.label === gr.label).length > 1 ? ` (${gr.id})` : ''}`))) as HTMLSelectElement;
    s.value = id;
    return s;
  };
  const num = (v: number) => {
    const i = h('input', { type: 'number', min: 1, value: String(v) }) as HTMLInputElement;
    return i;
  };
  const fromG = groupSel(layout.groups[0].id);
  const fromN = num(1);
  const toG = groupSel(layout.groups[Math.min(1, layout.groups.length - 1)].id);
  const toN = num(1);
  const count = num(1);
  const lay = h('button', { class: 'btn small', type: 'button' }, 'Lay the wires') as HTMLButtonElement;
  lay.addEventListener('click', () => {
    const p = o.panel();
    if (!p || !editable()) return;
    const n = Math.max(1, Math.min(80, Number(count.value)));
    const ws = p.field(fromG.value, Number(fromN.value), toG.value, Number(toN.value), n);
    if (ws.length) o.onWire?.(true);
    refresh();
    const why = ws.length < n ? layout.refusal(layout.id(fromG.value, Number(fromN.value)), layout.id(toG.value, Number(toN.value))) : null;
    say(`${ws.length} wire${ws.length === 1 ? '' : 's'} laid.${why ? ` <span class="refused">${esc(why)}</span>` : ''}`);
  });
  const tools = h('div', { class: 'tools' }, 'A field of wires side by side: from', fromG, fromN, 'to', toG, toN, '×', count, lay);

  const scroll = h('div', { class: 'pb2d-scroll' });
  scroll.appendChild(svg);
  const root = h('div', { class: 'pb2d' }, scroll, status, tools);
  el.append(root);

  let watched: ControlPanel | null = null;
  let off: (() => void) | null = null;
  const refresh = () => {
    const p = o.panel();
    if (p !== watched) {
      off?.();
      watched = p;
      off = p ? p.changed.on(() => refresh()) : null;
      drawn = '';
    }
    drawWires();
    lay.disabled = !p || !editable();
    if (!pending) idle();
  };
  refresh();
  return {
    el: root,
    refresh,
    dispose() {
      off?.();
      root.remove();
    },
  };
}

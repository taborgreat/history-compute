/**
 * I2's Code lens. Sketchpad isn't programmed: you build the drawing, and the
 * drawing IS the structure in memory. So the lens shows that structure, as
 * Sketchpad's ring structure kept it: each picture's points (with the ring of
 * lines, circles and constraints that use each one), its lines and circles,
 * its instances, and its constraints with their errors now; and the toggles.
 */
import type { ViewContext } from '../../contracts/station';
import { section, toggle } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { CONSTRAINT_NAMES } from './sketch';
import type { I2Model } from './model';

export function mountI2Code(el: HTMLElement, _ctx: ViewContext, model: I2Model): { update(): void; dispose(): void } {
  clear(el);
  const d = model.drawing;
  const t = model.toggles;
  const tog = section(
    'Toggle switches',
    toggle({ label: 'SATISFY', value: t.satisfy, hint: 'Relaxation keeps every constraint true as things move (one sweep every 20 ms).', onChange: (v) => model.setToggle('satisfy', v) }).el,
    toggle({ label: 'CONSTRAINTS', value: t.showConstraints, hint: 'Show each constraint on the drawing as a small circle with its letter.', onChange: (v) => model.setToggle('showConstraints', v) }).el,
    toggle({ label: 'TWINKLE', value: t.twinkle, hint: 'Shuffle the display file: the picture twinkles instead of flickering.', onChange: (v) => model.setToggle('twinkle', v) }).el,
    toggle({ label: 'INTERLACE', value: t.interlace, hint: 'Show every eighth spot each pass: less flicker, crawling dots.', onChange: (v) => model.setToggle('interlace', v) }).el,
  );
  const pre = h('pre', { class: 'mono', style: 'font-size:11px; line-height:1.4; margin:0; white-space:pre-wrap;' });
  const ring = section('The ring structure: the drawing as it is stored', h('p', null, 'Every point keeps a ring of what uses it, so moving a point moves every line and circle on it, and relaxation finds every constraint on it at once. Coordinates in inches from the middle of the 7-inch square.'), pre);
  el.append(tog, ring);
  const inch = (v: number) => (v / (2 / 7)).toFixed(2);
  let key = '';
  return {
    update() {
      const k = `${d.version}:${model.showing}:${d.constraints.size}`;
      if (k === key) return;
      key = k;
      const out: string[] = [];
      for (const pic of d.pictures) {
        const pts = d.pointsOf(pic.id);
        out.push(`PICTURE ${pic.id}: ${pic.name}${pic.id === model.showing ? '   (on the scope)' : ''}`);
        for (const p of pts) {
          const r = d.ringOf(p.id);
          const uses = [...r.lines.map((l) => `L${l.id}`), ...r.circles.map((c) => `C${c.id}`), ...r.constraints.map((c) => `${c.type}${c.id}`)];
          out.push(`  point ${String(p.id).padEnd(4)} (${inch(p.x).padStart(6)}, ${inch(p.y).padStart(6)})${p.fixed ? ' FIXED' : ''}   ring: ${uses.join(' ') || '—'}`);
        }
        for (const l of d.lines.values()) if (l.picture === pic.id) out.push(`  line  L${l.id}: point ${l.a} to point ${l.b}`);
        for (const c of d.circles.values()) if (c.picture === pic.id) out.push(`  circle C${c.id}: centre point ${c.c}, rim point ${c.r}, radius ${inch(d.radius(c))} in`);
        for (const i of d.instances.values()) if (i.picture === pic.id) out.push(`  instance ${i.id} of picture ${i.master} at (${inch(i.x)}, ${inch(i.y)}), scale ${i.scale}, turned ${((i.rot * 180) / Math.PI).toFixed(0)}°`);
        for (const c of d.constraints.values()) if (c.picture === pic.id) out.push(`  constraint ${c.type}${c.id} (${CONSTRAINT_NAMES[c.type]}) on points ${c.vars.join(', ')}: error ${inch(d.error(c))} in`);
        out.push('');
      }
      pre.textContent = out.join('\n');
    },
    dispose() {},
  };
}

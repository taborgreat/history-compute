/**
 * G2's Code lens: the two programs in the PDP-1's own instructions, the line
 * the machine is on (when the clock is slow enough to follow), its registers,
 * and the frame's time budget. Change a program and read it in again.
 */
import type { ViewContext } from '../../contracts/station';
import { codeEditor, section, segmented } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { G2Model, ProgramName } from './model';

const o = (n: number, d = 6) => n.toString(8).padStart(d, '0');

export function mountG2Code(el: HTMLElement, ctx: ViewContext, model: G2Model): { update(): void; dispose(): void } {
  const { pdp1, runner } = model;
  let shown: ProgramName = model.program ?? model.loading?.program ?? 'typewriter';
  const ed = codeEditor({ value: model.sources[shown], rows: 22 });
  const status = h('div', { class: 'g2-note' });
  const pick = segmented<ProgramName>({
    label: 'Program',
    value: shown,
    options: [
      { value: 'typewriter', label: 'Typewriter', title: 'What you type is on the scope at once' },
      { value: 'orbit', label: 'Orbit', title: 'A star, gravity, and a rocket on control box 1' },
    ],
    onChange: (v) => {
      shown = v;
      ed.set(model.sources[v]);
      ed.clearMarks();
    },
  });
  const readIn = h('button', { class: 'btn primary', type: 'button' }, 'Assemble and read in');
  readIn.addEventListener('click', () => {
    ed.clearMarks();
    const a = model.readIn(shown, { source: ed.value });
    if (a.errors.length) {
      for (const e of a.errors.slice(0, 20)) ed.mark(e.line, e.message);
      status.textContent = `${a.errors.length} error${a.errors.length > 1 ? 's' : ''}: nothing read in.`;
    } else status.textContent = `Assembled ${a.image.length} words. The reader takes ${((a.image.length * 6) / 400).toFixed(1)} s at 400 lines a second (six lines a word).`;
  });
  const regs = h('table', { class: 'g2-regs' });
  const scope = h('div', { class: 'g2-scope-text' });
  const budget = h('div', { class: 'g2-note' });
  el.append(
    h(
      'div',
      { class: 'g2-code' },
      h(
        'p',
        { class: 'g2-note' },
        'Both programs are the bench’s own, written in the PDP-1’s instructions in MACRO’s notation: “tag,” labels, octal numbers, “i” for indirect, “/” for comments, “200/” to set the place. A space adds: “sza sma-skp” combines two skips, “dpy-i” plots without waiting. Slow the clock to 0.001× or below and the line the machine is on lights up as it runs.',
      ),
      h('div', { class: 'g2-row' }, pick.el, readIn),
      status,
      h('div', { class: 'g2-cols' }, ed.el, h('div', null, section('Registers', regs), section('On the scope (the typewriter program’s text)', scope), section('One frame', budget))),
    ),
  );

  let lastLine: number | null = null;
  return {
    update() {
      const cur = runner.current;
      const pc = cur ? cur.preview.pc : pdp1.PC;
      const slow = model.detail === 'full' || !ctx.clock.running;
      const line = slow && model.program === shown ? (model.asm[shown].lineOf.get(pc) ?? null) : null;
      if (line !== lastLine) {
        lastLine = line;
        ed.highlight(line);
      }
      regs.replaceChildren(
        h('tr', null, h('th', null, 'PC'), h('td', null, o(pc, 4)), h('th', null, 'next'), h('td', null, cur ? cur.preview.decoded.text : (pdp1.preview()?.decoded.text ?? (pdp1.halted ? `halted: ${pdp1.haltReason}` : '')))),
        h('tr', null, h('th', null, 'AC'), h('td', null, o(pdp1.AC)), h('th', null, 'IO'), h('td', null, o(pdp1.IO))),
        h('tr', null, h('th', null, 'overflow'), h('td', null, String(pdp1.OV)), h('th', null, 'flags 1–6'), h('td', null, o(pdp1.flags >> 1, 2))),
        h('tr', null, h('th', null, 'instructions'), h('td', null, runner.count.toLocaleString('en-GB')), h('th', null, 'points'), h('td', null, pdp1.points.toLocaleString('en-GB'))),
      );
      scope.textContent = model.program === 'typewriter' ? model.screenText() || '(nothing typed yet)' : '(the orbit program is in core)';
      const f = model.frame;
      const drawUs = f.pointsPerFrame * 50;
      budget.textContent = f.frameUs
        ? `${f.fps.toFixed(1)} frames a second: each frame ${(f.frameUs / 1000).toFixed(2)} ms, of which ${(drawUs / 1000).toFixed(2)} ms is the Type 30 plotting ${f.pointsPerFrame} points at 50 µs each (fewer when the program plots without waiting and computes while a point settles). The rest is instructions at 5 µs a memory cycle.`
        : model.loading
          ? `Reading in the ${model.loading.program} tape…`
          : 'Waiting for the first frame.';
    },
    dispose() {
      el.replaceChildren();
    },
  };
}

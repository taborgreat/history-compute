/**
 * C1's Code lens: the loom's program is its chain of cards.
 *
 *  - the point paper: the design, square by square (draw it, or type letters
 *    and the Bench draws them in its woven alphabet); the card cutter cuts a
 *    card for every row
 *  - the cards: every card in the chain as a row of 16 hole positions; click a
 *    position to punch it (or to patch a hole); move cards to re-lace the chain
 *  - the loom: weave, the weaver's pace, what the ribbon reads
 */
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section, segmented, slider, toggle, type BitGrid } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { readWoven, THREADS, type Ground } from './font';
import { CUTTER, type C1Model } from './model';

export function mountC1Code(el: HTMLElement, ctx: ViewContext, model: C1Model): () => void {
  const loom = model.loom;
  const root = h('div', { class: 'c1-code' });
  el.append(root);
  const offs: (() => void)[] = [];

  // ---- the point paper ----------------------------------------------------------------------------
  const textIn = h('input', { type: 'text', value: (ctx.courier.message?.text ?? 'LYON').slice(0, 14), title: 'Letters to draw on the point paper' }) as HTMLInputElement;
  const rowsIn = h('input', { type: 'number', min: 0, max: 600, value: String(model.design.rows.length), class: 'ctl-number mono', title: 'Rows (picks) on the point paper' }) as HTMLInputElement;
  const groundSel = segmented<Ground>({
    label: 'Ground weave',
    value: model.ground,
    options: [
      { value: 'satin', label: 'satin', title: 'One thread in five lifted on each pick under the letters' },
      { value: 'tabby', label: 'tabby', title: 'Every other thread' },
      { value: 'none', label: 'none', title: 'Only the letters: long floats, and picks with no shed' },
    ],
    hint: 'What holds the cloth together around the letters. Applies when you next draw letters.',
    onChange: (g) => (model.ground = g),
  });
  const paperBox = h('div', { class: 'c1-scroll' });
  let paperGrid: BitGrid | null = null;
  let paperRows = -1;
  const buildPaper = () => {
    clear(paperBox);
    paperRows = model.design.rows.length;
    paperGrid = bitGrid({
      rows: Math.max(1, paperRows),
      cols: THREADS,
      look: 'lamp',
      cell: 13,
      get: (r, c) => !!model.design.rows[r]?.[c],
      onToggle: (r, c) => model.design.toggle(r, c),
      rowLabel: (r) => String(r + 1),
      colLabel: (c) => String(c + 1),
    });
    paperBox.append(paperGrid.el);
  };
  const cutStatus = h('span', { class: 'c1-note' });
  const cutBtn = h('button', { class: 'btn small primary', title: 'The card cutter cuts a card for every row of the point paper, and the cards are laced as the new chain' }, 'Cut the cards') as HTMLButtonElement;
  cutBtn.addEventListener('click', () => model.cutFromPaper());
  const paperSec = section(
    'The point paper (mise en carte)',
    h('p', null, 'One row for every pick, one square for every warp thread. A painted square is a hole in that row’s card, and a hole lifts its thread, so the warp shows there on the face of the cloth.'),
    h('div', { class: 'c1-tools' }, textIn, h('button', { class: 'btn small', onclick: () => model.drawText(textIn.value) }, 'Draw these letters'), h('button', { class: 'btn small', onclick: () => model.design.set([]) }, 'Clear')),
    groundSel.el,
    h('div', { class: 'c1-tools' }, h('span', { class: 'c1-note' }, 'Rows'), rowsIn, h('button', { class: 'btn small', onclick: () => model.design.resize(Number(rowsIn.value)) }, 'Set'), cutBtn, cutStatus),
    paperBox,
    h('p', { class: 'c1-note' }, `The card cutter works between two drilled steel plates, a hole at a time: ${(CUTTER.moveUs / 1e6).toFixed(1)} s to set the punch, ${(CUTTER.strokeUs / 1e6).toFixed(1)} s to drive it, ${(CUTTER.loadUs / 1e6).toFixed(0)} s to put a card in and take it out (assumed).`),
  );

  // ---- the cards ------------------------------------------------------------------------------------
  const cardBox = h('div', { class: 'c1-scroll' });
  let cardGrid: BitGrid | null = null;
  let cardRows = -1;
  const buildCards = () => {
    clear(cardBox);
    cardRows = loom.chain.length;
    if (!cardRows) {
      cardGrid = null;
      cardBox.append(h('p', { class: 'c1-note' }, 'No cards on the loom. Cut them from the point paper, or add a blank card and punch it.'));
      return;
    }
    cardGrid = bitGrid({
      rows: cardRows,
      cols: THREADS,
      look: 'hole',
      cell: 15,
      get: (r, c) => !!loom.chain.cards[r]?.hasAt(c),
      onToggle: (r, c) => model.toggleHole(r, c),
      rowLabel: (r) => {
        const lab = loom.chain.cards[r]?.label ?? '';
        return lab && lab !== String(r + 1) ? `${r + 1} (${lab})` : String(r + 1);
      },
      colLabel: (c) => String(c + 1),
    });
    cardBox.append(cardGrid.el);
  };
  const cardNo = h('input', { type: 'number', min: 1, value: '1', class: 'ctl-number mono', title: 'Which card (its place in the chain)' }) as HTMLInputElement;
  const which = () => Math.max(0, Math.min(loom.chain.length - 1, Number(cardNo.value) - 1));
  const spells = h('span', { class: 'c1-woven' });
  const loopT = toggle({ label: 'Lace end to end', value: loom.chain.loop, hint: 'The last card laced to the first: the pattern repeats for as long as the weaver weaves', onChange: (v) => model.setLoop(v) });
  const cardsSec = section(
    'The cards (the chain on the cylinder)',
    h('p', null, 'Each row is one card, laced in this order; the highlighted card is at the needles. Click a position to punch a hole, or to patch one you punched by mistake.'),
    h('div', { class: 'c1-tools' }, h('span', { class: 'c1-note' }, 'Card'), cardNo,
      h('button', { class: 'btn small', title: 'Unlace it and lace it in one place earlier', onclick: () => { const i = which(); model.moveCard(i, i - 1); cardNo.value = String(Math.max(1, i)); } }, '▲ earlier'),
      h('button', { class: 'btn small', title: 'One place later', onclick: () => { const i = which(); model.moveCard(i, i + 1); cardNo.value = String(Math.min(loom.chain.length, i + 2)); } }, '▼ later'),
      h('button', { class: 'btn small', title: 'Take it out of the chain', onclick: () => model.removeCard(which()) }, 'Remove'),
      h('button', { class: 'btn small', title: 'A blank card after it', onclick: () => model.addBlankCard(loom.chain.length ? which() + 1 : 0) }, 'Add blank'),
      h('button', { class: 'btn small', title: 'Lace the whole chain in reverse order', onclick: () => model.reverseChain() }, 'Reverse the chain'),
    ),
    loopT.el,
    h('div', { class: 'c1-tools' }, h('span', { class: 'c1-note' }, 'The chain spells:'), spells),
    cardBox,
  );

  // ---- the loom -------------------------------------------------------------------------------------
  const pace = slider({
    label: 'The weaver',
    min: 20,
    max: 80,
    step: 1,
    value: Math.round(60e6 / loom.pickUs),
    unit: 'picks a minute',
    hint: 'About 48 is a modern estimate for a hand Jacquard loom (assumed); power looms of 1909 ran 90–130.',
    onInput: (v) => (loom.pickUs = 60e6 / v),
  });
  const woven = h('span', { class: 'c1-woven' });
  const loomSec = section(
    'The loom',
    pace.el,
    h('div', { class: 'c1-tools' },
      h('button', { class: 'btn small primary', onclick: () => model.weave() }, 'Weave the chain'),
      h('button', { class: 'btn small', onclick: () => model.pick() }, 'One pick'),
      h('button', { class: 'btn small', onclick: () => model.stop() }, 'Stop'),
      h('button', { class: 'btn small', onclick: () => model.rewind() }, 'Back to card 1'),
      h('button', { class: 'btn small', onclick: () => model.giveRibbon() }, 'Cut the ribbon, give it'),
    ),
    h('div', { class: 'c1-tools' }, h('span', { class: 'c1-note' }, 'Woven since the last cut:'), woven),
    h('p', { class: 'c1-note' }, 'The loom cannot choose: it weaves the next card, and the next. To weave something else, you punch other cards or lace them in another order.'),
  );

  root.append(h('div', { class: 'c1-cols' }, paperSec, h('div', null, cardsSec, loomSec)));
  buildPaper();
  buildCards();

  const refresh = () => {
    if (model.design.rows.length !== paperRows) buildPaper();
    else paperGrid?.refresh();
    if (loom.chain.length !== cardRows) buildCards();
    else cardGrid?.refresh();
    cardGrid?.highlightRow(loom.chain.length ? loom.position % loom.chain.length : null);
    rowsIn.value = String(model.design.rows.length);
    spells.textContent = model.chainText().replace(/�/g, '?') || '—';
    woven.textContent = readWoven(loom.uncut()).replace(/�/g, '?') || `${loom.cloth.length - loom.cutFrom} picks`;
    cutBtn.disabled = model.cutting || !model.design.rows.length;
    cutStatus.textContent = model.cutting ? `cutting card ${loom.chain.length + 1} of ${model.design.rows.length}…` : '';
    loopT.set(loom.chain.loop);
  };
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      refresh();
    });
  };
  offs.push(model.changed.on(later), loom.changed.on(later), model.design.changed.on(later));
  refresh();
  return () => {
    for (const o of offs) o();
    root.remove();
  };
}

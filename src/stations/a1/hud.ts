/**
 * A1's small panels over the stage: the Lille director's desk (encode and
 * send), the line (every tower's arms, the telescope, the weather), and the
 * Paris director's desk (what he has written, the courier).
 */
import type { Hud } from '../../contracts/view';
import { drawGlyph } from '../../parts/semaphore/signals';
import { h, clear } from '../../ui/dom';
import { decodeEntries, entryCode, signalCount, type Entry } from './codebook';
import type { OpticalTelegraphModel } from './model';

const GLYPH = 30;

function entriesText(es: Entry[]): string {
  return es.map((e) => `${e.text === ' ' ? '␣' : e.text} ${entryCode(e)}`).join(' · ');
}

export function buildDispatchPanel(hud: Hud, model: OpticalTelegraphModel) {
  const p = hud.panel({ title: 'Lille · the director’s desk', corner: 'tl', className: 'a1-panel' });
  const msg = h('div', { class: 'a1-msg mono' });
  const bookRow = h('div', { class: 'a1-plan' });
  const spellRow = h('div', { class: 'a1-plan' });
  const sendBook = h('button', { class: 'btn primary small', title: 'The director looks every word up in the codebook (a page and a line: two signals) and spells only what is not in it' }, 'Send from the codebook');
  const sendSpell = h('button', { class: 'btn small', title: 'Spell every word with the first division: one signal per letter or letter pair, each closed by folding the arms' }, 'Spell it');
  const status = h('div', { class: 'a1-status' });
  const strip = h('canvas', { class: 'a1-strip', height: GLYPH + 18 }) as HTMLCanvasElement;
  const hands = h('div', { class: 'a1-hands' });
  const giveBack = h('button', { class: 'btn small' }, 'Give the handles back');
  sendBook.addEventListener('click', () => model.send(true));
  sendSpell.addEventListener('click', () => model.send(false));
  giveBack.addEventListener('click', () => model.takeHandles(false));
  p.append(msg, bookRow, spellRow, h('div', { class: 'a1-buttons' }, sendBook, sendSpell), status, strip, hands);
  let lastKey = '';
  const update = () => {
    const d = model.current;
    const shown = d ? d.signals.filter((s) => s.shownAt !== null).length : 0;
    const reached = d ? d.signals.filter((s) => s.reachedParisAt !== null).length : 0;
    // a dispatch being encoded or still going out from Lille occupies the desk
    const busy = !!d && (model.phase === 'encoding' || (d.handedAt !== null && d.signals.some((s) => s.shownAt === null)));
    const key = `${model.messageKey()}|${d?.id}|${shown}|${reached}|${model.phase}|${busy}|${model.line.handAtLille}`;
    if (key === lastKey) return;
    lastKey = key;
    clear(bookRow);
    clear(spellRow);
    if (busy && d) {
      msg.textContent = decodeEntries(d.entries);
      bookRow.append(h('span', { class: 'a1-plan-label' }, d.useBook ? 'Codebook' : 'Spelled'), h('span', { class: 'mono' }, entriesText(d.entries)), h('span', { class: 'a1-count' }, `${d.signals.length} signals`));
    } else {
      const rest = model.plan(true);
      const spelled = model.plan(false);
      msg.textContent = rest.length ? decodeEntries(rest) : d ? 'All of the message has gone out from Lille.' : 'No message to send.';
      if (rest.length) {
        bookRow.append(h('span', { class: 'a1-plan-label' }, 'Codebook'), h('span', { class: 'mono' }, entriesText(rest)), h('span', { class: 'a1-count' }, `${signalCount(rest) + 2} signals`));
        spellRow.append(h('span', { class: 'a1-plan-label' }, 'Spelled'), h('span', { class: 'mono' }, entriesText(spelled)), h('span', { class: 'a1-count' }, `${signalCount(spelled) + 2} signals`));
      }
    }
    sendBook.style.display = sendSpell.style.display = busy || !model.plan(true).length ? 'none' : '';
    status.textContent = d
      ? `Dispatch ${d.id}: ${model.phase === 'encoding' ? 'the director is looking the words up in the book' : `${shown} of ${d.signals.length} signals shown at Lille, ${reached} at Paris`}`
      : 'Choose how the director encodes it; he then hands the signals to the stationnaire.';
    strip.style.display = d ? '' : 'none';
    drawStrip();
    clear(hands);
    if (model.line.handAtLille) hands.append(h('span', null, 'You have Lille’s handles (lever: R, wheels: A, B). '), giveBack);
    else hands.append(h('span', { class: 'dim' }, 'Click the enlarged manipulator to work Lille’s arms by hand.'));
  };
  const drawStrip = () => {
    const d = model.current;
    const sigs = d ? d.signals : [];
    const w = Math.max(200, sigs.length * (GLYPH + 6) + 8);
    strip.width = w * devicePixelRatio;
    strip.height = (GLYPH + 18) * devicePixelRatio;
    strip.style.width = `${w}px`;
    strip.style.height = `${GLYPH + 18}px`;
    const g = strip.getContext('2d');
    if (!g) return;
    g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    g.clearRect(0, 0, w, GLYPH + 18);
    sigs.forEach((s, i) => {
      const x = 4 + i * (GLYPH + 6) + GLYPH / 2;
      const col = s.reachedParisAt !== null ? '#7ee081' : s.shownAt !== null ? '#ffb347' : '#cfc6b3';
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(x - GLYPH / 2, 0, GLYPH, GLYPH);
      drawGlyph(g, s.display, x, GLYPH / 2, GLYPH - 4, { beam: col, arm: col });
      g.fillStyle = col;
      g.font = '10px ui-monospace, monospace';
      g.textAlign = 'center';
      g.fillText(s.service ? s.service.slice(0, 4) : `${s.number}${s.close ? '·' : ''}`, x, GLYPH + 13);
    });
  };
  update();
  return { update, dispose: () => p.remove() };
}

export function buildLinePanel(
  hud: Hud,
  model: OpticalTelegraphModel,
  scope: { scope(): { at: number; toward: 'Lille' | 'Paris' }; setScope(at: number, toward: 'Lille' | 'Paris'): void },
) {
  const line = model.line;
  const N = line.length;
  const p = hud.panel({ title: `The line · ${N} towers, ${Math.round(model.config.km)} km`, corner: 'tr', className: 'a1-panel' });
  const setDate = hud.readout(p, 'Day');
  const setTime = hud.readout(p, 'Time (Paris sun)');
  const setClose = hud.readout(p, 'Posts close');
  const strip = h('canvas', { class: 'a1-line-strip', title: 'Every tower’s arms now. Click one to look through its telescope.' }) as HTMLCanvasElement;
  const towerSel = h('select', { class: 'a1-select', title: 'Look through this tower’s telescope' }) as HTMLSelectElement;
  for (const t of line.towers) towerSel.append(h('option', { value: String(t.index) }, t.name));
  const towardSel = h('select', { class: 'a1-select' }, h('option', { value: 'Lille' }, 'toward Lille'), h('option', { value: 'Paris' }, 'toward Paris')) as HTMLSelectElement;
  const fogBtn = h('button', { class: 'btn small', title: 'Bring fog down on the chosen tower, or clear it' }, 'Fog here');
  const waiting = h('div', { class: 'a1-waiting dim' });
  p.append(strip, h('div', { class: 'a1-scope' }, h('span', { class: 'dim' }, 'Telescope:'), towerSel, towardSel, fogBtn), waiting);
  towerSel.addEventListener('change', () => scope.setScope(Number(towerSel.value), towardSel.value as 'Lille' | 'Paris'));
  towardSel.addEventListener('change', () => scope.setScope(Number(towerSel.value), towardSel.value as 'Lille' | 'Paris'));
  fogBtn.addEventListener('click', () => {
    const k = scope.scope().at;
    model.setFog(k, !line.towers[k].fog);
    refresh();
  });
  strip.addEventListener('click', (e) => {
    const r = strip.getBoundingClientRect();
    const k = Math.floor(((e.clientX - r.left) / r.width) * N);
    if (k >= 0 && k < N) {
      scope.setScope(k, k === 0 ? 'Paris' : 'Lille');
      refresh();
    }
  });
  const refresh = () => {
    const s = scope.scope();
    towerSel.value = String(s.at);
    towardSel.value = s.toward;
    fogBtn.textContent = line.towers[s.at].fog ? 'Clear the fog' : 'Fog here';
  };
  const cell = 26;
  const draw = () => {
    const w = N * cell;
    const hgt = cell + 16;
    strip.width = w * devicePixelRatio;
    strip.height = hgt * devicePixelRatio;
    strip.style.width = `${w}px`;
    strip.style.height = `${hgt}px`;
    const g = strip.getContext('2d');
    if (!g) return;
    g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const sel = scope.scope().at;
    line.towers.forEach((t, k) => {
      const x = k * cell + cell / 2;
      if (k === sel) {
        g.strokeStyle = '#c9a24a';
        g.lineWidth = 1.5;
        g.strokeRect(k * cell + 1, 1, cell - 2, cell - 2);
      }
      const working = line.working(k);
      const col = !working ? '#5b6170' : t.sem.moving ? '#ffb347' : '#e9e1cf';
      drawGlyph(g, t.sem.display, x, cell / 2, cell - 6, { beam: col, arm: col });
      if (t.fog) {
        g.fillStyle = 'rgba(223,226,227,0.72)';
        g.fillRect(k * cell + 2, 2, cell - 4, cell - 4);
      }
      g.fillStyle = '#a99f8c';
      g.font = '9.5px ui-monospace, monospace';
      g.textAlign = 'center';
      g.fillText(k === 0 ? 'L' : k === N - 1 ? 'P' : String(k + 1), x, cell + 11);
    });
  };
  let lastKey = '';
  const update = () => {
    const now = model.clock();
    setDate(model.dateText());
    setTime(now);
    const l = line.hoursOf(0);
    const pa = line.hoursOf(N - 1);
    setClose(`${model.clock(l.close)} Lille · ${model.clock(pa.close)} Paris`);
    const key = line.towers.map((t) => `${t.sem.display.reg}${t.sem.display.a}${t.sem.display.b}${t.sem.moving ? 1 : 0}${t.fog ? 1 : 0}`).join('') + scope.scope().at + now.slice(0, 4);
    if (key !== lastKey) {
      lastKey = key;
      draw();
      const s = scope.scope();
      const t = line.towers[s.at];
      waiting.textContent = `${t.name}: ${t.waitingFor === 'working the manipulator' && !t.sem.moving ? 'watching' : t.waitingFor === 'nothing to do' ? 'watching' : `waiting for ${t.waitingFor}`.replace('waiting for working the manipulator', 'working the manipulator').replace('waiting for night', 'night').replace('waiting for fog', 'fog')}`;
    }
  };
  refresh();
  update();
  return { update, refresh, dispose: () => p.remove() };
}

export function buildParisPanel(hud: Hud, model: OpticalTelegraphModel) {
  const p = hud.panel({ title: 'Paris · the director’s desk', corner: 'tr', className: 'a1-panel' });
  const setSignals = hud.readout(p, 'Signals read');
  const setPhase = hud.readout(p, 'Now');
  const written = h('div', { class: 'a1-written mono' });
  p.append(written);
  const update = (courierEta: string | null) => {
    const d = model.current;
    const reached = d ? d.signals.filter((s) => s.reachedParisAt !== null).length : 0;
    setSignals(d ? `${reached} of ${d.signals.length}` : '—');
    const ph = model.phase;
    setPhase(
      ph === 'with the courier' && courierEta
        ? `the courier is on his way (${courierEta} to go)`
        : ph === 'delivered'
          ? 'delivered to the door'
          : ph === 'writing out'
            ? 'writing it out fair'
            : ph === 'decoding'
              ? 'reading the book'
              : ph === 'sending' || ph === 'encoding'
                ? 'watching the tower'
                : 'waiting',
    );
    const text = model.parisCopy;
    if (written.textContent !== (text || '…')) written.textContent = text || '…';
  };
  update(null);
  return { update, dispose: () => p.remove() };
}

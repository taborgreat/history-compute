/**
 * B3's Code lens: a Strowger exchange is not programmed, it is wired. How it
 * is configured: the bank (the number IS the place: the tens digit is the
 * level, the units digit the contact), the timing that tells one digit from
 * the next, and the trains the switches have counted on this run.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { SWITCH_RELAYS } from '../../parts/selector/circuits';
import { StrowgerSwitch } from '../../parts/selector/model';
import { section } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { BUSY_LINE, FRIEND } from './common';
import type { ExchangeModel } from './model';
import './b3.css';

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: ExchangeModel): () => void {
  const ex = model.ex;
  const v = model.version;
  const friendLocal = FRIEND[v].slice(-2);
  const wrap = h('div', { class: 'b3-code' });
  el.append(wrap);

  // ---- the bank: the numbering is the wiring ---------------------------------------------------------------------
  const bank = h('div', { class: 'b3-bank' });
  const cells = new Map<string, HTMLElement>();
  bank.append(h('span', { class: 'h' }, ''));
  for (let c = 1; c <= 10; c++) bank.append(h('span', { class: 'h' }, `${c % 10}`));
  for (let l = 1; l <= 10; l++) {
    bank.append(h('span', { class: 'h' }, `level ${l}`));
    for (let c = 1; c <= 10; c++) {
      const n = StrowgerSwitch.digits(l, c);
      const cell = h('span', { class: n === friendLocal ? 'friend' : n === BUSY_LINE && v !== 'v1' ? 'busy' : '', title: `level ${l}, contact ${c}: ${n === friendLocal ? 'your friend' : n === BUSY_LINE && v !== 'v1' ? 'in use' : 'a subscriber'}` }, n);
      cells.set(`${l},${c}`, cell);
      bank.append(cell);
    }
  }
  const bankText =
    v === 'v3'
      ? `A 1,000-line exchange: your first selector’s first digit picks a level (a hundred); on level 2 it hunts across three trunks to the connectors of the 200s; the connector’s bank is the hundred lines 200–299, here as 00–99 (your friend is ${FRIEND.v3}).`
      : 'A 100-line exchange: your switch’s bank. The tens digit lifts the wipers to a level, the units digit turns them to a contact: the number is the place. Digit 0 is ten pulses (level 10, contact 10).';
  const left = section('The bank (the numbering is the wiring)', h('p', null, bankText), bank);

  // ---- timing -----------------------------------------------------------------------------------------------------------
  const dial = ex.dial;
  const timing = section(
    'How it tells one digit from the next',
    v === 'v1'
      ? h('p', null, 'It doesn’t have to: each digit place has its own button and its own wire to its own magnet (tens to the vertical magnet, units to the rotary). That is why La Porte needed five wires to every telephone.')
      : h(
          'div',
          null,
          h('p', null, `The dial: ${dial!.spec.pps} pulses a second, ${Math.round(dial!.spec.breakRatio * 100)} % break (each break ${formatDuration((1e6 / dial!.spec.pps) * dial!.spec.breakRatio)}, each make ${formatDuration((1e6 / dial!.spec.pps) * (1 - dial!.spec.breakRatio))}), and ${dial!.spec.lostSteps} step of lost motion after the last pulse.`),
          h('p', null, `The hold relay B (slow to release, about ${Math.round(holdOver(SWITCH_RELAYS.hold.tau, 0.096, SWITCH_RELAYS.hold.dropOut) / 1000)} ms) holds through every break; a break longer than that is hanging up.`),
          h('p', null, `The series relay C, in series with the vertical magnet, holds through the makes of a train and falls back about ${Math.round(holdOver(SWITCH_RELAYS.series.tau, 0.9, SWITCH_RELAYS.series.dropOut) / 1000)} ms after the last pulse: that pause, and nothing else, ends a digit. A new train that starts before C is back runs into the last one.`),
        ),
  );
  const trains = h('div', { class: 'b3-trains' });
  const right = section('Trains the switches counted (this run)', trains);
  wrap.append(h('div', { class: 'b3-cols' }, left, h('div', null, timing, right)));

  let lastKey = '';
  let lastHere: HTMLElement | null = null;
  const refresh = () => {
    const c = model.yourConnector();
    const sw = c?.sw ?? (v === 'v1' ? ex.direct : null);
    const w = sw?.wipers() ?? null;
    const key = `${w?.level},${w?.contact}|${model.trains.length}|${model.sentDigits.length}`;
    if (key === lastKey) return;
    lastKey = key;
    lastHere?.classList.remove('here');
    lastHere = w ? (cells.get(`${w.level},${w.contact}`) ?? null) : null;
    lastHere?.classList.add('here');
    clear(trains);
    const recent = model.trains.slice(-12);
    if (!recent.length) trains.append(h('div', { class: 'dim' }, v === 'v1' ? 'Push buttons send no trains: each press steps its magnet.' : 'Nothing dialled yet.'));
    for (const t of recent) {
      const sent = t.sent.map((id) => model.sentDigits.find((d) => d.id === id)).filter((d) => !!d);
      const meant = sent.map((d) => (d!.digit === null ? `${d!.pulses} taps` : String(d!.digit))).join(' + ');
      trains.append(h('div', { class: t.sent.length > 1 ? 'merged' : '' }, `${t.switch}: ${t.steps} ${t.motion === 'vertical' ? 'up' : 'round'}${meant ? ` ← you sent ${meant}` : ''}${t.sent.length > 1 ? ' (run together)' : ''}`));
    }
  };
  refresh();
  const off = model.changed.on(refresh);
  return () => off();
}

/** The time from a steady drive to drop-out, for a magnet with time constant tau (µs): tau · ln(I / dropOut). */
function holdOver(tau: number, amps: number, dropOut: number): number {
  return tau * Math.log(amps / dropOut);
}

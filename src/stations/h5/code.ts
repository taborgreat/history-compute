/**
 * H5's Code lens: a modem isn't programmed, so this is how the call is set
 * up: the line's noise, the Bell 103's tone pairs, the character framing at
 * 300 baud, the number and the handshake, and what each modem hears now.
 */
import { section, segmented } from '../../ui/controls';
import { h } from '../../ui/dom';
import { ANSWER_SILENCE_US, BELL_103, CARRIER_OFF_US, CARRIER_ON_US, LINE_NOISE, MODEM_BLOCK_US } from '../../parts/modem';
import { BAUD, COMPUTER_NUMBER_SHOWN, type H5Model, type NoiseLevel } from './model';
import './h5.css';

export function mountConfig(el: HTMLElement, model: H5Model): { update(): void; dispose(): void } {
  const noise = segmented<NoiseLevel>({
    label: 'The line tonight',
    value: model.noise,
    options: (Object.keys(LINE_NOISE) as NoiseLevel[]).map((k) => ({ value: k, label: k === 'storm' ? 'thunderstorm' : k, title: describe(k) })),
    hint: 'hiss, clicks from old switches, moments when the line drops out',
    onChange: (v) => model.setNoise(v),
  });
  const tones = h(
    'table',
    { class: 'h5-table' },
    h('tr', null, h('th', null, ''), h('th', null, 'space (0)'), h('th', null, 'mark (1)')),
    h('tr', null, h('td', null, 'Your coupler (originate) sends'), h('td', { class: 'mono' }, `${BELL_103.originate.space} Hz`), h('td', { class: 'mono' }, `${BELL_103.originate.mark} Hz`)),
    h('tr', null, h('td', null, 'The computer’s data set (answer) sends'), h('td', { class: 'mono' }, `${BELL_103.answer.space} Hz`), h('td', { class: 'mono' }, `${BELL_103.answer.mark} Hz`)),
  );
  const framing = h(
    'table',
    { class: 'h5-table' },
    row('Speed', `${BAUD} baud: a unit every ${(1000 / BAUD).toFixed(2)} ms`),
    row('A character', 'start (space) · eight data units, low bit first · stop (mark): ten units, 33.3 ms'),
    row('So', '30 characters a second at most'),
    row('The modem', 'follows the line’s level whatever the speed: it knows nothing of characters'),
  );
  const call = h(
    'table',
    { class: 'h5-table' },
    row('The computer centre', `${COMPUTER_NUMBER_SHOWN} (made up)`),
    row('Dial tone', '350 + 440 Hz'),
    row('Ringing tone', '440 + 480 Hz, 2 s on, 4 s off'),
    row('The answer', `the data set waits ${ANSWER_SILENCE_US / 1e6} s, then whistles: ${BELL_103.answerTone} Hz, its mark`),
    row('The handshake', `a modem believes a carrier after ${CARRIER_ON_US / 1000} ms; gives it up after ${CARRIER_OFF_US / 1000} ms without one`),
    row('The bench computes', `the line as sound, 8,000 samples a second, ${MODEM_BLOCK_US / 1000} ms at a time`),
  );
  const live = h('div', { class: 'h5-cols' });
  const counts = h('div');
  const render = () => {
    const card = (title: string, c: Record<string, string | number | boolean>) => h('div', null, h('b', null, title), h('table', { class: 'h5-table' }, ...Object.entries(c).map(([k, v]) => row(k, String(v)))));
    live.replaceChildren(card('Your coupler’s modem', model.line.originate.stateCard()), card('The computer’s data set', model.line.answer.stateCard()));
    const s = model.stats();
    counts.replaceChildren(
      h(
        'table',
        { class: 'h5-table' },
        row('Handset', model.handset === 'cradle' ? 'on its cradle' : model.handset === 'ear' ? 'at your ear' : 'in the coupler'),
        row('The call', `${model.stage}${model.dialled ? ` (dialled ${model.dialled})` : ''}`),
        row('Characters typed', String(s.typed)),
        row('Garbled on the way / coming back', `${s.garbledOut} / ${s.garbledEcho}`),
        row('Clicks / drop-outs on the line', `${s.clicks} / ${s.dropouts}`),
        row('Messages at the computer', String(s.messages)),
      ),
    );
  };
  render();
  el.append(
    h(
      'div',
      { class: 'h5-code' },
      h(
        'div',
        { class: 'h5-cols' },
        h('div', null, section('The line', noise.el), section('The Bell 103’s tones', tones), section('Start-stop at 300 baud', framing)),
        h('div', null, section('The call', call), section('Now', counts), section('What each modem hears', live)),
      ),
    ),
  );
  let at = 0;
  return {
    update() {
      const now = performance.now();
      if (now - at < 250) return;
      at = now;
      render();
      noise.set(model.noise);
    },
    dispose() {},
  };
}

function describe(k: NoiseLevel): string {
  const n = LINE_NOISE[k];
  return `${n.label}: hiss ${n.snrDb} dB below the tone, ${n.clicksPerSecond} clicks a second, ${n.dropoutsPerMinute} drop-outs a minute`;
}

function row(k: string, v: string): HTMLElement {
  return h('tr', null, h('td', null, k), h('td', null, v));
}

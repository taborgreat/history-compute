/**
 * B2's Code lens: the switchboard is not programmable; this is how the
 * exchange is set up (who works the board, the other subscribers, the
 * operator's habit of listening in), the directory, and the board's state.
 */
import type { ViewContext } from '../../contracts/station';
import { FEED_OHMS, LINE_LAMP, SUPERVISORY_LAMP, SUPERVISORY_RELAY } from '../../parts/switchboard/model';
import { h } from '../../ui/dom';
import { section, segmented, toggle } from '../../ui/controls';
import { SUBSCRIBERS } from './common';
import type { ExchangeModel } from './model';
import './b2.css';

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: ExchangeModel): () => void {
  const cfg = model.config;
  const live = h('div', { class: 'b2-live' });
  const who = section(
    'Who works the board',
    segmented<'auto' | 'you'>({
      label: 'Operator',
      value: cfg.operator,
      options: [
        { value: 'auto', label: 'the operator', title: 'She answers lamps, asks for the number, rings and takes the cords down' },
        { value: 'you', label: 'you', title: 'Drag the plugs, throw the listening key, hold the ringing key' },
      ],
      hint: 'In her seat: a lamp lights; put the rear (answering) plug of a free cord into that jack and throw its listening key; the caller asks for a number; put the front (calling) plug into that jack and hold the ringing key; when both lamps of the cord light, both have hung up: take the plugs out.',
      onChange: (v) => model.configure({ operator: v }),
    }).el,
    toggle({
      label: 'Other subscribers call too',
      value: cfg.traffic,
      hint: 'The grocer calls the mill, and later the doctor calls the depot: the operator is busy with them too.',
      onChange: (v) => model.configure({ traffic: v }),
    }).el,
    toggle({
      label: 'The operator listens in now and then',
      value: cfg.listensIn,
      hint: 'She stays on the line until the called party answers either way; with this on she also comes back on for a few seconds later in the call, as any operator could.',
      onChange: (v) => model.configure({ listensIn: v }),
    }).el,
  );
  const dir = section(
    'The directory',
    h(
      'div',
      { class: 'b2-dir' },
      SUBSCRIBERS.map((s) => h('span', null, h('b', null, s.number), ` ${s.label} · ${s.ohms} Ω of line`)),
    ),
  );
  const figures = section(
    'The board',
    h(
      'p',
      null,
      `Common battery 24 V. Each cord: a supervisory relay of ${SUPERVISORY_RELAY.ohms} Ω with ${SUPERVISORY_RELAY.shunt} Ω across it, ${FEED_OHMS} Ω of repeating coil to each side, a ${SUPERVISORY_LAMP.ohms} Ω lamp with ${SUPERVISORY_LAMP.series} Ω in series that a ${SUPERVISORY_LAMP.dim} Ω shunt darkens. Line lamps ${LINE_LAMP.ohms} Ω (0.1 A at 24 V). Ringing machine 80 V at 16⅔ Hz.`,
    ),
  );
  const refresh = () => {
    const b = model.board;
    live.replaceChildren(
      h('div', null, h('b', null, 'Line lamps lit: '), b.lines.filter((l) => b.lineLampLit(l.index)).map((l) => l.number).join(', ') || 'none'),
      ...b.pairs.map((p) =>
        h(
          'div',
          null,
          h('b', null, `Cord ${p.index + 1}: `),
          `${b.jackName(p.answer.jack)} ↔ ${b.jackName(p.call.jack)}`,
          p.listening ? ' · operator on' : '',
          p.ringing ? ' · ringing' : '',
          p.answer.jack !== null ? ` · answering lamp ${b.supervisoryLit(p.index, 'answer') ? 'lit' : 'dark'}` : '',
          p.call.jack !== null ? ` · calling lamp ${b.supervisoryLit(p.index, 'call') ? 'lit' : 'dark'}` : '',
        ),
      ),
      h('div', null, h('b', null, 'The operator: '), model.config.operator === 'auto' ? model.operator.doing : 'you'),
      h('div', null, h('b', null, 'She heard of your message: '), model.stats.operatorHeard.length ? `“${model.stats.operatorHeard.join(' ')}”` : 'nothing yet'),
    );
  };
  refresh();
  const off = model.changed.on(refresh);
  const offBoard = model.board.changed.on(refresh);
  el.append(h('div', { class: 'b2-code' }, h('div', { class: 'b2-cols' }, h('div', null, who, figures), h('div', null, section('At the board now', live), dir))));
  return () => {
    off();
    offBoard();
  };
}

/**
 * H6's Code lens: UUCP is set up, not programmed. This is its setup: L.sys
 * (who calls whom, at what hour), the line, a letter to mail and a post to
 * make, and what sits in each spool, mailbox and news directory now.
 */
import { formatTimeOfDay } from '../../core/time';
import { section, segmented, select } from '../../ui/controls';
import { h } from '../../ui/dom';
import { FRIEND_PATH, MACHINES, type H6Model } from './model';
import './h6.css';

const HOURS: number[] = [];
for (let x = 18; x < 18 + 24; x += 0.5) HOURS.push(x % 24);

export function mountConfig(el: HTMLElement, model: H6Model): { update(): void; dispose(): void } {
  const lsys = h('div', { class: 'h6-lsys' });
  for (const s of model.schedule) {
    const sel = select<string>({
      label: `${s.from} calls ${s.to} at`,
      value: String(s.hour),
      options: HOURS.map((x) => ({ value: String(x), label: formatTimeOfDay(x) })),
      onChange: (v) => model.setCallHour(s.from, s.to, Number(v)),
    });
    lsys.append(h('div', { class: 'h6-row' }, sel.el, h('button', { class: 'btn small', title: 'Call now, whatever the hour (and the rate)', onclick: () => model.callNow(s.from, s.to) }, 'Call now')));
  }
  const noise = segmented<string>({
    label: 'The telephone lines',
    value: model.noise,
    options: [
      { value: 'quiet', label: 'quiet' },
      { value: 'ordinary', label: 'ordinary' },
      { value: 'crackly', label: 'crackly' },
    ],
    hint: 'noise garbles packets: the g protocol rejects them and they go again',
    onChange: (v) => model.setNoise(v as 'quiet' | 'ordinary' | 'crackly'),
  });
  const addr = h('input', { class: 'h6-input mono', value: FRIEND_PATH, title: 'the whole path: each machine, then the user' }) as HTMLInputElement;
  const body = h('textarea', { class: 'h6-input', rows: 3 }, 'A letter of your own.') as HTMLTextAreaElement;
  const result = h('div', { class: 'h6-dim' });
  const mail = h('div', null,
    h('div', { class: 'h6-row' }, h('button', { class: 'btn small primary', onclick: () => model.adapter.carry?.() }, 'Mail your message to ' + FRIEND_PATH)),
    h('label', { class: 'h6-dim' }, 'Or another letter, to any path:'),
    addr,
    body,
    h('div', { class: 'h6-row' }, h('button', { class: 'btn small', onclick: () => (result.textContent = `mail ${addr.value}: ${model.writeLetter(addr.value, body.value)}`) }, 'mail'), result),
  );
  const title = h('input', { class: 'h6-input', value: 'Is anyone out there?' }) as HTMLInputElement;
  const post = h('div', null, title, h('div', { class: 'h6-row' }, h('button', { class: 'btn small', onclick: () => model.post(title.value, 'Posted from alder.') }, 'Post to net.general')));
  const live = h('div', { class: 'h6-cols4' });
  const callsBox = h('div');
  const render = () => {
    live.replaceChildren(
      ...MACHINES.map((spec) => {
        const m = model.machine(spec.name);
        const boxes = [...m.sys.mailboxes.entries()].map(([u, b]) => `${u}: ${b.length}`).join(', ') || 'empty';
        return h(
          'div',
          null,
          h('b', null, `${m.name} (${m.user})`),
          h('div', { class: 'h6-dim' }, m.place),
          h('div', { class: 'h6-sub' }, 'spool'),
          h('ul', { class: 'h6-list mono' }, ...(m.sys.spool.length ? m.sys.spool.map((j) => h('li', null, `${j.data.name} → ${j.to}: ${j.summary}`)) : [h('li', null, 'empty')])),
          h('div', { class: 'h6-sub' }, `mailboxes: ${boxes}`),
          h('div', { class: 'h6-sub' }, `news: ${m.sys.news.length} article${m.sys.news.length === 1 ? '' : 's'}`),
        );
      }),
    );
    const recent = model.calls.slice(-8).reverse();
    callsBox.replaceChildren(
      h(
        'table',
        { class: 'h6-table' },
        h('tr', null, ...['', 'Call', 'Minutes', 'Rate', 'Jobs out / in', 'Result'].map((x) => h('th', null, x))),
        ...recent.map((c) =>
          h(
            'tr',
            null,
            h('td', { class: 'mono' }, new Date(Date.UTC(1979, 10, 19, 21) + c.startedAt / 1000).toUTCString().slice(0, 22)),
            h('td', null, `${c.from} → ${c.to}`),
            h('td', null, c.endedAt === null ? '…' : String(c.minutes)),
            h('td', null, c.rate),
            h('td', null, `${c.out} / ${c.in}`),
            h('td', null, c.ok === null ? 'on the line' : c.ok ? 'done' : `failed: ${c.why}`),
          ),
        ),
      ),
    );
  };
  render();
  const off = model.changed.on(() => (dirty = true));
  let dirty = false;
  el.append(
    h(
      'div',
      { class: 'h6-code' },
      h(
        'div',
        { class: 'h6-cols' },
        h('div', null, section('L.sys: who calls whom, and when', lsys, noise.el), section('Mail', mail), section('News', post)),
        h('div', null, section('The last calls', callsBox), section('1971: mail with @', h('div', { class: 'h6-row' }, h('button', { class: 'btn small', onclick: () => model.arpanet.send('QWERTYUIOP') }, 'YOU@BBN-TENEXA mails FRIEND@BBN-TENEXB')))),
      ),
      section('Each machine now', live),
    ),
  );
  let at = 0;
  return {
    update() {
      const now = performance.now();
      if (!dirty || now - at < 300) return;
      at = now;
      dirty = false;
      render();
    },
    dispose() {
      off();
    },
  };
}

/**
 * The message, shown: a compact chip for the header and a full panel for the
 * Bench's Message tab. Owned by the lead.
 */
import { STEPS, type Doer, type Message, type Step } from '../contracts/thread';
import { h, clear } from '../ui/dom';
import { chars, stepIndex, type ThreadStore } from './store';

const STEP_HINT: Record<Step, string> = {
  write: 'someone writes it',
  encode: 'it is turned into the code',
  send: 'it goes out',
  carry: 'something carries it',
  route: 'someone or something picks the way',
  hold: 'it waits somewhere',
  deliver: 'it reaches the person',
  decode: 'the code is turned back into words',
  understand: 'the person reads it',
  reply: 'they answer',
};

/** The ten steps as a strip. `does` marks which steps this machine, a person, or nobody does here. */
export function stepStrip(current: Step | null, does?: Record<Step, Doer>): HTMLElement {
  const ci = current ? stepIndex(current) : -1;
  return h(
    'ol',
    { class: 'step-strip' },
    STEPS.map((s, i) =>
      h(
        'li',
        {
          class: ['step', i <= ci ? 'reached' : '', i === ci ? 'current' : '', does ? 'does-' + does[s] : ''].join(' '),
          title: `${s}: ${STEP_HINT[s]}${does ? ` (here: ${does[s] === 'none' ? 'not part of this machine' : 'done by ' + (does[s] === 'machine' ? 'the machine' : 'a person')})` : ''}`,
        },
        h('span', { class: 'step-name' }, s),
        does && does[s] !== 'none' ? h('span', { class: 'step-doer' }, does[s] === 'machine' ? '⚙' : '☺') : null,
      ),
    ),
  );
}

function textWithProgress(m: Message): HTMLElement {
  const cs = chars(m.text);
  return h(
    'div',
    { class: 'msg-text' },
    h('span', { class: 'msg-sent' }, cs.slice(0, m.sent).join('')),
    h('span', { class: 'msg-unsent' }, cs.slice(m.sent).join('')),
  );
}

export function personLabel(thread: ThreadStore, id: string): string {
  const p = thread.person(id);
  return p ? `${p.name}${p.place ? ', ' + p.place : ''}` : id;
}

/** Full panel: people, text (sent part highlighted), what arrived, the steps, the trail, and buttons. */
export function messagePanel(thread: ThreadStore, opts: { does?: () => Record<Step, Doer> | undefined; code?: () => string | undefined } = {}): {
  el: HTMLElement;
  dispose(): void;
} {
  const el = h('div', { class: 'message-panel' });
  let editing = false;

  const render = () => {
    if (editing) return;
    clear(el);
    const m = thread.current;
    if (!m) {
      el.append(h('p', null, 'No message yet.'), h('button', { class: 'btn primary', onclick: () => thread.clear() }, 'Write one'));
      return;
    }
    const does = opts.does?.();
    const code = opts.code?.();
    const parts: (HTMLElement | null)[] = [
      h(
        'div',
        { class: 'msg-head' },
        h('span', { class: 'msg-from' }, personLabel(thread, m.from)),
        h('span', { class: 'msg-arrow' }, ' → '),
        h('span', { class: 'msg-to' }, personLabel(thread, m.to)),
        m.replyTo ? h('span', { class: 'msg-reply-tag' }, 'reply') : null,
      ),
      textWithProgress(m),
      h('div', { class: 'msg-meta' }, `${m.sent} of ${chars(m.text).length} characters sent`, code ? ` · code here: ${code}` : ''),
      m.received
        ? h('div', { class: 'msg-received' }, h('span', { class: 'label' }, 'Arrived so far: '), h('span', { class: 'mono' }, m.received))
        : null,
      stepStrip(m.step, does),
      h(
        'div',
        { class: 'msg-actions' },
        // once it has arrived and been read, the recipient can answer: the reply is carried back
        m.step === 'understand' ? h('button', { class: 'btn primary', onclick: () => startEdit('reply'), title: `Write ${personLabel(thread, m.to)}'s answer` }, 'Reply') : null,
        h('button', { class: 'btn', onclick: () => startEdit('new'), title: 'Write a new message' }, m.sent === 0 ? 'Edit' : 'Write new'),
        h('button', { class: 'btn', onclick: () => thread.clear(), title: 'Start a fresh message' }, 'Clear'),
      ),
      trailList(m),
    ];
    for (const p of parts) if (p) el.append(p);
  };

  const startEdit = (kind: 'new' | 'reply' = 'new') => {
    const m = thread.current;
    editing = true;
    clear(el);
    const ta = h('textarea', { class: 'msg-edit', rows: 3 }) as HTMLTextAreaElement;
    ta.value = kind === 'new' && m && m.sent === 0 ? m.text : '';
    const done = (keep: boolean) => {
      editing = false;
      const text = ta.value.trim();
      if (keep && text) {
        if (kind === 'reply' && m) thread.replyTo(m.id, text);
        else thread.edit(text);
      }
      render();
    };
    el.append(
      h('label', { class: 'label' }, kind === 'reply' && m ? `${personLabel(thread, m.to)} answers` : 'Your message'),
      ta,
      h(
        'div',
        { class: 'msg-actions' },
        h('button', { class: 'btn primary', onclick: () => done(true) }, 'Done'),
        h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
      ),
    );
    ta.focus();
  };

  render();
  const off = thread.onChange(render);
  return { el, dispose: off };
}

function trailList(m: Message): HTMLElement {
  return h(
    'details',
    { class: 'msg-trail' },
    h('summary', null, `Trail: ${m.trail.length} step${m.trail.length === 1 ? '' : 's'} so far`),
    h(
      'ol',
      null,
      m.trail.map((t) =>
        h(
          'li',
          null,
          h('span', { class: 'trail-step' }, t.step),
          h('span', { class: 'trail-where' }, ` at ${t.station.toUpperCase()}${t.version ? ' ' + t.version : ''}`),
          h('span', { class: 'trail-who' }, ` · ${t.by === 'person' ? '☺' : '⚙'} ${t.who}`),
          t.form ? h('div', { class: 'trail-form mono' }, t.form.length > 240 ? t.form.slice(0, 240) + '…' : t.form) : null,
        ),
      ),
    ),
  );
}

/** Compact header chip; clicking toggles a popover with the full panel. */
export function messageChip(thread: ThreadStore): { el: HTMLElement; dispose(): void } {
  const label = h('span', { class: 'chip-text' });
  const step = h('span', { class: 'chip-step' });
  const chip = h('button', { class: 'msg-chip', title: 'Your message travels with you' }, h('span', { class: 'chip-icon' }, '✉'), label, step);
  const wrap = h('div', { class: 'msg-chip-wrap' }, chip);
  let pop: { el: HTMLElement; dispose(): void } | null = null;
  const render = () => {
    const m = thread.current;
    const t = m?.text ?? '';
    label.textContent = t.length > 28 ? t.slice(0, 27) + '…' : t || 'Write a message';
    step.textContent = m ? m.step : '';
  };
  const close = () => {
    pop?.dispose();
    pop?.el.parentElement?.remove();
    pop = null;
  };
  chip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pop) return close();
    pop = messagePanel(thread);
    wrap.append(h('div', { class: 'msg-popover', onclick: (ev: Event) => ev.stopPropagation() }, pop.el));
  });
  const outside = () => close();
  document.addEventListener('click', outside);
  render();
  const off = thread.onChange(render);
  return {
    el: wrap,
    dispose: () => {
      off();
      close();
      document.removeEventListener('click', outside);
    },
  };
}

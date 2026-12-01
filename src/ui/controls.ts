/**
 * Shared controls for Code lenses and HUD panels, so every Bench's settings and
 * editors look and behave the same. Owned by the lead; use these instead of
 * building your own sliders, editors or grids.
 *
 *   const s = section('The line');
 *   s.append(slider({ label: 'Length', min: 1, max: 200, value: 40, unit: 'miles', onInput: (v) => model.setMiles(v) }).el);
 *   s.append(select({ label: 'Code', value: 'american', options: [{ value: 'american', label: 'American Morse' }], onChange }).el);
 *   const ed = codeEditor({ value: source, onChange: (t) => assemble(t) });  ed.highlight(3); ed.mark(5, 'undefined label');
 *   const grid = bitGrid({ rows: 8, cols: 16, get: (r, c) => card[r][c], onToggle: (r, c) => punch(r, c) });
 */
import { h, clear } from './dom';

export interface Control<T> {
  el: HTMLElement;
  /** Set the shown value without firing callbacks. */
  set(v: T): void;
}

/** A titled group of controls. */
export function section(title: string, ...children: (Node | null | undefined)[]): HTMLElement {
  const el = h('section', { class: 'ctl-section' }, h('h4', { class: 'ctl-title' }, title));
  for (const c of children) if (c) el.append(c);
  return el;
}

/** A label beside a control, with an optional hint underneath. */
export function field(label: string, control: Node, hint?: string): HTMLElement {
  return h('label', { class: 'ctl-field' }, h('span', { class: 'ctl-label' }, label), control, hint ? h('span', { class: 'ctl-hint' }, hint) : null);
}

export function slider(o: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  hint?: string;
  format?: (v: number) => string;
  onInput: (v: number) => void;
}): Control<number> {
  const fmt = o.format ?? ((v: number) => `${+v.toFixed(3)}${o.unit ? ' ' + o.unit : ''}`);
  const out = h('output', { class: 'ctl-out mono' }, fmt(o.value));
  const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step ?? 1, class: 'ctl-range' }) as HTMLInputElement;
  input.value = String(o.value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = fmt(v);
    o.onInput(v);
  });
  const el = field(o.label, h('span', { class: 'ctl-row' }, input, out), o.hint);
  return {
    el,
    set(v) {
      input.value = String(v);
      out.textContent = fmt(v);
    },
  };
}

export function select<T extends string>(o: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  hint?: string;
  onChange: (v: T) => void;
}): Control<T> {
  const s = h('select', { class: 'ctl-select' }, o.options.map((x) => h('option', { value: x.value }, x.label))) as HTMLSelectElement;
  s.value = o.value;
  s.addEventListener('change', () => o.onChange(s.value as T));
  return { el: field(o.label, s, o.hint), set: (v) => (s.value = v) };
}

export function toggle(o: { label: string; value: boolean; hint?: string; onChange: (v: boolean) => void }): Control<boolean> {
  const input = h('input', { type: 'checkbox', class: 'ctl-toggle' }) as HTMLInputElement;
  input.checked = o.value;
  input.addEventListener('change', () => o.onChange(input.checked));
  return { el: field(o.label, input, o.hint), set: (v) => (input.checked = v) };
}

export function segmented<T extends string>(o: {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  hint?: string;
  onChange: (v: T) => void;
}): Control<T> {
  const group = h('span', { class: 'seg-group' });
  const buttons = o.options.map((x) => {
    const b = h('button', { class: 'seg' + (x.value === o.value ? ' on' : ''), title: x.title ?? '', type: 'button' }, x.label);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      setOn(x.value);
      o.onChange(x.value);
    });
    group.append(b);
    return { b, v: x.value };
  });
  const setOn = (v: T) => buttons.forEach(({ b, v: bv }) => b.classList.toggle('on', bv === v));
  return { el: field(o.label, group, o.hint), set: setOn };
}

export function numberInput(o: { label: string; value: number; min?: number; max?: number; step?: number; unit?: string; hint?: string; onChange: (v: number) => void }): Control<number> {
  const input = h('input', { type: 'number', class: 'ctl-number mono', min: o.min, max: o.max, step: o.step ?? 1 }) as HTMLInputElement;
  input.value = String(o.value);
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (Number.isFinite(v)) o.onChange(v);
  });
  return { el: field(o.label, h('span', { class: 'ctl-row' }, input, o.unit ? h('span', { class: 'dim' }, o.unit) : null), o.hint), set: (v) => (input.value = String(v)) };
}

export interface CodeEditor {
  el: HTMLElement;
  get value(): string;
  set(text: string): void;
  /** Highlight the line the machine is on (1-based), or null to clear. */
  highlight(line: number | null): void;
  /** Mark a line with a message (an assembler error, a breakpoint note); empty clears all marks. */
  mark(line: number, message: string): void;
  clearMarks(): void;
  setReadOnly(ro: boolean): void;
}

/**
 * A plain code editor: monospace, line numbers, the current line highlighted
 * while the machine runs, and marks for errors. For assembly, FORTRAN, C,
 * HTML, PostScript, Lovelace's table. No syntax colouring (the machines had none).
 */
export function codeEditor(o: { value: string; onChange?: (text: string) => void; rows?: number; readOnly?: boolean; placeholder?: string }): CodeEditor {
  const gutter = h('div', { class: 'ed-gutter mono', 'aria-hidden': 'true' });
  const lineBar = h('div', { class: 'ed-line' });
  const ta = h('textarea', { class: 'ed-text mono', spellcheck: false, wrap: 'off', rows: o.rows ?? 14, placeholder: o.placeholder ?? '' }) as HTMLTextAreaElement;
  ta.value = o.value;
  ta.readOnly = !!o.readOnly;
  const marksBox = h('div', { class: 'ed-marks' });
  const wrap = h('div', { class: 'ed-wrap' }, gutter, h('div', { class: 'ed-body' }, lineBar, ta));
  const el = h('div', { class: 'code-editor' }, wrap, marksBox);
  const marks = new Map<number, string>();
  let current: number | null = null;
  const lineH = () => parseFloat(getComputedStyle(ta).lineHeight) || 18;

  const renderGutter = () => {
    const n = ta.value.split('\n').length;
    clear(gutter);
    for (let i = 1; i <= n; i++) gutter.append(h('div', { class: 'ed-num' + (marks.has(i) ? ' marked' : '') + (i === current ? ' current' : ''), title: marks.get(i) ?? '' }, String(i)));
    gutter.scrollTop = ta.scrollTop;
  };
  const renderLine = () => {
    if (current === null) {
      lineBar.style.display = 'none';
      return;
    }
    lineBar.style.display = '';
    lineBar.style.top = `${(current - 1) * lineH() - ta.scrollTop + 6}px`;
    lineBar.style.height = `${lineH()}px`;
  };
  const renderMarks = () => {
    clear(marksBox);
    for (const [line, msg] of [...marks.entries()].sort((a, b) => a[0] - b[0])) marksBox.append(h('div', { class: 'ed-mark' }, h('span', { class: 'mono' }, `line ${line}: `), msg));
  };
  ta.addEventListener('input', () => {
    renderGutter();
    o.onChange?.(ta.value);
  });
  ta.addEventListener('scroll', () => {
    gutter.scrollTop = ta.scrollTop;
    renderLine();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart;
      ta.setRangeText('\t', s, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input'));
    }
  });
  renderGutter();
  renderLine();
  return {
    el,
    get value() {
      return ta.value;
    },
    set(text) {
      ta.value = text;
      renderGutter();
    },
    highlight(line) {
      if (line === current) return;
      current = line;
      renderGutter();
      renderLine();
      if (line !== null) {
        const top = (line - 1) * lineH();
        if (top < ta.scrollTop || top > ta.scrollTop + ta.clientHeight - lineH()) {
          ta.scrollTop = Math.max(0, top - ta.clientHeight / 2);
          // the scroll event comes later (or not at all while the lens is hidden): keep the numbers with the text now
          gutter.scrollTop = ta.scrollTop;
          renderLine();
        }
      }
    },
    mark(line, message) {
      marks.set(line, message);
      renderGutter();
      renderMarks();
    },
    clearMarks() {
      marks.clear();
      renderGutter();
      renderMarks();
    },
    setReadOnly(ro) {
      ta.readOnly = ro;
    },
  };
}

export interface BitGrid {
  el: HTMLElement;
  /** Redraw from `get` (call when the model changes). */
  refresh(): void;
  /** Highlight a row (the card under the needles, the word being read), or null. */
  highlightRow(r: number | null): void;
}

/**
 * A grid of on/off cells you can click: punched cards, loom cards, paper tape,
 * a memory's words, an EPROM's bits, a core plane. Rows and columns can be labelled.
 */
export function bitGrid(o: {
  rows: number;
  cols: number;
  get: (r: number, c: number) => boolean;
  onToggle?: (r: number, c: number) => void;
  rowLabel?: (r: number) => string;
  colLabel?: (c: number) => string;
  /** 'hole' draws punched holes on card stock; 'lamp' draws lit dots; 'bit' draws 1/0 cells. */
  look?: 'hole' | 'lamp' | 'bit';
  cell?: number;
}): BitGrid {
  const size = o.cell ?? 16;
  const look = o.look ?? 'hole';
  const table = h('div', { class: `bit-grid look-${look}`, style: `--cell:${size}px; grid-template-columns: ${o.rowLabel ? 'auto ' : ''}repeat(${o.cols}, var(--cell));` });
  const cells: HTMLElement[][] = [];
  let hi: number | null = null;
  const build = () => {
    clear(table);
    cells.length = 0;
    if (o.colLabel) {
      if (o.rowLabel) table.append(h('span', { class: 'bg-corner' }));
      for (let c = 0; c < o.cols; c++) table.append(h('span', { class: 'bg-col mono' }, o.colLabel(c)));
    }
    for (let r = 0; r < o.rows; r++) {
      if (o.rowLabel) table.append(h('span', { class: 'bg-row mono' }, o.rowLabel(r)));
      const row: HTMLElement[] = [];
      for (let c = 0; c < o.cols; c++) {
        const cell = h('button', { class: 'bg-cell', type: 'button', 'aria-label': `row ${r + 1}, column ${c + 1}` });
        if (o.onToggle) cell.addEventListener('click', () => {
          o.onToggle!(r, c);
          paint(r, c);
        });
        else cell.disabled = true;
        table.append(cell);
        row.push(cell);
      }
      cells.push(row);
    }
  };
  const paint = (r: number, c: number) => {
    const on = o.get(r, c);
    const cell = cells[r][c];
    cell.classList.toggle('on', on);
    if (look === 'bit') cell.textContent = on ? '1' : '0';
  };
  const refresh = () => {
    for (let r = 0; r < o.rows; r++) for (let c = 0; c < o.cols; c++) paint(r, c);
  };
  build();
  refresh();
  return {
    el: table,
    refresh,
    highlightRow(r) {
      if (hi !== null) cells[hi]?.forEach((x) => x.classList.remove('hi'));
      hi = r;
      if (r !== null) cells[r]?.forEach((x) => x.classList.add('hi'));
    },
  };
}

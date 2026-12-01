/**
 * Time controls on every Bench (spec 2.2): pause, step one event, skip to the
 * next event, slow motion, real speed, fast. Owned by the lead.
 */
import type { Sim } from '../core/sim';
import { formatClock, formatTimeOfDay } from '../core/time';
import { h, clear } from '../ui/dom';

export interface TimebarDeps {
  sim(): Sim | null;
  running(): boolean;
  setRunning(r: boolean): void;
  speed(): number;
  setSpeed(s: number): void;
  /** Speed presets (a function when they change with the version). */
  presets: number[] | (() => number[]);
  step(): void;
  skip(): void;
  reset(): void;
}

export function speedLabel(s: number): string {
  if (s >= 86400) return `${+(s / 86400).toFixed(1)} day/s`;
  if (s >= 3600) return `${+(s / 3600).toFixed(1)} h/s`;
  if (s >= 60 && s % 60 === 0) return `${s / 60} min/s`;
  if (s >= 1) return `${s}×`;
  // very slow speeds read better as simulated time per real second
  if (s < 1e-6) return `${+(s * 1e9).toPrecision(3)} ns/s`;
  if (s < 1e-3) return `${+(s * 1e6).toPrecision(3)} µs/s`;
  if (s < 1e-2) return `${+(s * 1e3).toPrecision(3)} ms/s`;
  return `1/${Math.round(1 / s)}×`;
}

export function createTimebar(host: HTMLElement, d: TimebarDeps) {
  const playBtn = h('button', { class: 'tb-btn play', title: 'Run or pause the machine' });
  const stepBtn = h('button', { class: 'tb-btn', title: 'Step: run exactly one event' }, '⏵︎|');
  const skipBtn = h('button', { class: 'tb-btn', title: 'Skip ahead to the next thing that happens' }, '⏭︎');
  const resetBtn = h('button', { class: 'tb-btn', title: 'Start this machine over (the message keeps its place)' }, '⟲');
  const speeds = h('div', { class: 'tb-speeds seg-group' });
  const clock = h('span', { class: 'tb-clock mono', title: 'Simulated time on this Bench' });
  const tod = h('span', { class: 'tb-tod mono', title: 'Time of day' });
  const events = h('span', { class: 'tb-events', title: 'Events run / waiting' });
  const behind = h('span', { class: 'tb-behind', title: 'The machine has more to do than fits in a frame at this speed' }, 'catching up…');
  const bar = h(
    'div',
    { class: 'timebar' },
    h('div', { class: 'tb-group' }, resetBtn, playBtn, stepBtn, skipBtn),
    speeds,
    h('div', { class: 'tb-group tb-readouts' }, clock, tod, events, behind),
  );
  host.append(bar);

  playBtn.addEventListener('click', () => d.setRunning(!d.running()));
  stepBtn.addEventListener('click', () => d.step());
  skipBtn.addEventListener('click', () => d.skip());
  resetBtn.addEventListener('click', () => d.reset());

  const render = () => {
    playBtn.textContent = d.running() ? '⏸︎' : '⏵︎';
    playBtn.classList.toggle('paused', !d.running());
    clear(speeds);
    for (const p of typeof d.presets === 'function' ? d.presets() : d.presets) {
      const b = h('button', { class: 'seg' + (p === d.speed() ? ' on' : ''), title: p < 1 ? 'Slow motion' : p === 1 ? 'Real speed' : 'Fast' }, speedLabel(p));
      b.addEventListener('click', () => d.setSpeed(p));
      speeds.append(b);
    }
  };

  let lastText = '';
  let lastEvents = -1;
  const update = () => {
    const sim = d.sim();
    if (!sim) return;
    // below a millisecond per second, show the microseconds too (Ethernet bits, core cycles)
    let t = formatClock(sim.now);
    if (d.speed() < 1e-2) t += String(Math.floor(sim.now % 1000)).padStart(3, '0') + ' µs';
    if (t !== lastText) {
      lastText = t;
      clock.textContent = t;
      const hod = sim.timeOfDay();
      const date = sim.dateLabel();
      tod.textContent = hod === null ? (date ?? '') : `${date ? date + ' · ' : ''}${formatTimeOfDay(hod)}`;
      tod.style.display = hod === null && !date ? 'none' : '';
    }
    if (sim.eventsRun !== lastEvents) {
      lastEvents = sim.eventsRun;
      events.textContent = `${sim.eventsRun} events`;
    }
  };

  render();
  return {
    render,
    update,
    setBehind(b: boolean) {
      behind.style.visibility = b ? 'visible' : 'hidden';
    },
  };
}

/**
 * M8's bench: a study table in the 1600s.
 *
 *   back:   (v2+) Leibniz's stepped reckoner, its operator at the crank
 *   left:   the writing desk with the letter, the boy at the door, the map of his walk
 *   middle: the Pascaline, someone behind it with the stylus
 *   right:  (v3) the binary sheet beside a page of Leibniz's 1703 memoir
 *
 * Each version keeps what came before and adds one thing, which glows.
 */
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonAction } from '../../contracts/view';
import type { PersonFigureExt } from '../../parts/people';
import { h } from '../../ui/dom';
import { ACCOUNTS, group } from './arith';
import type { M8Model } from './model';
import { buildBinaryView, SHEET } from './view-binary';
import { buildLetterBench } from './view-letters';
import { buildPascalineView, P_SIZE } from './view-pascaline';
import { buildReckonerView, R_SIZE } from './view-reckoner';
import './m8.css';

type V3 = [number, number, number];
const P_AT: V3 = [-0.2, 0, 0.16];
const R_AT: V3 = [0.28, 0, -0.25];
const B_AT: V3 = [0.52, 0, 0.2];
const DESK: V3 = [-0.84, 0, 0.08];
const DOOR: V3 = [-1.02, 0, -0.22];
const MAP: V3 = [-0.58, 0, 0.34];

interface Spot {
  x: number;
  z: number;
  yaw: number;
  seated: boolean;
}

export function buildM8View(ctx: ViewContext, model: M8Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const offs: (() => void)[] = [];
  const p = model.pascaline;
  const r = model.reckoner;
  const b = model.binary;

  // ---- the machines --------------------------------------------------------------------------
  const pv = buildPascalineView(stage, p, { live: true, onDial: (w, d) => p.dial(w, d) });
  pv.group.position.set(...P_AT);
  stage.root.add(pv.group);
  const rv = r ? buildReckonerView(stage, r, { live: true }) : null;
  if (rv) {
    rv.group.position.set(...R_AT);
    stage.root.add(rv.group);
  }
  const bv = b ? buildBinaryView(stage, b) : null;
  if (bv) {
    bv.group.position.set(...B_AT);
    stage.root.add(bv.group);
  }
  const letters = buildLetterBench(ctx, model.post, { desk: DESK, door: DOOR, map: MAP });

  // ---- people ------------------------------------------------------------------------------------
  const SPOTS: Record<string, Spot> = {
    pascaline: { x: P_AT[0], z: P_AT[2] - P_SIZE.z / 2 - 0.125, yaw: 0, seated: true },
    desk: { x: DESK[0], z: DESK[2] - 0.15, yaw: 0, seated: true },
    // beside the main crank, facing the room, so the hand turns in the crank's plane
    reckoner: { x: R_AT[0] + R_SIZE.x / 2 + 0.075, z: R_AT[2] - 0.005, yaw: 0, seated: false },
    binary: { x: B_AT[0], z: B_AT[2] - SHEET.h / 2 - 0.1, yaw: 0, seated: true },
  };
  const home = model.focus === 'pascaline' ? 'pascaline' : model.focus;
  const you = people.figure({ name: 'you', role: 'seated', position: [SPOTS[home].x, 0, SPOTS[home].z] }) as PersonFigureExt;
  you.face(SPOTS[home].yaw, 0);
  you.setSeated(SPOTS[home].seated);
  const clerk = model.focus !== 'pascaline' ? (people.figure({ name: 'a clerk', role: 'seated clerk', position: [SPOTS.pascaline.x, 0, SPOTS.pascaline.z] }) as PersonFigureExt) : null;
  clerk?.setSeated(true);
  let youAt = home;
  let youDoing = '';
  let clerkDoing = '';
  const goTo = (spot: string) => {
    if (spot === youAt) return;
    youAt = spot;
    const s = SPOTS[spot];
    you.setSeated(false);
    const dx = s.x - you.object.position.x;
    const dz = s.z - you.object.position.z;
    you.walkTo(s.x, s.z, Math.hypot(dx, dz) / 0.22 * 1e6);
  };

  // ---- sounds: a click for every sautoir that lands, quiet when the clock runs fast -----------------
  let rate = 1;
  let lastSim = sim.now;
  let lastSound = 0;
  const sound = (name: 'click' | 'tick' | 'thunk' | 'ratchet', volume = 0.35) => {
    const now = performance.now();
    if (rate > 3 || now - lastSound < 18) return;
    lastSound = now;
    audio.play(name, { volume });
  };
  const hookSounds = () => {
    offs.push(p.wheels.carried.on((c) => c.to >= 0 && sound('click', 0.4)));
    offs.push(p.wheels.stepped.on((s) => s.cause === 'input' && sound('tick', 0.18)));
  };
  hookSounds();
  offs.push(p.rebuilt.on(hookSounds));
  if (r) offs.push(r.result.carried.on(() => sound('click', 0.3)));

  // ---- the HUD -----------------------------------------------------------------------------------
  const panel = hud.panel({ title: model.focus === 'pascaline' ? 'The Pascaline' : model.focus === 'reckoner' ? "Leibniz's stepped reckoner" : 'Binary, as Leibniz wrote it (1703)', corner: 'br', className: 'm8-hud' });
  const setDoing = hud.readout(panel, 'Doing', '');
  const setLetter = hud.readout(panel, 'Letter', '');
  let setA: (v: string) => void = () => {};
  let setB: (v: string) => void = () => {};
  let setC: (v: string) => void = () => {};
  const row = (...els: HTMLElement[]) => panel.append(h('div', { class: 'm8-row' }, ...els));
  const input = (value: string, title: string) => h('input', { type: 'text', class: 'm8-input mono', value, title }) as HTMLInputElement;
  const btn = (label: string, fn: () => void, title = '', primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label);
  const num = (el: HTMLInputElement) => Number(el.value.replace(/[\s, ]/g, ''));

  if (model.focus === 'pascaline') {
    setA = hud.readout(panel, 'Windows', '');
    setB = hud.readout(panel, 'Carries', '');
    const n = input('1247', 'A number to dial, figure by figure');
    row(n, btn('Dial it', () => Number.isFinite(num(n)) && num(n) > 0 && p.enterMain(Math.floor(num(n))), 'The operator dials each figure on its wheel, highest first', true));
    row(btn('Next entry', () => model.addEntry(), "Dial the merchant's next entry"), btn('All entries', () => model.addAllEntries(), 'Dial every entry left'));
    row(
      btn('Zero', () => p.zero(), "Pascal's way: every wheel to its top digit, then one more: the carry runs through all"),
      btn('Sums ⇄ complements', () => p.setBar(p.bar === 'sums' ? 'complements' : 'sums'), 'Slide the bar over the other row of windows'),
    );
    row(btn('Send the total', () => model.sendAnswer(), 'Write the total in a letter and send the boy', true));
    panel.append(h('div', { class: 'm8-hint' }, 'Or click a wheel’s rim at a number to dial it yourself; click the bar to slide it. Space: the next entry.'));
  } else if (model.focus === 'reckoner' && r) {
    setA = hud.readout(panel, 'Setting', '');
    setB = hud.readout(panel, 'Result', '');
    setC = hud.readout(panel, 'Pin · pentagons', '');
    const a = input('4738', 'The multiplicand: set on the dials');
    const m = input('365', 'The multiplier: one digit at a time on the multiplier dial');
    row(a, h('span', { class: 'm8-times' }, '×'), m, btn('Multiply', () => Number.isFinite(num(a)) && Number.isFinite(num(m)) && r.multiply(num(a), num(m)), 'Set the dials, then for each digit of the multiplier: the pin, that many turns, a shift', true));
    row(
      btn('Set dials', () => Number.isFinite(num(a)) && r.setNumber(num(a)), 'Turn the eight setting dials to the multiplicand'),
      btn('Turn', () => r.turn(), 'One turn of the main crank (or click the crank)'),
      btn('Shift ◂', () => r.shiftTo(r.carriage + 1), 'Shift the carriage one place to the left'),
      btn('▸', () => r.shiftTo(r.carriage - 1), 'Shift back'),
    );
    row(btn('Finish carries', () => r.finishCarries(), 'Turn any standing pentagon by hand'), btn('Clear', () => r.clear(), 'Set the result wheels to zero'));
    row(btn('Send the answer', () => model.sendAnswer(), 'Write the result in a letter and send the boy', true));
    panel.append(h('div', { class: 'm8-hint' }, 'Click a setting knob to turn it (shift-click back), a hole in the multiplier dial to set the pin, the crank (or space) to turn it, the small crank at the left to shift.'));
  } else if (b) {
    setA = hud.readout(panel, 'Pascaline', '');
    setB = hud.readout(panel, 'Binary', '');
    row(btn('Add the accounts on the Pascaline', () => model.addAllEntries(), 'The clerk dials the twelve entries'));
    row(btn('Work them in binary', () => b.plannedCount === 0 && b.addAll(ACCOUNTS), 'Write each entry in binary by halving, and add them column by column', true));
    row(btn('Send the total', () => model.sendAnswer(), 'In this letter its numbers are written in binary', true));
  }

  // ---- keys: space does the next thing the operator would ---------------------------------------
  stage.keys.on(' ', {
    down: () => {
      if (model.focus === 'pascaline') model.addEntry();
      else if (model.focus === 'reckoner') r?.turn();
      else if (b && b.plannedCount === 0) b.addAll(ACCOUNTS);
    },
  });

  // ---- camera views ----------------------------------------------------------------------------
  const at = (v: V3, y = 0): V3 => [v[0], y, v[2]];
  stage.addView('The bench', { position: [0, 0.62, 0.95], target: [0, 0.04, 0.02] });
  stage.addView('The Pascaline', { position: [P_AT[0], 0.42, P_AT[2] + 0.5], target: [P_AT[0] - 0.02, 0.05, P_AT[2] - 0.03] });
  stage.addView('Wheels and windows', { position: [P_AT[0], 0.27, P_AT[2] + 0.16], target: [P_AT[0], 0.07, P_AT[2] - 0.01] });
  stage.addView('Inside: the sautoirs', { position: [P_AT[0] + 0.05, 0.14, P_AT[2] + 0.24], target: [P_AT[0], 0.05, P_AT[2] - 0.03] });
  if (r) {
    stage.addView('The reckoner', { position: [R_AT[0] + 0.04, 0.52, R_AT[2] + 0.7], target: [R_AT[0], 0.06, R_AT[2] + 0.06] });
    stage.addView('Dial and crank', { position: [R_AT[0] + 0.42, 0.34, R_AT[2] + 0.42], target: [R_AT[0] + 0.28, 0.12, R_AT[2] + 0.08] });
  }
  if (b) stage.addView('The binary sheet', { position: [B_AT[0] + 0.06, 0.44, B_AT[2] + 0.2], target: [B_AT[0] + 0.06, 0, B_AT[2] - 0.01] });
  stage.addView('The letter', { position: [DESK[0] + 0.05, 0.34, DESK[2] + 0.3], target: at(DESK, 0) });
  stage.setView(model.focus === 'pascaline' ? 'The Pascaline' : model.focus === 'reckoner' ? 'The reckoner' : 'The bench', false);

  // ---- Use / Inside ------------------------------------------------------------------------------
  stage.onMode((m) => {
    pv.setInside(m === 'inside');
    rv?.setInside(m === 'inside');
  });

  return {
    frame(dt) {
      rate = dt > 0 ? (sim.now - lastSim) / 1e6 / dt : rate;
      lastSim = sim.now;
      pv.update(dt);
      rv?.update(dt);
      bv?.update();
      letters.frame();

      // where "you" are and what you do
      const act = letters.activity();
      const focusBusy = model.focus === 'pascaline' ? p.busy : model.focus === 'reckoner' ? (r?.busy ?? false) : (b?.busy ?? false);
      const want = act ? 'desk' : model.focus === 'pascaline' ? 'pascaline' : focusBusy || youAt !== 'desk' ? home : youAt;
      goTo(want);
      if (!you.walking) {
        const s = SPOTS[youAt];
        you.setSeated(s.seated);
        you.face(s.yaw, 200_000);
        let doing: PersonAction = 'idle';
        if (youAt === 'desk') doing = act === 'reading' ? 'read' : act === 'writing' ? 'write' : 'idle';
        else if (youAt === 'pascaline') doing = p.stylus && sim.now < p.stylus.liftEnd ? 'write' : p.busy ? 'look' : 'idle';
        else if (youAt === 'reckoner' && r) doing = r.crank.moving ? 'crank' : r.busy ? 'press' : 'idle';
        else if (youAt === 'binary') doing = b?.busy ? 'write' : 'idle';
        if (doing !== youDoing) {
          youDoing = doing;
          if (doing === 'crank' && r) you.do('crank', { drive: () => -r.crank.at() * Math.PI * 2 });
          else you.do(doing);
        }
      } else youDoing = '';
      if (clerk) {
        const doing: PersonAction = p.stylus && sim.now < p.stylus.liftEnd ? 'write' : 'idle';
        if (doing !== clerkDoing) {
          clerkDoing = doing;
          clerk.do(doing);
        }
      }

      // the HUD
      const doingText = model.focus === 'reckoner' ? r?.doing : model.focus === 'binary' ? b?.doing || (p.busy ? `the clerk: ${p.doing}` : '') : p.doing;
      setDoing(act === 'writing' ? 'writing the letter' : act === 'reading' ? 'reading the letter' : doingText || '—');
      setLetter(letters.status());
      if (model.focus === 'pascaline') {
        setA(`${p.windows()}${p.bar === 'complements' ? ' (complements)' : ''}`);
        setB(`${p.stats.carries} by the sautoirs · longest ${p.stats.longestRipple}`);
      } else if (model.focus === 'reckoner' && r) {
        setA(group(r.setting()));
        setB(group(r.value()));
        setC(`${r.pin === null ? 'no pin' : `pin ${r.pin}, ${r.turnsOnPin} turned`} · ${r.result.pending().length} up`);
      } else if (b) {
        setA(`${group(p.wheels.valueBig())} (${model.entered} of ${ACCOUNTS.length} in)`);
        setB(b.total ? `${b.total} = ${group(b.totalValue())}` : '—');
      }
    },
    dispose() {
      for (const o of offs) o();
      pv.dispose();
      rv?.dispose();
      bv?.dispose();
      letters.dispose();
      you.dispose();
      clerk?.dispose();
    },
  };
}


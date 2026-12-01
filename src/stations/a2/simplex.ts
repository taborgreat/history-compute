/**
 * The Morse telegraph, one message at a time (v1, v2). Headless.
 *
 *   Washington                      the line                          Baltimore
 *   battery + ─ key ─────── N miles of wire on poles ───────┐   relay coil ─ earth
 *   battery − ─ earth                                         │   (or the instrument itself, if the relay is out)
 *                                                             │
 *                    local circuit:  local battery ─ relay contact ─ sounder (v2) / register (v1) ─ back
 *
 * Every loop is a real circuit on the solver: the line current falls as the
 * miles add resistance; the relay pulls in only above its threshold; its
 * contact closes a SEPARATE local circuit with its own battery. Repeaters
 * (relays along the line, each with a fresh battery) split a long line into
 * sections.
 */
import { isSpace, morseUnitUs } from '../../codes';
import type { ModelContext } from '../../contracts/station';
import { Circuit, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { numSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { ms } from '../../core/time';
import { createBattery, type CellBattery } from '../../parts/battery/model';
import { createKey, type TelegraphKey } from '../../parts/key/model';
import { createRegister, FOUR_FEET_A_MINUTE, LOCAL_REGISTER, MAIN_LINE_REGISTER, type Register } from '../../parts/register/model';
import { createRelay, TELEGRAPH_RELAY, type Relay } from '../../parts/relay/model';
import { createSounder, LOCAL_SOUNDER, MAIN_LINE_SOUNDER, type Sounder } from '../../parts/sounder/model';
import { createLine, LINE_WIRES, type LineWire, type WireId } from '../../parts/wire/model';
import { TelegramDesk } from './desk';
import { stepTrack } from './wire-steps';
import { AutoOperator, Clerk, Sender } from './operator';
import { buildAdapter, CLERK_FINISH, DELIVER_KM, fmtMa, keyingStats, round1, wordCount, type TelegraphConfig, type TelegraphCommon } from './common';

export interface Section {
  circuit: Circuit;
  battery: CellBattery;
  /** What closes this section: the key (first) or the repeater relay before it. */
  contact: Switch;
  line: LineWire;
}

export interface SimplexNet {
  sections: Section[];
  /** Relays along the line; repeater k sits at the end of section k and works section k + 1. */
  repeaters: Relay[];
  /** The relay at Baltimore and its local circuit (null when the relay is cut out). */
  office: { relay: Relay; circuit: Circuit; battery: CellBattery; contact: Switch } | null;
  /** The receiving instrument: a sounder (v2) or the register (v1). */
  instrument: Sounder | Register;
  /** The circuit the instrument is in (the local circuit, or the last line section). */
  instrumentCircuit: Circuit;
}

export interface SimplexModel extends TelegraphCommon {
  readonly kind: 'simplex';
  readonly key: TelegraphKey;
  readonly net: SimplexNet;
  readonly sender: Sender;
  readonly clerk: Clerk;
  readonly auto: AutoOperator;
  readonly desk: TelegramDesk;
  /** Line current arriving at Baltimore, A (the last section). */
  readonly lineCurrent: ReturnType<typeof numSignal>;
  /** Fires after the network is rebuilt (relay cut in or out, repeaters added). */
  readonly rebuilt: Emitter<void>;
}

/** Wire the line for a configuration. */
function buildNet(ctx: ModelContext, cfg: TelegraphConfig, key: TelegraphKey, version: 'v1' | 'v2', wire: WireId): SimplexNet {
  const { sim } = ctx;
  const n = Math.max(1, Math.round(cfg.repeaters) + 1);
  const sections: Section[] = [];
  const repeaters: Relay[] = [];
  let driver: { contact(c: Circuit, a: number, b: number, kind?: 'NO' | 'NC', name?: string): Switch } = key;
  let office: SimplexNet['office'] = null;
  let instrument!: Sounder | Register;
  let instrumentCircuit!: Circuit;
  const makeInstrument = (c: Circuit, a: number, b: number, local: boolean) => {
    if (version === 'v1') {
      const p = local ? LOCAL_REGISTER : MAIN_LINE_REGISTER;
      return createRegister(sim, { name: 'register', circuit: c, a, b, ...p });
    }
    const p = local ? LOCAL_SOUNDER : MAIN_LINE_SOUNDER;
    return createSounder(sim, { name: 'sounder', circuit: c, a, b, ...p });
  };
  for (let k = 0; k < n; k++) {
    const last = k === n - 1;
    const c = new Circuit(sim, n === 1 ? 'the line' : `line section ${k + 1}`);
    const top = c.node('battery +');
    const sent = c.node('line, near end');
    const far = c.node('line, far end');
    const battery = createBattery(c, top, c.gnd, { cells: cfg.cells, cell: 'grove', name: k === 0 ? 'Washington battery' : `repeater ${k} battery` });
    const contact = driver.contact(c, top, sent, 'NO', k === 0 ? 'key contact' : `repeater ${k} contact`);
    const line = createLine(c, sent, far, { miles: cfg.miles / n, wire, name: n === 1 ? 'line' : `line section ${k + 1}` });
    sections.push({ circuit: c, battery, contact, line });
    if (!last) {
      const r = createRelay(sim, { name: `repeater ${k + 1}`, ...TELEGRAPH_RELAY, windings: [{ circuit: c, a: far, b: c.gnd }] });
      repeaters.push(r);
      driver = r;
      continue;
    }
    if (cfg.relay) {
      const relay = createRelay(sim, { name: 'Baltimore relay', ...TELEGRAPH_RELAY, windings: [{ circuit: c, a: far, b: c.gnd }] });
      const local = new Circuit(sim, 'the local circuit');
      const lp = local.node('local battery +');
      const lq = local.node('after the relay contact');
      const lb = createBattery(local, lp, local.gnd, { cells: 1, cell: 'grove', name: 'local battery' });
      const lc = relay.contact(local, lp, lq, 'NO', 'relay contact');
      instrument = makeInstrument(local, lq, local.gnd, true);
      instrumentCircuit = local;
      office = { relay, circuit: local, battery: lb, contact: lc };
    } else {
      instrument = makeInstrument(c, far, c.gnd, false);
      instrumentCircuit = c;
    }
  }
  return { sections, repeaters, office, instrument, instrumentCircuit };
}

function disposeNet(net: SimplexNet, key: TelegraphKey): void {
  key.contacts.remove(net.sections[0].contact);
  for (const r of net.repeaters) r.dispose();
  net.office?.relay.dispose();
  net.instrument.dispose();
}

export function createSimplex(ctx: ModelContext, version: 'v1' | 'v2', cfg: TelegraphConfig): SimplexModel {
  const { sim, courier, wire, paper } = ctx;
  const wireType: WireId = version === 'v1' ? 'copper-no16' : 'iron-no9';
  const key = createKey(sim, 'Washington key');
  const settings = () => ({ wpm: cfg.wpm, variant: cfg.variant });
  const config = cfg;
  const changed = new Emitter<void>();
  const rebuilt = new Emitter<void>();
  const lineCurrent = numSignal(sim, 'line current at Baltimore', 0);
  const isRegister = version === 'v1';
  const instrumentName = isRegister ? 'register' : 'sounder';

  // ---- Wire lens -----------------------------------------------------------------
  // about a word and a half across the Wire lens at the set speed
  wire.span = Math.round(70 * morseUnitUs(cfg.wpm, cfg.variant));
  const keyTrack = wire.track({ id: 'key', label: 'Key (Washington)', kind: 'digital', high: 'down', low: 'up', color: '#ffb347' });
  const lineTrack = wire.track({ id: 'line', label: 'Line current at Baltimore', kind: 'analog', unit: 'mA', min: 0, max: 20 });
  const relayTrack = wire.track({ id: 'relay', label: 'Relay contact (local circuit)', kind: 'digital', high: 'closed', low: 'open', color: '#6fd3ff' });
  const instTrack = wire.track({
    id: instrumentName,
    label: isRegister ? 'Register (points on the paper)' : 'Sounder (what the clerk hears)',
    kind: 'digital',
    high: isRegister ? 'pressed' : 'click',
    low: isRegister ? 'lifted' : 'clack',
    color: '#7ee081',
  });
  keyTrack.bind(key.down);
  stepTrack(lineTrack, lineCurrent, 1000);

  // ---- the people ------------------------------------------------------------------
  const sender = new Sender(sim, key, courier, settings(), keyTrack);
  const auto = new AutoOperator(sim, key, settings(), 'the operator');
  // by ear the clerk writes a letter about a third of a second after it ends; from the strip, when it reaches his eye
  const clerkLag = () => (isRegister ? Math.round((0.1 / FOUR_FEET_A_MINUTE) * 1e6) : ms(350));
  const clerk = new Clerk(sim, settings(), instTrack, clerkLag(), 'the Baltimore clerk');

  // ---- the network (rebuilt when the relay is cut in or out, or repeaters change) ------------
  let net = buildNet(ctx, cfg, key, version, wireType);
  let netOffs: (() => void)[] = [];
  const attach = () => {
    const lastSection = net.sections[net.sections.length - 1];
    const push = () => lineCurrent.set(lastSection.line.current);
    netOffs.push(lastSection.circuit.solved.on(push));
    push();
    const inst = net.instrument;
    clerk.listen(inst.down);
    netOffs.push(() => clerk.unlisten());
    if (net.office) {
      relayTrack.push(net.office.contact.closed);
      const contact = net.office.contact;
      netOffs.push(net.office.circuit.solved.on(() => relayTrack.push(contact.closed)));
    } else relayTrack.push(false);
    netOffs.push(inst.down.on((c) => instTrack.push(c.value)));
    instTrack.push(inst.down.value);
    lineTrack.def.max = Math.max(1, Math.ceil(workingMilliamps() * 1.4));
  };
  const detach = () => {
    for (const off of netOffs) off();
    netOffs = [];
  };
  /** Line current with the key down, mA (for scaling the Wire lens). */
  const workingMilliamps = () => {
    const s = net.sections[net.sections.length - 1];
    const rLoad = net.office ? net.office.relay.coils[0].ohms : net.instrument.coil.ohms;
    return (1000 * s.battery.volts) / (s.battery.ohms + s.line.ohms + rLoad);
  };
  attach();

  // ---- the shared message ----------------------------------------------------------------
  const desk = new TelegramDesk(sim, courier, sender, clerk, {
    sendWho: 'the key and the Washington battery',
    carryWho: () =>
      `the line${net.repeaters.length ? `, ${net.repeaters.length} repeater${net.repeaters.length > 1 ? 's' : ''}` : ''}${net.office ? ' and the relay' : ''}`,
    carryForm: () => `${fmtMa(lineCurrent.value)} on ${round1(cfg.miles)} miles of ${LINE_WIRES[wireType].name}, earth return`,
    holdBy: isRegister ? 'machine' : 'person',
    holdWho: isRegister ? 'the register' : 'the Baltimore clerk',
    holdForm: () =>
      isRegister ? `dots and dashes embossed on ${((net.instrument as Register).paperAt() * 100).toFixed(0)} cm of paper strip` : 'pencilled on a telegram blank as he hears it',
    finishTime: CLERK_FINISH,
    deliverKm: DELIVER_KM,
  });

  // ---- Paper lens: one row per key event, once the far end has answered it --------------------
  const defineSheet = () =>
    paper.define('Key events', [
      { key: 'key', label: 'Key', hint: 'down: the key closes the line; up: it opens it' },
      { key: 'line', label: 'Line mA', hint: 'current arriving at Baltimore, milliamperes' },
      ...(net.repeaters.length ? [{ key: 'rep', label: 'Repeaters', hint: 'each repeater relay: pulled (P) or released (r)' }] : []),
      { key: 'relay', label: 'Relay', hint: 'the Baltimore relay: pulled in, released, or cut out' },
      { key: 'local', label: 'Local mA', hint: 'current in the local circuit (or in the instrument, with no relay)' },
      { key: 'inst', label: isRegister ? 'Register' : 'Sounder', hint: isRegister ? 'points pressed into the paper, or lifted' : 'lever down (click) or up (clack)' },
      { key: 'heard', label: 'Clerk heard', hint: 'the letter in his ear so far', predict: false },
    ]);
  defineSheet();
  let rowAt: EventHandle | null = null;
  let rowKey: 'down' | 'up' = 'up';
  const writeRow = () => {
    sim.cancel(rowAt);
    rowAt = null;
    const inst = net.instrument;
    const instDown = inst.magnet.side === 'front' && !inst.magnet.flying;
    paper.row({
      key: rowKey,
      line: +(lineCurrent.value * 1000).toFixed(1),
      rep: net.repeaters.map((r) => (r.operated.value ? 'P' : 'r')).join(' '),
      relay: net.office ? (net.office.relay.operated.value ? 'pulled' : 'released') : 'cut out',
      local: +(inst.coil.current * 1000).toFixed(0),
      inst: isRegister ? (instDown ? 'pressed' : 'lifted') : instDown ? 'down' : 'up',
      heard: clerk.ear.pending || clerk.copy.slice(-6),
    });
  };
  const onStroke = (down: boolean) => () => {
    if (rowAt) writeRow();
    rowKey = down ? 'down' : 'up';
    // the far end answers within a few hundredths of a second: read the row then (or at the next key event)
    rowAt = sim.after(ms(40), writeRow, 'paper row');
  };
  key.pressed.on(onStroke(true));
  key.released.on(onStroke(false));

  // ---- configuration ----------------------------------------------------------------------------
  const rebuild = () => {
    detach();
    disposeNet(net, key);
    net = buildNet(ctx, cfg, key, version, wireType);
    attach();
    defineSheet();
    rebuilt.emit();
  };

  const configure = (patch: Partial<TelegraphConfig>) => {
    const before = { ...cfg };
    Object.assign(cfg, patch);
    cfg.wpm = Math.min(25, Math.max(5, Math.round(cfg.wpm)));
    cfg.miles = Math.min(1000, Math.max(1, cfg.miles));
    cfg.cells = Math.min(100, Math.max(1, Math.round(cfg.cells)));
    cfg.repeaters = Math.min(3, Math.max(0, Math.round(cfg.repeaters)));
    if (cfg.relay !== before.relay || cfg.repeaters !== before.repeaters) rebuild();
    else {
      const n = net.sections.length;
      for (const s of net.sections) {
        s.line.setMiles(cfg.miles / n);
        s.battery.setCells(cfg.cells);
      }
      lineTrack.def.max = Math.max(1, Math.ceil(workingMilliamps() * 1.4));
    }
    if (cfg.wpm !== before.wpm || cfg.variant !== before.variant) {
      sender.retune(settings());
      auto.retune(settings());
      clerk.retune(settings());
      wire.span = Math.round(70 * auto.unitUs);
    }
    changed.emit();
  };

  // ---- the user's hand, and the auto-operator ------------------------------------------------------
  const press = (down: boolean) => {
    if (auto.running) auto.stop();
    key.press(down, 'hand');
  };

  const adapter = buildAdapter(
    () => cfg.variant,
    (opts) => {
      const rest = Array.from(courier.remaining());
      if (!rest.length) return;
      const n = Math.min(opts?.maxChars ?? Infinity, rest.length);
      const chunk = rest.slice(0, n).join('');
      const m = courier.message;
      const all = m ? Array.from(m.text) : [];
      const prev = m && m.sent > 0 ? all[m.sent - 1] : '';
      // picking up after a word break: leave a word space first, so the far clerk hears one
      const wordBreak = !!m && m.received.length > 0 && (isSpace(prev) || isSpace(rest[0]));
      if (key.isDown) key.press(false, 'auto');
      auto.send(chunk, wordBreak ? auto.wordGapUs : auto.unitUs);
    },
    () => (isRegister ? 'machine' : 'person'),
  );

  const state = (): Record<string, unknown> => {
    const inst = net.instrument;
    return {
      version,
      code: cfg.variant === 'american' ? 'American Morse' : 'International Morse',
      wpm: cfg.wpm,
      miles: cfg.miles,
      'line resistance (Ω)': Math.round(net.sections.reduce((s, x) => s + x.line.ohms, 0)),
      cells: cfg.cells,
      relay: net.office ? (net.office.relay.operated.value ? 'pulled in' : 'released') : 'cut out',
      repeaters: net.repeaters.length,
      key: key.isDown ? 'down' : 'up',
      'line current (mA)': +(lineCurrent.value * 1000).toFixed(2),
      [instrumentName]: inst.magnet.side === 'front' ? 'down' : 'up',
      'clerk has written': clerk.copy,
      telegram: desk.phase,
      sent: courier.message?.sent ?? 0,
    };
  };

  const words = () => wordCount(courier.message?.text ?? '');

  return {
    kind: 'simplex',
    version,
    adapter,
    get config() {
      return config;
    },
    configure,
    changed,
    rebuilt,
    key,
    get net() {
      return net;
    },
    sender,
    clerk,
    auto,
    desk,
    lineCurrent,
    press,
    keyFor: () => key,
    sendAll: () => adapter.carry?.(),
    stopAuto: () => auto.stop(),
    get autoRunning() {
      return auto.running;
    },
    stats: () => keyingStats(sender, words()),
    state,
    dispose() {
      sim.cancel(rowAt);
      auto.stop();
      detach();
      disposeNet(net, key);
      desk.dispose();
      sender.dispose();
      clerk.dispose();
      key.dispose();
      changed.clear();
      rebuilt.clear();
    },
  };
}


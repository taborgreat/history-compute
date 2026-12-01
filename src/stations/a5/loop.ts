/**
 * The line loop: a real circuit on the solver. A neutral loop: current is
 * MARK, no current is SPACE. Every transmitter is a contact in series in the
 * loop (any one opening it sends a space), and every receiving selector magnet
 * is in series too, so every machine on the loop prints what any one sends:
 * your own printer gives you a copy of what you type.
 *
 *   private wire (v1, v2):
 *     battery + ─ keyboard contact ─ tape contact ─ dial contact ─ YOUR selector ─┬─ LINE ─────────────── line ─ FAR selector ─ answerback contact ─ night caller ─ R ─ earth
 *                                                                                └─ LOCAL ─ R ─ earth   (the line switch at LOCAL: your keyboard works only your own printer and punch)
 *   telex (v3): the line runs to the exchange's line relay first; the exchange
 *   joins it through to the far line only when the call is put through, and
 *   until then holds each loop on its own (the far machine fed from the
 *   exchange's own battery, at rest at mark).
 *
 * Resistances are sized so the loop carries its working current (60 mA on a
 * private wire, 40 mA on telex); the coils' and lines' resistances are assumed.
 */
import { Circuit, type Coil, type Resistor, type Switch } from '../../core/circuit';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { Electromagnet } from '../../parts/relay/magnet';
import type { A5Config } from './common';

export interface Loop {
  circuit: Circuit;
  /** Your machine's contacts in series: the keyboard's transmitting contact, the tape transmitter's, the dial's impulse springs. */
  aKeyboard: Switch;
  aTape: Switch;
  aDial: Switch;
  aCoil: Coil;
  bCoil: Coil;
  /** The far machine's transmitting contact (its answerback). */
  bContact: Switch;
  /** Another caller's transmitter, put through to the far machine by the exchange at night (v3). */
  night: Switch;
  /** The line switch: LINE or LOCAL. */
  toLine: Switch;
  toLocal: Switch;
  /** The far end's own feed while it is not joined to you. */
  bIdle: Switch;
  /** v3: the exchange's line relay coil, and the switches that put a call through. */
  exCoil: Coil | null;
  connected: Switch | null;
  exHold: Switch | null;
  lineA: Resistor;
  lineB: Resistor;
  /** Selector magnets: your machine's, the far machine's, and the exchange's line relay. */
  aSelector: Electromagnet;
  bSelector: Electromagnet;
  exRelay: Electromagnet | null;
  /** Current is flowing in your loop / the far loop (above half the working current). */
  aMark: Signal<boolean>;
  bMark: Signal<boolean>;
  /** Put the line switch to LINE (true) or LOCAL (false). */
  setLine(line: boolean): void;
  /** v3: join your loop to the far one (the exchange puts the call through), or part them. */
  join(on: boolean): void;
  dispose(): void;
}

/** Selector-magnet resistance, Ω, and the lines', Ω (assumed). */
const COIL_OHMS = 110;
const EXCHANGE_RELAY_OHMS = 100;
const LINE_OHMS = 600;

export function buildLoop(sim: Sim, cfg: A5Config): Loop {
  const c = new Circuit(sim, 'the line loop');
  const V = cfg.lineVolts;
  const I = cfg.lineAmps;
  const rTotal = V / I - 1; // the battery's own 1 Ω
  const P = c.node('battery +');
  c.battery('line battery', P, c.gnd, V, 1);
  const K1 = c.node('after the keyboard contact');
  const K2 = c.node('after the tape contact');
  const K3 = c.node('after the dial');
  const M = c.node('after your selector');
  const aKeyboard = c.switch('keyboard contact', P, K1, true);
  const aTape = c.switch('tape transmitter contact', K1, K2, true);
  const aDial = c.switch('dial impulse springs', K2, K3, true);
  const aCoil = c.coil('your selector magnet', K3, M, COIL_OHMS);
  // LOCAL: your keyboard and your printer on their own
  const Lloc = c.node('local');
  const toLocal = c.switch('line switch at LOCAL', M, Lloc, false);
  c.resistor('local loop resistance', Lloc, c.gnd, rTotal - COIL_OHMS);
  const L = c.node('line, your end');
  const toLine = c.switch('line switch at LINE', M, L, true);

  let exCoil: Coil | null = null;
  let connected: Switch | null = null;
  let exHold: Switch | null = null;
  let lineA: Resistor;
  let B1: number;
  const lineBOhms = cfg.exchange ? LINE_OHMS / 2 : 0;
  if (cfg.exchange) {
    const E = c.node('exchange');
    lineA = c.resistor('your line to the exchange', L, E, LINE_OHMS / 2);
    const X = c.node('exchange, after the line relay');
    exCoil = c.coil('exchange line relay', E, X, EXCHANGE_RELAY_OHMS);
    const Xr = c.node('exchange holding');
    exHold = c.switch('exchange holds your loop', X, Xr, true);
    c.resistor('exchange holding resistance', Xr, c.gnd, rTotal - COIL_OHMS - LINE_OHMS / 2 - EXCHANGE_RELAY_OHMS);
    B1 = c.node('far line, exchange end');
    connected = c.switch('call put through', X, B1, false);
  } else {
    B1 = c.node('far line, near end');
    lineA = c.resistor('the line', L, B1, LINE_OHMS);
  }
  const B2 = c.node('far line, far end');
  const lineB = c.resistor('far line', B1, B2, Math.max(1, lineBOhms));
  const B3 = c.node('after the far selector');
  const bCoil = c.coil('far selector magnet', B2, B3, COIL_OHMS);
  const B4 = c.node('after the far contact');
  const bContact = c.switch('far transmitting contact', B3, B4, true);
  const B5 = c.node('after the night caller');
  const night = c.switch('another caller', B4, B5, true);
  // the far loop's resistance makes the whole loop carry the working current when joined
  const joinedSeries = COIL_OHMS + (cfg.exchange ? LINE_OHMS / 2 + EXCHANGE_RELAY_OHMS : LINE_OHMS) + Math.max(1, lineBOhms) + COIL_OHMS;
  c.resistor('far loop resistance', B5, c.gnd, Math.max(10, rTotal - joinedSeries));
  // the far end's own feed (the exchange's battery) while it stands alone
  const Q = c.node('far feed +');
  c.battery('far feed battery', Q, c.gnd, V, 1);
  const Qr = c.node('far feed');
  const bIdle = c.switch('far end fed on its own', Q, Qr, cfg.exchange);
  const rFar = Math.max(10, rTotal - joinedSeries);
  c.resistor('far feed resistance', Qr, B1, Math.max(10, rTotal - Math.max(1, lineBOhms) - COIL_OHMS - rFar));

  const spec = (pull: number) => ({ pullIn: pull * I, dropOut: 0.3 * I, tau: ms(2), travel: ms(1.5), initial: 'front' as const });
  const aSelector = new Electromagnet(sim, 'your selector magnet', spec(0.45), [{ coil: aCoil }]);
  const bSelector = new Electromagnet(sim, 'far selector magnet', spec(0.45), [{ coil: bCoil }]);
  const exRelay = exCoil ? new Electromagnet(sim, 'exchange line relay', spec(0.45), [{ coil: exCoil }]) : null;

  const aMark = boolSignal(sim, 'your loop at mark', true);
  const bMark = boolSignal(sim, 'far loop at mark', true);
  const offSolve = c.solved.on(() => {
    aMark.set(Math.abs(aCoil.current) > I / 2);
    bMark.set(Math.abs(bCoil.current) > I / 2);
  });
  c.solve();

  return {
    circuit: c,
    aKeyboard,
    aTape,
    aDial,
    aCoil,
    bCoil,
    bContact,
    night,
    toLine,
    toLocal,
    bIdle,
    exCoil,
    connected,
    exHold,
    lineA,
    lineB,
    aSelector,
    bSelector,
    exRelay,
    aMark,
    bMark,
    setLine(line) {
      toLine.set(line);
      toLocal.set(!line);
      if (!cfg.exchange) bIdle.set(!line);
    },
    join(on) {
      if (!connected || !exHold) return;
      connected.set(on);
      exHold.set(!on);
      bIdle.set(!on);
    },
    dispose() {
      offSolve();
      aSelector.dispose();
      bSelector.dispose();
      exRelay?.dispose();
    },
  };
}

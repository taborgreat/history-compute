/**
 * B3's circuits, version by version. Every relay and magnet here is the shared
 * relay part on a solved circuit; the switches are the shared Strowger switch
 * (src/parts/selector); the telephones are the shared telephone part.
 *
 * v1 (push buttons, La Porte): the switch's three magnets each hang on a wire
 *    of their own to the caller's house, with a push button there to earth:
 *      exchange battery ─ vertical magnet ─ "tens" wire ─ tens button ─ earth
 *      exchange battery ─ rotary magnet ─ "units" wire ─ units button ─ earth
 *      exchange battery ─ release magnet ─ release wire ─ release button ─ earth
 *    The talking wire runs through the switch's wiper to the line it rests on;
 *    you ring your friend with your magneto, over the same path.
 *
 * v2 (the dial): one pair of wires. Your line ends on a connector (its own
 *    100-point switch, as every line had one before Keith's line switch): the
 *    dial breaks the loop, the line relay follows, and the relay set steps the
 *    switch (see parts/selector/circuits.ts). Your friend's line: the
 *    connector's switching relay T and its wipers on 47 put the exchange
 *    battery on it through the ring-trip relay F; the ringing machine rings it
 *    until F feels the receiver come up.
 *
 * v3 (banks of selectors): your line ends on a first selector; its first digit
 *    lifts it to a level and it hunts across the trunks to the connectors that
 *    serve that hundred. The switching relay H moves your loop on to the
 *    connector, whose line relay then takes the last two digits.
 */
import { Circuit, type NodeId, type Switch } from '../../core/circuit';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { createDial, type RotaryDial } from '../../parts/dial/model';
import { createRelay, type Relay } from '../../parts/relay/model';
import { ConnectorRelaySet, EXCHANGE_VOLTS, GroupSelectorRelaySet, SWITCH_RELAYS, type LineTest, type SwitchRelaySpec } from '../../parts/selector/circuits';
import { StrowgerSwitch } from '../../parts/selector/model';
import { createTelephoneSet, SOLID_BACK_CB, SOLID_BACK_LB, type TelephoneSet } from '../../parts/telephone/model';
import { RingingMachine } from '../../parts/telephone/ringing';
import { BUSY_LINE, FRIEND, LINE_MILES, OTHER_CALLS, TRUNKS_ON_LEVEL_2, type B3Version } from './common';

/** One wire of a subscriber's line, Ω: No. 16 copper, 19 Ω a mile (wire part's figure). */
const WIRE_OHMS = LINE_MILES * 19;

/** Your friend's line at the exchange: the ring-trip relay F feeding it, the ringing machine, the switches' contacts onto it. */
export interface FriendLine {
  loop: Circuit;
  ring: Circuit;
  F: Relay;
  machine: RingingMachine;
  /** Add one switch's way onto the line: its through contact (T) and its wipers resting on the friend's number. */
  reach(through: Relay, wipersOn: () => boolean, name: string): void;
  /** Re-set the wiper switches after a switch has moved. */
  update(): void;
}

function buildFriendLine(sim: Sim, set: (talk: { circuit: Circuit; a: NodeId; b: NodeId }, ring: { circuit: Circuit; a: NodeId; b: NodeId }) => TelephoneSet): { line: FriendLine; set: TelephoneSet } {
  const loop = new Circuit(sim, 'your friend’s line');
  const bat = loop.node('exchange battery');
  loop.battery('exchange battery', bat, loop.gnd, EXCHANGE_VOLTS, 0.05);
  const fT = loop.node('after F (battery side)');
  const fR = loop.node('after F (earth side)');
  const fA = loop.node('the line at the exchange');
  const fSet = loop.node('at your friend’s telephone');
  const F = createRelay(sim, {
    name: 'ring-trip relay F',
    ...SWITCH_RELAYS.line,
    windings: [
      { circuit: loop, a: bat, b: fT, name: 'ring-trip relay F (battery side)' },
      { circuit: loop, a: fR, b: loop.gnd, name: 'ring-trip relay F (earth side)' },
    ],
  });
  loop.resistor('your friend’s line', fA, fSet, 2 * WIRE_OHMS);
  const ring = new Circuit(sim, 'ringing your friend');
  const rs = ring.node('ringing machine');
  const machine = new RingingMachine(sim, ring, rs, ring.gnd);
  const rA = ring.node('the line at the exchange (ringing)');
  const rSet = ring.node('at your friend’s bell');
  ring.resistor('your friend’s line (ringing)', rA, rSet, 2 * WIRE_OHMS);
  const s = set({ circuit: loop, a: fSet, b: fR }, { circuit: ring, a: rSet, b: ring.gnd });
  const ways: { wipers: Switch[]; on: () => boolean }[] = [];
  const line: FriendLine = {
    loop,
    ring,
    F,
    machine,
    reach(through, wipersOn, name) {
      const x = loop.node(`${name}: through`);
      through.contact(loop, fT, x, 'NO', `${name}: T make (your friend’s line)`);
      const w1 = loop.switch(`${name}: wipers on ${'your friend’s line'}`, x, fA, false);
      const y = ring.node(`${name}: ringing through`);
      const z = ring.node(`${name}: ringing past F`);
      through.contact(ring, rs, y, 'NO', `${name}: T make (ringing)`);
      F.contact(ring, y, z, 'NC', `${name}: F break (ring trip)`);
      const w2 = ring.switch(`${name}: wipers on your friend’s line (ringing)`, z, rA, false);
      ways.push({ wipers: [w1, w2], on: wipersOn });
    },
    update() {
      for (const w of ways) for (const s of w.wipers) s.set(w.on());
    },
  };
  return { line, set: s };
}

export interface Exchange {
  version: B3Version;
  you: TelephoneSet;
  friend: TelephoneSet;
  friendNumber: string;
  /** v2, v3: the dial on your telephone. */
  dial: RotaryDial | null;
  /** v1: the push buttons at your telephone (the hundreds button is fitted but not wired, as at La Porte). */
  keys: { tens: Switch; units: Switch; release: Switch } | null;
  /** v1: the switch, its magnets on your push buttons. */
  direct: StrowgerSwitch | null;
  /** v3: your first selector. */
  first: GroupSelectorRelaySet | null;
  /** v2: your connector; v3: the three connectors of the 200s. */
  connectors: ConnectorRelaySet[];
  /** Your finger on the hook, pressing it down without hanging up (a tap). Closed normally. */
  hookFinger: Switch | null;
  /** Your line: made (current flowing) or broken. */
  lineMade: Signal<boolean>;
  /** The circuits, for the Inside lens's currents. */
  loop: Circuit;
  friendLine: FriendLine | null;
  /** v3: the other callers holding connectors, and their hooks. */
  others: { connector: ConnectorRelaySet; hook: Switch; at: string }[];
  /** v1: the circuits of the push-button wires, and their currents. */
  wires: { tens: () => number; units: () => number; release: () => number; talk: () => number } | null;
  /** The switches a call goes through, first to last. */
  train(): StrowgerSwitch[];
  /** Is a line in use? */
  lineTest(number: string): LineTest;
  /** Re-set every wiper contact after a switch has moved. */
  update(): void;
  dispose(): void;
}

/** Build the exchange for a version. */
export function buildExchange(sim: Sim, version: B3Version): Exchange {
  return version === 'v1' ? buildPushButtons(sim) : buildDialExchange(sim, version);
}

// --- v1: push buttons, five wires ------------------------------------------------------------------------

function buildPushButtons(sim: Sim): Exchange {
  const friendNumber = FRIEND.v1;
  const mag = new Circuit(sim, 'the magnets and your push-button wires');
  const bat = mag.node('exchange battery');
  mag.battery('exchange battery', bat, mag.gnd, EXCHANGE_VOLTS, 0.05);
  const vIn = mag.node('vertical magnet');
  const rIn = mag.node('rotary magnet');
  const zIn = mag.node('release magnet');
  const direct = new StrowgerSwitch(sim, {
    name: 'your switch',
    eleventhStep: false,
    vertical: { circuit: mag, a: bat, b: vIn },
    rotary: { circuit: mag, a: bat, b: rIn },
    release: { circuit: mag, a: bat, b: zIn },
  });
  const wire = (from: NodeId, label: string) => {
    const atHouse = mag.node(`${label} wire, at your house`);
    const r = mag.resistor(`${label} wire`, from, atHouse, WIRE_OHMS);
    const key = mag.switch(`${label} button`, atHouse, mag.gnd, false);
    return { r, key };
  };
  const tens = wire(vIn, 'tens');
  const units = wire(rIn, 'units');
  const release = wire(zIn, 'release');

  // talking: your set and battery, the talking wire, the switch's wiper, your friend's line
  const talk = new Circuit(sim, 'the talking wire');
  const yourBat = talk.node('your local battery +');
  talk.battery('your local battery (two dry cells)', yourBat, talk.gnd, 3, 0.5);
  const yourOut = talk.node('your talking wire, at your house');
  const atEx = talk.node('your talking wire, at the exchange');
  talk.resistor('your talking wire', yourOut, atEx, WIRE_OHMS);
  const fIn = talk.node('your friend’s line, at the exchange');
  const fSet = talk.node('at your friend’s telephone');
  const wiperTalk = talk.switch('the wiper on your friend’s line', atEx, fIn, false);
  talk.resistor('your friend’s line', fIn, fSet, WIRE_OHMS);
  // ringing: your magneto over the same path to your friend's bell
  const ring = new Circuit(sim, 'ringing over the talking wire');
  const yourRing = ring.node('your magneto');
  const rEx = ring.node('at the exchange (ringing)');
  ring.resistor('your talking wire (ringing)', yourRing, rEx, WIRE_OHMS);
  const fr = ring.node('your friend’s line (ringing)');
  const frSet = ring.node('at your friend’s bell');
  const wiperRing = ring.switch('the wiper on your friend’s line (ringing)', rEx, fr, false);
  ring.resistor('your friend’s line (ringing)', fr, frSet, WIRE_OHMS);
  const you = createTelephoneSet(sim, { name: 'your telephone', talk: { circuit: talk, a: yourBat, b: yourOut }, ring: { circuit: ring, a: yourRing, b: ring.gnd }, magneto: true, transmitter: SOLID_BACK_LB });
  const friend = createTelephoneSet(sim, { name: 'your friend’s telephone', talk: { circuit: talk, a: fSet, b: talk.gnd }, ring: { circuit: ring, a: frSet, b: ring.gnd }, magneto: true, transmitter: SOLID_BACK_LB });

  const lineMade = boolSignal(sim, 'your line', false);
  const on47 = () => {
    const w = direct.wipers();
    return !!w && StrowgerSwitch.digits(w.level, w.contact) === friendNumber;
  };
  const update = () => {
    const on = on47();
    wiperTalk.set(on);
    wiperRing.set(on);
  };
  direct.stepped.on(update);
  direct.releasing.on(update);
  mag.solved.on(() => lineMade.set(Math.abs(tens.r.current) + Math.abs(units.r.current) + Math.abs(release.r.current) > 0.05));
  return {
    version: 'v1',
    you,
    friend,
    friendNumber,
    dial: null,
    keys: { tens: tens.key, units: units.key, release: release.key },
    direct,
    first: null,
    connectors: [],
    hookFinger: null,
    lineMade,
    loop: mag,
    friendLine: null,
    others: [],
    wires: { tens: () => tens.r.current, units: () => units.r.current, release: () => release.r.current, talk: () => you.current },
    train: () => [direct],
    // 1892: no busy test, and no way to tell
    lineTest: () => 'idle',
    update,
    dispose() {
      direct.dispose();
      you.dispose();
      friend.dispose();
    },
  };
}

// --- v2, v3: the dial on one pair of wires ------------------------------------------------------------------

function buildDialExchange(sim: Sim, version: 'v2' | 'v3'): Exchange {
  const friendNumber = FRIEND[version];
  const friendLocal = friendNumber.slice(-2);
  const loop = new Circuit(sim, 'your line');
  const feed = loop.node('exchange battery');
  loop.battery('exchange battery', feed, loop.gnd, EXCHANGE_VOLTS, 0.05);
  // your line: tip and ring at the exchange, the wires, the hook, the dial's impulse springs, the set
  const lineT = loop.node('your line, tip at the exchange');
  const lineR = loop.node('your line, ring at the exchange');
  const houseT = loop.node('tip at your house');
  const afterFinger = loop.node('after the hook (your finger)');
  const afterDial = loop.node('after the dial’s impulse springs');
  const houseR = loop.node('ring at your house');
  const tipWire = loop.resistor('your line (tip)', lineT, houseT, WIRE_OHMS);
  loop.resistor('your line (ring)', houseR, lineR, WIRE_OHMS);
  const hookFinger = loop.switch('the hook, pressed down by your finger', houseT, afterFinger, true);
  const springs = loop.switch('the dial’s impulse springs', afterFinger, afterDial, true);
  const yourRingC = new Circuit(sim, 'your bell');
  const yourBellA = yourRingC.node('your bell');
  const you = createTelephoneSet(sim, { name: 'your telephone', talk: { circuit: loop, a: afterDial, b: houseR }, ring: { circuit: yourRingC, a: yourBellA, b: yourRingC.gnd }, transmitter: SOLID_BACK_CB });
  // the dial's off-normal springs short your receiver while the plate is off its rest
  const shunt = loop.switch('the dial’s off-normal springs (shorting your receiver)', you.receiver.coil.a, you.receiver.coil.b, false);
  const dial = createDial(sim);
  dial.contact.on((c) => springs.set(c.value));
  dial.offNormal.on((c) => shunt.set(c.value));

  const lineMade = boolSignal(sim, 'your line', false);
  loop.solved.on(() => lineMade.set(Math.abs(tipWire.current) > 0.004));

  const { line: friendLine, set: friend } = buildFriendLine(sim, (talk, ring) =>
    createTelephoneSet(sim, { name: 'your friend’s telephone', talk, ring, transmitter: SOLID_BACK_CB }),
  );

  // which lines are in use: your friend's (while a switch is through to it, or they are talking), the busy line
  const connectors: ConnectorRelaySet[] = [];
  const friendBusy = () => connectors.some((c) => c.T.side === 'front' && c.line === friendLocal) || friend.offHook;
  const lineTest = (n: string): LineTest => (n === friendLocal ? (friendBusy() ? 'busy' : 'idle') : n === BUSY_LINE ? 'busy' : 'idle');

  let first: GroupSelectorRelaySet | null = null;
  const others: Exchange['others'] = [];
  const wipersOnFriend = (c: ConnectorRelaySet) => () => c.line === friendLocal;

  if (version === 'v2') {
    const connector = new ConnectorRelaySet(sim, { name: 'your connector', loop: { circuit: loop, feed, tip: lineT, ring: lineR }, test: (l, c) => lineTest(StrowgerSwitch.digits(l, c)) });
    connectors.push(connector);
  } else {
    // your first selector, its line relay on your line through H's break contacts
    const a1t = loop.node('first selector: line relay (tip)');
    const a1r = loop.node('first selector: line relay (ring)');
    const gs = new GroupSelectorRelaySet(sim, {
      name: 'your first selector',
      loop: { circuit: loop, feed, tip: a1t, ring: a1r },
      free: (l, c) => l === 2 && c <= TRUNKS_ON_LEVEL_2 && !connectors[c - 1].seized && connectors[c - 1].sw.normal,
    });
    first = gs;
    gs.H.contact(loop, lineT, a1t, 'NC', 'first selector: H break (tip)');
    gs.H.contact(loop, lineR, a1r, 'NC', 'first selector: H break (ring)');
    const xt = loop.node('first selector: through (tip)');
    const xr = loop.node('first selector: through (ring)');
    gs.H.contact(loop, lineT, xt, 'NO', 'first selector: H make (tip)');
    gs.H.contact(loop, lineR, xr, 'NO', 'first selector: H make (ring)');
    // the trunks on level 2, each to a connector serving the 200s
    for (let k = 0; k < TRUNKS_ON_LEVEL_2; k++) {
      const ct = loop.node(`trunk ${k + 1}: tip at connector ${k + 1}`);
      const cr = loop.node(`trunk ${k + 1}: ring at connector ${k + 1}`);
      // a connector already holding another call when the bench is set up: its line, hold and switching relays are up
      const held = OTHER_CALLS.some((o) => o.connector === k);
      const up = (spec: SwitchRelaySpec): SwitchRelaySpec => ({ ...spec, initial: 'front' });
      const c = new ConnectorRelaySet(sim, {
        name: `connector ${k + 1}`,
        loop: { circuit: loop, feed, tip: ct, ring: cr },
        test: (l, cc) => lineTest(StrowgerSwitch.digits(l, cc)),
        relays: held ? { line: up(SWITCH_RELAYS.line), hold: up(SWITCH_RELAYS.hold), switching: up(SWITCH_RELAYS.switching) } : undefined,
      });
      connectors.push(c);
      const onTrunk = () => {
        const w = gs.sw.wipers();
        return !!w && w.level === 2 && w.contact === k + 1;
      };
      const wt = loop.switch(`first selector wipers on trunk ${k + 1} (tip)`, xt, ct, false);
      const wr = loop.switch(`first selector wipers on trunk ${k + 1} (ring)`, xr, cr, false);
      // the private wire: the connector's B holds the first selector's H
      const pk = gs.local.node(`private wire of trunk ${k + 1}`);
      c.B.contact(gs.local, gs.battery, pk, 'NO', `connector ${k + 1}: B make (private wire)`);
      const wp = gs.local.switch(`first selector private wiper on trunk ${k + 1}`, pk, gs.pWire, false);
      const set = () => {
        const on = onTrunk();
        wt.set(on);
        wr.set(on);
        wp.set(on);
      };
      gs.sw.stepped.on(set);
      gs.sw.releasing.on(set);
      gs.sw.restored.on(set);
    }
    // the other callers already holding connectors 1 and 2
    for (const o of OTHER_CALLS) {
      const c = connectors[o.connector];
      const sx = loop.node(`another caller on connector ${o.connector + 1}`);
      const hook = loop.switch(`another caller’s hook (connector ${o.connector + 1})`, c.A.coils[0].b, sx, true);
      loop.resistor(`another caller’s line and telephone (connector ${o.connector + 1})`, sx, c.A.coils[1].a, 2 * WIRE_OHMS + 102);
      const { level, contact } = StrowgerSwitch.outletOf(o.at);
      c.sw.park(level, contact);
      others.push({ connector: c, hook, at: o.at });
      if (o.endsAfter !== null) sim.after(o.endsAfter, () => hook.set(false), `the caller on connector ${o.connector + 1} hangs up`);
    }
  }
  for (const [k, c] of connectors.entries()) friendLine.reach(c.T, wipersOnFriend(c), version === 'v2' ? 'your connector' : `connector ${k + 1}`);
  const update = () => {
    friendLine.update();
    for (const c of connectors) c.retest();
    first?.retest();
  };
  for (const c of connectors) {
    c.sw.stepped.on(() => friendLine.update());
    c.sw.releasing.on(() => friendLine.update());
    // the ringing machine runs while a switch is through to your friend's line and nobody has answered
    c.T.operated.on(() => ringIfNeeded());
  }
  const ringIfNeeded = () => {
    const ringing = connectors.some((c) => c.T.side === 'front' && c.line === friendLocal) && friendLine.F.side !== 'front';
    if (ringing) friendLine.machine.start();
    else friendLine.machine.stop();
  };
  friendLine.F.operated.on(() => ringIfNeeded());
  // a line's state changes the private wipers' tests (your friend lifting the receiver makes the line busy)
  friend.hook.changed.on(() => update());

  return {
    version,
    you,
    friend,
    friendNumber,
    dial,
    keys: null,
    direct: null,
    first,
    connectors,
    hookFinger,
    lineMade,
    loop,
    friendLine,
    others,
    wires: null,
    train: () => (first ? [first.sw, ...connectors.map((c) => c.sw)] : connectors.map((c) => c.sw)),
    lineTest,
    update,
    dispose() {
      dial.dispose();
      friendLine.machine.dispose();
      friendLine.F.dispose();
      first?.dispose();
      for (const c of connectors) c.dispose();
      you.dispose();
      friend.dispose();
    },
  };
}

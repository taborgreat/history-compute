/**
 * The telephone (born at B1; used again at B2, B3 and H5). Import from here.
 *
 * HEADLESS (model.ts, talk.ts, speech.ts, line.ts, dsp.ts): no DOM, no three.js.
 *
 *   // a set's talking path sits between two nodes of a circuit; its bell (and a
 *   // magneto's generator) across two nodes of a separate ringing circuit
 *   const phone = createTelephoneSet(sim, {
 *     name: 'your telephone',
 *     talk: { circuit: loop, a: lineEnd, b: loop.gnd },
 *     ring: { circuit: ringing, a: ringLineEnd, b: ringing.gnd },   // optional
 *     magneto: true,                                                // a hand generator (B1)
 *   });
 *   phone.hook.lift();                     // the receiver comes off: the talking circuit closes
 *   phone.hook.press(true);                // a finger holds the hook down (receiver still up): open
 *   phone.hook.press(false);               //   … and lets it up again: a hook flash
 *   phone.generator?.turn(true);           // crank: about 70 V at about 17 Hz into the ringing circuit
 *   phone.ringer?.struck.on((gong) => …);  // the bell's clapper strikes ('left' | 'right')
 *
 *   // the voice, sample by sample at VOICE_RATE (8,000 a second), in your model's
 *   // block of line samples:
 *   const r = phone.transmitter.step(pascals);   // sound at the mouthpiece → its resistance (Ω)
 *   const sound = phone.receiver.step(amps);     // current through the coils → sound at the ear (relative)
 *   phone.transmitter.commit();                  // at the block's end: put the resistance into the solver
 *
 *   // a person talking (word by word, voice-like; headless representation of speech)
 *   const you = new Talker(sim, 'you', VOICES.man);
 *   you.say('Hello, this is Ada.', { tag: 'hello', onWord: (e) => …, onDone: (u) => … });
 *   // in the block: p = you.pressure(n); you.voicing(n) → the word now (add to e.heard
 *   // with addHeard); after the block: for (const e of you.finished()) { judge; you.deliver(e) }
 *
 *   // noise picked up along a line
 *   const noise = new LineNoise(sim.rng, { miles: 10, kind: LINE_KINDS['iron-earth'] });
 *   const volts = noise.next(n);
 *
 *   // the exchange's ringing machine (ringing.ts): 20 Hz, 2 s on and 4 s off, into a ringing circuit
 *   const machine = new RingingMachine(sim, ringing, bus);   // machine.start() / stop(); machine.ringing
 *
 * Presets with their sources: SOLID_BACK_CB, SOLID_BACK_LB (transmitters),
 * BIPOLAR_RECEIVER, BRIDGING_RINGER, HAND_MAGNETO, MACHINE_RINGING; LINE_KINDS, IRON_NO12,
 * COPPER_NO12. Speech: VOICES, planWords, renderWord, catchChance,
 * SYLLABLES_PER_SECOND. Time: sampleAt(t) and timeOfSample(n) number samples
 * from t = 0 at VOICE_RATE.
 *
 * VIEWS (view.ts; three.js): buildCandlestickView (the desk stand; `onReceiver`
 * for clicks), buildBellBoxView (the bell, and the crank of a magneto set;
 * `onCrank(down)`), buildTransmitterCutaway and buildReceiverCutaway (opened
 * and enlarged, live). Each is a PartView: call update() every frame and
 * step(dt) for the Inside dots, setInside(on) on mode changes, dispose() at the end.
 *
 * THE 500 SET (desk.ts; three.js): buildDeskSetView(stage, set, { dial, onDial, onHandset, colour,
 * liftedAt }) — the Western Electric 500-type desk set (1949): `set` is anything with a `hook`
 * (a HookSwitch: a TelephoneSet, or a station's own), and `current`/`ringer`/`state()` if it has them;
 * `dial` is the dial part's RotaryDial (dots in the holes, numbers and letters round the rim). The
 * hook lifts the handset off the cradle and raises the plungers; `view.handset.object` can be put
 * somewhere else (a coupler's cups) and `view.cradle()` takes it back. buildHandsetView() — the
 * one-piece G-type handset alone (earpiece at −x, mouthpiece at +x, caps 16 cm apart, facing −y).
 * DESK_SET_500 holds the set's size; the sources are in desk.ts.
 *
 * BROWSER SOUND (audio-io.ts; for views only): MicMouthpiece.open(audio, onSamples)
 * after a click (rejects with a MicError saying why: refused, no device…),
 * mic.close() on dispose; EarpiecePlayer(audio).push(samples, scale) to play a
 * receiver's sound at real speed, reset() when the clock pauses or changes speed.
 *
 * Simplifications a station using these should name in its Then panel: the
 * talking and ringing currents are solved in separate circuits (no condensers
 * in the solver); the transmitter's swing and the receiver's pull are linear
 * laws with assumed sizes; the ringer's pull-in and times are assumed.
 */
export * from './dsp';
export * from './speech';
export * from './talk';
export * from './model';
export * from './ringing';
export * from './line';
export * from './feed';
export * from './view';
export * from './desk';
export * from './audio-io';
export { spec } from './spec';

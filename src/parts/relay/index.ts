/**
 * The relay (a carried part, spec 1.3): an electromagnet whose armature works contacts in any
 * circuit. Born at A2 as the telegraph repeater; B3, B4, D2, D3 and D4 are built from it.
 *
 * ─ The rule (model.ts, magnet.ts, contacts.ts) ─────────────────────────────────────────────
 *   const r = createRelay(sim, { name, ...TELEPHONE_RELAY, windings: [{ circuit, a, b }] });
 *   r.contact(circuit, a, b, 'NO' | 'NC')    a front (make) or back (break) contact, in ANY circuit
 *   r.operated (Signal) · r.armature (Motion, 0 back stop … 1 front stop) · r.drive() · r.state()
 *   MagnetSpec: pullIn, dropOut, tau (the coil's L/R while the pull grows), travel, travelBack,
 *     kind 'neutral' | 'polar', initial, and
 *     tauRelease: the time constant while the pull FALLS (default: tau). Larger makes a
 *     slow-release relay (a copper slug on the core): it pulls in at its ordinary speed and
 *     lets go late, holding through a dial's 60 ms breaks.
 *   Presets (RelayPreset): TELEGRAPH_RELAY (the 150 Ω main-line relay of A2) and
 *     TELEPHONE_RELAY (the 1930s general-purpose telephone relay: about 8 ms to pull in,
 *     10 ms to let go; also exported from src/parts/logic, where it was born).
 *   Break before make: in flight both contacts of a changeover are open.
 *
 * ─ The look (view.ts) ──────────────────────────────────────────────────────────────────────
 *   buildRelayView(stage, relay, {
 *     style: 'morse' (default, the 1850s Morse relay) | 'telephone' (the 1930s telephone relay:
 *            a flat coil on an L heelpiece, a hinged armature lifting a spring pile-up),
 *     contactSets: n   changeover sets drawn as springs (common between a back and a front
 *                      spring), each with three terminals; default 0 on 'morse', 1 on 'telephone',
 *     sets: [{ no, nc, common }]   which contacts each set shows (default contactSetsOf(relay),
 *                      read live: a front and a back contact sharing a terminal are one set),
 *     scale, name, title, polar, base, coilCircuit, contactCircuit, coilColor, contactColor,
 *     coilRef, contactRef, labels,
 *   }) → RelayView { object, posts: { coilA, coilB, contactA, contactB,
 *                                      sets: [{ common, front, back }] }, update(), step(dt), setInside(on) }
 *   Inside: the coil's field, the coil's current, and the current through every contact along
 *   its springs; the springs and the armature move with the model.
 *   FieldLines: the field around any coil (A3, A4 use it for their own magnets).
 */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './view';
export * from './magnet';
export * from './contacts';

export const spec: PartSpec = partSpec('relay')!;

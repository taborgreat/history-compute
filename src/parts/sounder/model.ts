/**
 * The sounder: an electromagnet that pulls a heavy brass lever down against a
 * stop (CLICK) while current flows; a spring lifts it back against the upper
 * stop (CLACK) when the current stops. The operator reads the time between
 * click and clack: short is a dot, long a dash. Headless.
 *
 * Built on the same electromagnet as the relay (../relay/magnet.ts), with a
 * heavier armature and a coarser winding. A sounder can also carry contacts:
 * a "repeating sounder" works another circuit, as in the quadruplex.
 *
 * Figures: a local sounder is wound to 4 Ω and works on "about one quarter of
 * an ampere"; a main-line sounder, for a line with no relay, to 20 Ω, working on
 * 0.125 A (Maver, American Telegraphy, 1892, pp. 583, 96, 99). The pull-in
 * levels below are set at about half the working current (an adjusted
 * instrument pulls in well below it); the times are assumed.
 */
import type { Circuit, Coil, NodeId, Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Motion } from '../../core/motion';
import type { Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Contacts, type ContactKind } from '../relay/contacts';
import { Electromagnet, type MagnetSpec } from '../relay/magnet';
import { fmtAmps } from '../relay/model';

export interface SounderPreset extends MagnetSpec {
  label: string;
  ohms: number;
  /** The current it is meant to work on, A. */
  working: number;
  source: string;
}

/** A local sounder, worked by a relay from a local battery. */
export const LOCAL_SOUNDER: SounderPreset = {
  label: 'local sounder, 4 Ω',
  ohms: 4,
  working: 0.25,
  pullIn: 0.13,
  dropOut: 0.08,
  tau: ms(3),
  travel: ms(5),
  travelBack: ms(6),
  source: 'Maver 1892 pp. 583, 96; pull-in and times assumed',
};

/** A main-line sounder, for working straight off the line with no relay. */
export const MAIN_LINE_SOUNDER: SounderPreset = {
  label: 'main-line sounder, 20 Ω',
  ohms: 20,
  working: 0.125,
  pullIn: 0.07,
  dropOut: 0.045,
  tau: ms(3),
  travel: ms(5),
  travelBack: ms(6),
  source: 'Maver 1892 pp. 583, 99; pull-in and times assumed',
};

export interface SounderOptions extends MagnetSpec {
  name?: string;
  circuit: Circuit;
  a: NodeId;
  b: NodeId;
  ohms: number;
}

export class Sounder {
  readonly coil: Coil;
  readonly magnet: Electromagnet;
  readonly contacts: Contacts;
  /** The lever struck the lower stop. */
  readonly click = new Emitter<Time>();
  /** The lever struck the upper stop. */
  readonly clack = new Emitter<Time>();
  private label: string;

  constructor(
    readonly sim: Sim,
    readonly name: string,
    opts: SounderOptions & { label?: string },
  ) {
    this.label = opts.label ?? `sounder, ${opts.ohms} Ω`;
    this.coil = opts.circuit.coil(`${name} coil`, opts.a, opts.b, opts.ohms);
    this.magnet = new Electromagnet(sim, name, opts, [{ coil: this.coil }]);
    this.contacts = new Contacts(this.magnet);
    this.magnet.struck.on((side) => (side === 'front' ? this.click : this.clack).emit(sim.now));
  }

  /** Lever position: 0 up, 1 down. */
  get lever(): Motion {
    return this.magnet.armature;
  }
  /** True while the lever is down (between click and clack). */
  get down(): Signal<boolean> {
    return this.magnet.operated;
  }

  /** Put a differently wound instrument in its place (a 20 Ω main-line sounder for a 4 Ω local one). */
  rewind(p: SounderPreset): void {
    this.label = p.label;
    this.coil.setOhms(p.ohms);
    this.magnet.setSpec(p);
  }

  /** A contact worked by the lever (a repeating sounder). */
  contact(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    return this.contacts.add(circuit, a, b, kind, name ?? `${this.name} ${kind === 'NO' ? 'front' : 'back'} contact`);
  }

  state(): Record<string, string | number | boolean> {
    const m = this.magnet;
    return {
      instrument: this.label,
      lever: m.flying ? (m.bound === 'front' ? 'falling' : 'rising') : m.side === 'front' ? 'down (click)' : 'up (clack)',
      'coil current': fmtAmps(m.drive()),
      'pulls down at': fmtAmps(m.pullIn),
      'lets go below': fmtAmps(m.dropOut),
      clicks: m.pulls,
    };
  }

  dispose(): void {
    this.contacts.dispose();
    this.magnet.dispose();
    this.click.clear();
    this.clack.clear();
  }
}

export function createSounder(sim: Sim, opts: SounderOptions & { label?: string }): Sounder {
  return new Sounder(sim, opts.name ?? 'sounder', opts);
}

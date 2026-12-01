/**
 * Contacts: switches in any circuit, worked by a lever (a relay's armature, a
 * sounder's lever, a telegraph key). The lever rests on its BACK stop and is
 * pulled or pressed to its FRONT stop.
 *
 *  - A front contact (NO, "make"): closed while the lever is on the front stop.
 *  - A back contact (NC, "break"): closed while the lever is on the back stop.
 *
 * Break before make: a contact opens the moment the lever LEAVES its stop and
 * the other closes only when the lever ARRIVES at the far stop, so in flight
 * both are open. That gap is real (it is why a relay's two circuits never touch)
 * and it is what makes the timing of a chain of relays come out right.
 */
import type { Circuit, NodeId, Switch } from '../../core/circuit';
import type { Emitter, Unsub } from '../../core/emitter';

export type Side = 'back' | 'front';

/** 'NO': normally open, closed on the front stop. 'NC': normally closed, closed on the back stop. */
export type ContactKind = 'NO' | 'NC';

/** Anything with a lever that moves between a back stop and a front stop. */
export interface Lever {
  /** The stop it is on, or the one it last left while it is in flight. */
  readonly side: Side;
  readonly flying: boolean;
  /** Fires with the stop the lever has just left. */
  readonly left: Emitter<Side>;
  /** Fires with the stop the lever has just struck. */
  readonly struck: Emitter<Side>;
}

export interface Contact {
  readonly kind: ContactKind;
  readonly sw: Switch;
}

export class Contacts {
  readonly list: Contact[] = [];
  private readonly offs: Unsub[] = [];

  constructor(private readonly lever: Lever) {
    this.offs.push(
      lever.left.on((from) => {
        const k: ContactKind = from === 'front' ? 'NO' : 'NC';
        for (const c of this.list) if (c.kind === k) c.sw.set(false);
      }),
      lever.struck.on((to) => {
        const k: ContactKind = to === 'front' ? 'NO' : 'NC';
        for (const c of this.list) if (c.kind === k) c.sw.set(true);
      }),
    );
  }

  /** Add a contact between nodes a and b of `circuit` (the same circuit as the coil, or another). */
  add(circuit: Circuit, a: NodeId, b: NodeId, kind: ContactKind = 'NO', name?: string): Switch {
    const closed = !this.lever.flying && (kind === 'NO') === (this.lever.side === 'front');
    const sw = circuit.switch(name ?? `${kind === 'NO' ? 'front' : 'back'} contact`, a, b, closed);
    this.list.push({ kind, sw });
    return sw;
  }

  /** Stop working a contact (when its circuit is rebuilt). */
  remove(sw: Switch): void {
    const i = this.list.findIndex((c) => c.sw === sw);
    if (i >= 0) this.list.splice(i, 1);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.list.length = 0;
  }
}

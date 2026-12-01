/**
 * One office's ticker: Calahan's printing telegraph as patented (US 76,993,
 * 1868) and described by Prescott (1888, vol. 2, pp. 673–675). Headless.
 *
 *   letter wire ─ letter magnet ─ pawl ─ ratchet ─ letter wheel ┐
 *   figure wire ─ figure magnet ─ pawl ─ ratchet ─ figure wheel ┤ side by side over the tape
 *   print wire  ─ print magnet ─ platen lever: paper up against the type; on the way down the paper feeds
 *
 * "One of these wires transmits the pulsations of electricity that acts upon a
 * magnet and adjusts the type-wheel"; a pawl on the armature "turns ratchet
 * wheel p on the type-wheel shaft one tooth each time the magnet is charged",
 * and a second pawl prevents backward movement (the patent). Every magnet is
 * the shared electromagnet (parts/relay/magnet.ts) on a coil in its wire; the
 * wheels are counted by the shared ratchet (parts/ratchet) and print from the
 * shared type wheel and tape (parts/typewheel).
 *
 * Fitted with a unison stop (Edison's universal printer, 1871; Prescott 1888
 * p. 678): an arm in a screw thread on each wheel's shaft creeps along while
 * the wheel turns without printing, and after about three turns catches a pin
 * that holds the wheel at its blank; the print magnet throws it back. Calahan's
 * 1867 instruments had none: "this defect was remedied as often as it
 * occurred, by despatching an inspector to 'set' the instrument" (Maver 1892).
 */
import type { Circuit, Coil, NodeId } from '../../core/circuit';
import { Emitter, type Unsub } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { Electromagnet, type MagnetSpec } from '../../parts/relay/magnet';
import { Ratchet } from '../../parts/ratchet/model';
import { PrintedTape, type TapeMark } from '../../parts/typewheel/model';
import { FIGURES, LETTERS, type WheelId } from './wheels';

/**
 * The magnets. 6 Ω windings, as Tilghman remembered the Edison tickers' "type and press magnets of
 * six ohms" (Western Union Technical Review, 1961); pull-in levels and times are assumed: a light
 * armature for the type magnets, a heavier lever for the platen.
 */
export const TYPE_MAGNET: MagnetSpec & { ohms: number } = { ohms: 6, pullIn: 0.1, dropOut: 0.06, tau: ms(3), travel: ms(6), travelBack: ms(7) };
export const PRINT_MAGNET: MagnetSpec & { ohms: number } = { ohms: 6, pullIn: 0.12, dropOut: 0.07, tau: ms(5), travel: ms(14), travelBack: ms(16) };
/** Turns without printing before the unison arm reaches the pin (Maver: "in two or three turns"). */
export const UNISON_TURNS = 3;

export interface TickerWiring {
  letters: { circuit: Circuit; a: NodeId; b: NodeId };
  figures: { circuit: Circuit; a: NodeId; b: NodeId };
  print: { circuit: Circuit; a: NodeId; b: NodeId };
}

export interface Impression {
  /** What the platen pressed against: the characters at the printing point (letters track, figures track). */
  letter: string;
  figure: string;
  /** Read along the tape: the letter, else the figure, else a space. */
  text: string;
  t: Time;
  marks: TapeMark[];
}

export class Ticker {
  readonly coils: { L: Coil; F: Coil; P: Coil };
  readonly magnets: { L: Electromagnet; F: Electromagnet; P: Electromagnet };
  readonly ratchets: { L: Ratchet; F: Ratchet };
  readonly tape: PrintedTape;
  /** Fires at every impression. */
  readonly printed = new Emitter<Impression>();
  /** Everything printed, read along the tape. */
  reading = '';
  unisonFitted = false;
  /** Revolutions each wheel has made since the last print (the unison arm creeps along its screw). */
  private sincePrint = { L: 0, F: 0 };
  private readonly offs: Unsub[] = [];

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    wiring: TickerWiring,
  ) {
    const coil = (w: { circuit: Circuit; a: NodeId; b: NodeId }, label: string, ohms: number) => w.circuit.coil(`${name} ${label}`, w.a, w.b, ohms);
    this.coils = {
      L: coil(wiring.letters, 'letter magnet', TYPE_MAGNET.ohms),
      F: coil(wiring.figures, 'figure magnet', TYPE_MAGNET.ohms),
      P: coil(wiring.print, 'print magnet', PRINT_MAGNET.ohms),
    };
    this.magnets = {
      L: new Electromagnet(sim, `${name} letter magnet`, TYPE_MAGNET, [{ coil: this.coils.L }]),
      F: new Electromagnet(sim, `${name} figure magnet`, TYPE_MAGNET, [{ coil: this.coils.F }]),
      P: new Electromagnet(sim, `${name} print magnet`, PRINT_MAGNET, [{ coil: this.coils.P }]),
    };
    this.ratchets = {
      L: new Ratchet(sim, `${name} letter ratchet`, { teeth: LETTERS.size }),
      F: new Ratchet(sim, `${name} figure ratchet`, { teeth: FIGURES.size }),
    };
    for (const w of ['L', 'F'] as WheelId[]) {
      const m = this.magnets[w];
      this.offs.push(this.ratchets[w].driveFrom(m, () => m.travel));
      this.offs.push(
        this.ratchets[w].stepped.on((s) => {
          if (!s.slipped && !s.held && this.ratchets[w].tooth === 0) this.sincePrint[w]++;
          this.updateUnison(w);
        }),
      );
    }
    this.tape = new PrintedTape(sim, 2);
    // the platen strikes the type when the print magnet's lever reaches the front; it feeds the paper as it falls back
    this.offs.push(
      this.magnets.P.struck.on((side) => {
        if (side !== 'front') return;
        const letter = LETTERS.charAt(this.ratchets.L.position);
        const figure = FIGURES.charAt(this.ratchets.F.position);
        const marks = this.tape.impress([letter, figure]);
        const text = letter || figure || ' ';
        this.reading += text;
        if (this.reading.length > 4000) this.reading = this.reading.slice(-4000);
        // the print magnet throws the unison arms back to the start of their screws
        this.sincePrint = { L: 0, F: 0 };
        this.ratchets.L.holdAt(null);
        this.ratchets.F.holdAt(null);
        this.printed.emit({ letter, figure, text, t: this.sim.now, marks });
      }),
      this.magnets.P.left.on((from) => {
        if (from === 'front') this.tape.feed();
      }),
    );
  }

  /** The character each wheel has at the printing point. */
  wheels(): { L: string; F: string; l: number; f: number } {
    return { L: LETTERS.charAt(this.ratchets.L.position), F: FIGURES.charAt(this.ratchets.F.position), l: this.ratchets.L.tooth, f: this.ratchets.F.tooth };
  }

  /** The pawl on a wheel misses the next stroke: a lost pulse. */
  losePulse(w: WheelId = 'L', n = 1): void {
    this.ratchets[w].slip(n);
  }

  /** The inspector turns both wheels by hand to these places. */
  setWheels(l: number, f: number, duration: Time = ms(800)): void {
    this.ratchets.L.set(this.ratchets.L.position - this.ratchets.L.tooth + l, duration);
    this.ratchets.F.set(this.ratchets.F.position - this.ratchets.F.tooth + f, duration);
    this.sincePrint = { L: 0, F: 0 };
  }

  /** Is the unison arm holding this wheel at its blank? */
  heldAtUnison(w: WheelId): boolean {
    return this.ratchets[w].heldAt !== null;
  }

  state(): Record<string, string | number | boolean> {
    const w = this.wheels();
    return {
      'letter wheel': `${w.L || 'blank'} (place ${w.l})`,
      'figure wheel': `${w.F || 'blank'} (place ${w.f})`,
      'letter strokes': this.ratchets.L.strokes,
      'figure strokes': this.ratchets.F.strokes,
      'strokes missed': this.ratchets.L.misses + this.ratchets.F.misses,
      'unison stop': this.unisonFitted ? (this.heldAtUnison('L') || this.heldAtUnison('F') ? 'holding a wheel' : 'fitted') : 'not fitted (1867)',
      tape: this.reading.slice(-24),
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const m of Object.values(this.magnets)) m.dispose();
    for (const r of Object.values(this.ratchets)) r.dispose();
    this.printed.clear();
  }

  private updateUnison(w: WheelId): void {
    if (!this.unisonFitted) return;
    // after the arm has crept far enough along the screw, it stands in the path of the pin at the blank
    if (this.sincePrint[w] >= UNISON_TURNS && this.ratchets[w].tooth === 0) this.ratchets[w].holdAt(0);
  }
}

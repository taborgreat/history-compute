/**
 * Leibniz's stepped reckoner (the surviving machine of the 1690s, in Hanover),
 * headless. Eight setting dials on a movable carriage, each over a stepped drum
 * (parts/gear SteppedDrum); sixteen result wheels in the fixed part behind,
 * seen through windows. One turn of the crank turns every drum once, and each
 * drum's counting gear, set at d, adds d into the result wheel opposite it.
 *
 * To multiply: set the multiplicand on the dials; put a pin in the multiplier
 * dial's hole for the units digit of the multiplier and turn the crank until
 * the pin meets the stop (that many turns); shift the carriage one place to the
 * left; set the pin for the tens digit; turn again; and so on.
 *
 * The carry: a result wheel passing 9→0 carries one into the next later in the
 * same turn, but a carry that turns a 9 into 0 goes no further. That place's
 * pentagonal disc then stands up above the lid, and the operator turns it by
 * hand to finish the carry (parts/gear, mechanism 'single').
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { DigitWheels, SteppedDrum } from '../../parts/gear/model';
import { group } from './arith';

export const SETTING_PLACES = 8;
export const RESULT_PLACES = 16;

/** ASSUMED times (no period figure): the reckoner is a 14 kg brass machine worked by hand. */
export const HAND = {
  /** One turn of the main crank. */
  turn: sec(1.6),
  /** Turning one setting dial to its digit. */
  setDial: ms(900),
  /** Putting the pin in the multiplier dial's hole. */
  pin: ms(800),
  /** Shifting the carriage one place with the small crank and worm at the left end. */
  shift: sec(2.5),
  /** Looking along the lid for a standing pentagon, and turning one by hand. */
  look: ms(700),
  /** A glance when nothing stands. */
  glance: ms(300),
  hand: ms(900),
  /** Clearing the result wheels. */
  clear: sec(4),
};

type Act =
  | { kind: 'set'; place: number; digit: number }
  | { kind: 'pin'; digit: number }
  | { kind: 'turn' }
  | { kind: 'shift'; to: number }
  | { kind: 'carries' }
  | { kind: 'clear' }
  | { kind: 'note'; fn: () => void };

export interface ReckonerStats {
  turns: number;
  shifts: number;
  pins: number;
  handCarries: number;
  dialsSet: number;
  startedAt: Time | null;
  finishedAt: Time | null;
}

export class Reckoner {
  readonly drums: SteppedDrum[];
  readonly result: DigitWheels;
  /** Carriage place: drum j adds into result wheel j + carriage. */
  carriage = 0;
  readonly carriageMotion: Motion;
  /** The main crank, in turns. */
  readonly crank: Motion;
  /** The pin in the multiplier dial (0–9), or null. Turns made since it was set. */
  pin: number | null = null;
  turnsOnPin = 0;
  /** The multiplier dial's ring, in tenths of a turn (it moves one hole per crank turn). */
  readonly ring: Motion;
  doing = '';
  readonly changed = new Emitter<void>();
  readonly idle = new Emitter<void>();
  stats: ReckonerStats = { turns: 0, shifts: 0, pins: 0, handCarries: 0, dialsSet: 0, startedAt: null, finishedAt: null };

  private queue: Act[] = [];
  private running = false;
  private crankTrack: WireTrack | null = null;
  private carriageTrack: WireTrack | null = null;
  private resultTrack: WireTrack | null = null;

  constructor(
    readonly sim: Sim,
    private readonly paper: PaperRecorder | null = null,
    wire: WireRecorder | null = null,
  ) {
    this.drums = Array.from({ length: SETTING_PLACES }, (_, i) => new SteppedDrum(sim, i));
    this.result = new DigitWheels(sim, { name: 'the result wheels', wheels: RESULT_PLACES, carry: 'single', timing: { kick: ms(90) } });
    this.carriageMotion = new Motion(sim, 0);
    this.crank = new Motion(sim, 0);
    this.ring = new Motion(sim, 0);
    this.result.changed.on(() => this.changed.emit());
    if (wire) {
      this.crankTrack = wire.track({ id: 'crank', label: 'Main crank', kind: 'digital', high: 'turning', low: 'still' });
      this.carriageTrack = wire.track({ id: 'carriage', label: 'Carriage place', kind: 'analog', min: 0, max: 7 });
      this.resultTrack = wire.track({ id: 'pentagons', label: 'Pentagons standing', kind: 'analog', min: 0, max: 4 });
      this.crankTrack.push(false);
      this.carriageTrack.push(0);
      this.resultTrack.push(0);
      this.result.changed.on(() => this.resultTrack?.push(this.result.pending().length));
    }
  }

  get busy(): boolean {
    return this.running || this.queue.length > 0 || this.result.busy;
  }

  /** The number on the setting dials. */
  setting(): number {
    return this.drums.reduceRight((v, d) => v * 10 + d.setting, 0);
  }

  value(): bigint {
    return this.result.valueBig();
  }

  /** Result windows, highest first. */
  windows(): string {
    return this.result
      .digits()
      .slice()
      .reverse()
      .join('');
  }

  // --- what the operator does (queued, timed) --------------------------------------------------

  setDial(place: number, digit: number): void {
    this.queue.push({ kind: 'set', place, digit });
    this.pump();
  }

  /** Turn the setting dials to a number (places beyond its digits to 0). */
  setNumber(n: number): void {
    const s = String(Math.max(0, Math.floor(n))).padStart(SETTING_PLACES, '0').slice(-SETTING_PLACES);
    for (let i = 0; i < SETTING_PLACES; i++) {
      const d = Number(s[SETTING_PLACES - 1 - i]);
      if (this.drums[i].setting !== d) this.queue.push({ kind: 'set', place: i, digit: d });
    }
    this.pump();
  }

  setPin(digit: number): void {
    this.queue.push({ kind: 'pin', digit });
    this.pump();
  }

  /** One turn of the crank (refused when the pin has met the stop). */
  turn(): void {
    this.queue.push({ kind: 'turn' });
    this.pump();
  }

  shiftTo(place: number): void {
    this.queue.push({ kind: 'shift', to: Math.max(0, Math.min(RESULT_PLACES - SETTING_PLACES, place)) });
    this.pump();
  }

  /** Look for standing pentagons and turn each by hand, lowest first, until none stands. */
  finishCarries(): void {
    this.queue.push({ kind: 'carries' });
    this.pump();
  }

  clear(): void {
    this.queue.push({ kind: 'clear' });
    this.pump();
  }

  /** The whole multiplication, as an operator works it: the multiplier's digits from the units up. */
  multiply(a: number, b: number): void {
    this.queue.push({ kind: 'note', fn: () => (this.stats.startedAt ??= this.sim.now) });
    this.clear();
    this.shiftTo(0);
    this.setNumber(a);
    const digits = String(Math.max(0, Math.floor(b)))
      .split('')
      .reverse()
      .map(Number);
    digits.forEach((d, k) => {
      if (k > 0) this.shiftTo(k);
      if (d === 0) return;
      this.setPin(d);
      for (let t = 0; t < d; t++) {
        this.turn();
        // a careful operator glances along the lid after every turn
        this.finishCarries();
      }
    });
    this.queue.push({ kind: 'note', fn: () => (this.stats.finishedAt = this.sim.now) });
    this.pump();
  }

  cancel(): void {
    this.queue = [];
  }

  // --- the queue ----------------------------------------------------------------------------------

  private pump(): void {
    if (this.running) return;
    const a = this.queue.shift();
    if (!a) {
      if (!this.result.busy) {
        this.doing = '';
        this.idle.emit();
      }
      return;
    }
    this.running = true;
    const done = (after: Time) =>
      this.sim.after(after, () => {
        this.running = false;
        this.result.afterSettled(() => this.pump());
      });
    switch (a.kind) {
      case 'note':
        a.fn();
        done(0);
        return;
      case 'set':
        this.doing = `set the ${PLACE[a.place]} dial to ${a.digit}`;
        this.sim.after(HAND.setDial, () => {
          this.drums[a.place].set(a.digit);
          this.stats.dialsSet++;
          this.changed.emit();
        });
        done(HAND.setDial);
        return;
      case 'pin':
        this.doing = `put the pin in hole ${a.digit} of the multiplier dial`;
        this.sim.after(HAND.pin, () => {
          // the ring is turned back home as the old pin comes out and the new one goes in
          this.ring.set(0);
          this.pin = a.digit;
          this.turnsOnPin = 0;
          this.stats.pins++;
          this.changed.emit();
        });
        done(HAND.pin);
        return;
      case 'turn': {
        if (this.pin !== null && this.turnsOnPin >= this.pin) {
          this.doing = 'the pin has met the stop: the crank will not turn';
          done(ms(200));
          return;
        }
        this.doing = `turn the crank (${this.turnsOnPin + 1}${this.pin !== null ? ` of ${this.pin}` : ''})`;
        const t0 = this.sim.now;
        this.crank.go(Math.round(this.crank.target) + 1, HAND.turn, 'inOut');
        this.ring.go(this.ring.target + 1, HAND.turn, 'inOut');
        for (const d of this.drums) d.angle.go(Math.round(d.angle.target) + 1, HAND.turn, 'inOut');
        this.crankTrack?.push(true);
        const digits = this.drums.map((d) => d.setting);
        this.result.add(digits, { offset: this.carriage, duration: HAND.turn });
        this.sim.at(t0 + HAND.turn, () => {
          this.crankTrack?.push(false);
          this.stats.turns++;
          this.turnsOnPin++;
          const standing = this.result.pending().length;
          this.crankTrack?.mark(t0, t0 + HAND.turn, `+${group(this.setting())}${this.carriage ? '×' + 10 ** this.carriage : ''}`, 1);
          this.result.afterSettled(() =>
            this.paper?.row({
              turn: this.stats.turns,
              pin: this.pin ?? '',
              place: this.carriage,
              adds: group(BigInt(this.setting()) * 10n ** BigInt(this.carriage)),
              windows: this.windows(),
              pentagons: standing ? this.result.pending().map((i) => PLACE[i] ?? i).join(', ') : '–',
            }),
          );
        });
        done(HAND.turn);
        return;
      }
      case 'shift': {
        const dist = Math.abs(a.to - this.carriage);
        if (dist === 0) {
          done(0);
          return;
        }
        this.doing = `shift the carriage to place ${a.to}`;
        const dur = dist * HAND.shift;
        this.carriageMotion.go(a.to, dur, 'inOut');
        this.sim.after(dur, () => {
          this.carriage = a.to;
          this.stats.shifts += dist;
          this.carriageTrack?.push(a.to);
          this.changed.emit();
        });
        done(dur);
        return;
      }
      case 'carries': {
        this.doing = 'look along the lid for a standing pentagon';
        this.sim.after(this.result.pending().length ? HAND.look : HAND.glance, () => {
          const p = this.result.pending();
          if (!p.length) {
            this.running = false;
            this.pump();
            return;
          }
          const i = p[0];
          this.doing = `turn the ${PLACE[i]} pentagon by hand: the carry the machine did not finish`;
          this.sim.after(HAND.hand, () => {
            this.result.completeCarry(i);
            this.stats.handCarries++;
            this.result.afterSettled(() => {
              this.running = false;
              // look again: the hand's carry may have turned another 9 to 0
              this.queue.unshift({ kind: 'carries' });
              this.pump();
            });
          });
        });
        return;
      }
      case 'clear':
        this.doing = 'set the result wheels to zero';
        this.sim.after(HAND.clear, () => {
          this.result.setDigits([]);
          this.pin = null;
          this.turnsOnPin = 0;
          this.changed.emit();
        });
        done(HAND.clear);
        return;
    }
  }

  static paperColumns() {
    return [
      { key: 'turn', label: 'Turn', predict: false },
      { key: 'pin', label: 'Pin', predict: false, hint: 'The multiplier digit: the crank stops after this many turns' },
      { key: 'place', label: 'Place', predict: false, hint: 'Where the carriage stands: 0 adds units into units, 1 adds them into tens…' },
      { key: 'adds', label: 'Adds', hint: 'The setting, shifted by the carriage' },
      { key: 'windows', label: 'Result windows' },
      { key: 'pentagons', label: 'Pentagons up', hint: 'Places whose carry the machine did not finish' },
    ];
  }

  state(): Record<string, string | number> {
    return {
      setting: group(this.setting()),
      carriage: `place ${this.carriage}`,
      'multiplier pin': this.pin === null ? 'none' : `${this.pin} (${this.turnsOnPin} turned)`,
      result: group(this.value()),
      'pentagons standing': this.result.pending().length,
      'crank turns': this.stats.turns,
      'carries finished by hand': this.stats.handCarries,
    };
  }
}

const PLACE = ['units', 'tens', 'hundreds', 'thousands', 'ten thousands', 'hundred thousands', 'millions', 'ten millions', '10⁸', '10⁹', '10¹⁰', '10¹¹', '10¹²', '10¹³', '10¹⁴', '10¹⁵'];

/**
 * The routing office (headless). A clerk reads the telegram's address and the
 * clock, sets the board's three switches (Lyon, Marseille, after closing), and
 * the relays decide: the lamp for the right line lights by itself. The clerk
 * reads the lamp and hands the telegram to that line's operator, or keeps it
 * till morning if the hold lamp lights. The board remembers nothing: setting
 * the switches for the next telegram puts out the last one's lamp.
 *
 * The office, its lines, cities and hours are a scenario made to carry the
 * routing rule (named in the Then panel), not a particular historical office.
 */
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { hours, ms, sec, type Time } from '../../core/time';
import type { Breadboard } from '../../parts/breadboard';
import type { LineSender } from '../../parts/office';

export const CITIES = ['Lyon', 'Marseille', 'Bordeaux', 'Lille', 'Strasbourg', 'Nantes', 'Rouen'] as const;
/** The south line's offices open at 8 in the morning and close at 9 at night (assumed). */
export const OPENS = 8;
export const CLOSES = 21;

/** The clerk's pace (assumed): reading the address and the clock, throwing each switch, looking at the lamps. */
export const CLERK = { read: sec(4), perSwitch: sec(1.2), look: sec(1.5), handOver: sec(2) };

export type Route = 'south' | 'hold' | 'other';
export type OfficePhase = 'waiting' | 'reading' | 'setting' | 'looking' | 'no lamp' | 'two lamps' | 'held' | 'sending' | 'sent';

export interface Routed {
  /** When the last switch was thrown. */
  setAt: Time;
  /** How long the relays took to settle after it, ms. */
  settleMs: number;
  destination: string;
  route: Route | null;
  /** Your telegram (true) or the next one on the desk. */
  yours: boolean;
}

export function afterClosing(hourOfDay: number): boolean {
  return hourOfDay >= CLOSES || hourOfDay < OPENS;
}

export function lineName(route: Route, destination: string): string {
  return route === 'other' ? `the line to ${destination}` : 'the south line (Lyon, Marseille)';
}

export class RoutingOffice {
  destination = 'Marseille';
  phase: OfficePhase = 'waiting';
  route: Route | null = null;
  readonly routed: Routed[] = [];
  readonly changed = new Emitter<void>();
  /** After your telegram goes, the clerk sets the board for the next one on the desk. */
  nextDestination = 'Lille';
  private timers: EventHandle[] = [];
  private pendingChars: number | undefined;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    private readonly board: Breadboard,
    private readonly sender: LineSender,
  ) {
    sender.done.on(() => {
      if (this.phase !== 'sending') return;
      this.setPhase('sent');
      // the next telegram on the desk: the clerk sets the board for it, and your lamp goes out
      this.after(sec(20), () => this.decide(this.nextDestination, false), 'the clerk takes the next telegram');
    });
  }

  setDestination(d: string): void {
    this.destination = d;
    this.changed.emit();
  }

  get busy(): boolean {
    return ['reading', 'setting', 'looking', 'sending', 'held'].includes(this.phase);
  }

  /** The switches as the clerk sets them: city is Lyon, city is Marseille, it is after closing. */
  wanted(destination: string, t: Time = this.sim.now): boolean[] {
    const h = this.sim.timeOfDay(t) ?? 12;
    return [destination === 'Lyon', destination === 'Marseille', afterClosing(h)];
  }

  /** The whole job for your telegram: read, set the switches, read the lamp, send (or hold). */
  handle(maxChars?: number): void {
    if (this.busy) return;
    this.pendingChars = maxChars;
    this.decide(this.destination, true);
  }

  private setPhase(p: OfficePhase): void {
    this.phase = p;
    this.changed.emit();
  }

  private after(dt: Time, fn: () => void, label: string): void {
    this.timers.push(this.sim.after(dt, fn, label));
  }

  /** Read the address, set the switches one by one, then look at the lamps. */
  private decide(destination: string, yours: boolean): void {
    if (yours) {
      this.setPhase('reading');
      this.route = null;
    }
    this.after(
      CLERK.read,
      () => {
        if (yours) this.setPhase('setting');
        const want = this.wanted(destination);
        let t = 0;
        want.forEach((v, i) => {
          if (this.board.switches[i] && this.board.switches[i].sw.closed !== v) {
            t += CLERK.perSwitch;
            this.after(t, () => this.board.setSwitch(i, v), `the clerk ${v ? 'closes' : 'opens'} switch ${this.board.switches[i].label}`);
          }
        });
        const setAt = () => this.sim.now;
        this.after(t, () => this.watchSettle(setAt(), destination, yours), 'the relays answer');
      },
      `the clerk reads the address: ${destination}`,
    );
  }

  /** Measure how long the relays take after the last switch, then the clerk looks. */
  private watchSettle(setAt: Time, destination: string, yours: boolean): void {
    const poll = () => {
      if (!this.board.settled && this.sim.now - setAt < ms(500)) {
        this.timers.push(this.sim.after(ms(0.5), poll, 'relays moving'));
        return;
      }
      const settleMs = (this.sim.now - setAt) / 1000;
      const lit = [0, 1, 2].filter((i) => this.board.lamps[i] && this.board.lit(i));
      const route: Route | null = lit.length === 1 ? (['south', 'hold', 'other'] as const)[lit[0]] : null;
      this.routed.push({ setAt, settleMs, destination, route, yours });
      this.changed.emit();
      if (yours) this.after(CLERK.look, () => this.act(route, lit.length, destination), 'the clerk reads the lamps');
    };
    poll();
  }

  private act(route: Route | null, lit: number, destination: string): void {
    if (!route) {
      this.setPhase(lit === 0 ? 'no lamp' : 'two lamps');
      return;
    }
    this.route = route;
    const sw = this.board.switches.map((s) => `${s.label}=${s.sw.closed ? 1 : 0}`).join(' ');
    this.courier.record('route', 'machine', 'the relay board', `lamp ${route === 'south' ? 1 : route === 'hold' ? 2 : 3} lit (${this.board.lamps[route === 'south' ? 0 : route === 'hold' ? 1 : 2].caption}); switches ${sw}`);
    if (route === 'hold') {
      this.courier.record('hold', 'person', 'the clerk', `held in the pigeonhole for the south line until ${String(OPENS).padStart(2, '0')}:00`);
      this.setPhase('held');
      // at opening time the clerk takes it out and sets the board again: the board did not remember
      const h = this.sim.timeOfDay() ?? 0;
      const wait = ((OPENS - h + 24) % 24 || 24) * hours(1);
      this.after(wait, () => {
        this.phase = 'waiting';
        this.decide(destination, true);
      }, 'the south line opens');
      return;
    }
    this.courier.record('hold', 'person', 'the clerk', `on the desk, then handed to the operator of ${lineName(route, destination)}`);
    this.after(CLERK.handOver, () => {
      this.setPhase('sending');
      this.sender.send(lineName(route, destination), this.pendingChars);
      if (!this.sender.sending) this.setPhase('sent');
    }, 'the clerk hands the telegram over');
  }

  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    this.sender.stop();
    if (this.busy) this.setPhase('waiting');
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.changed.clear();
  }
}

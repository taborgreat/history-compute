/**
 * The telegram desk: how the shared message goes through a telegraph circuit,
 * and who does each step (spec 1.5, 2.2b). Headless.
 *
 *  encode   a person: the operator turns each letter into dots and dashes with his hand
 *  send     the machine: the key and battery put current pulses on the line
 *  carry    the machine: the line (and the relay, which repeats it)
 *  hold     v1 the machine: the register's embossed strip; v2/v3 a person: the clerk's pencilled blank
 *  decode   a person: the clerk, by ear (v2, v3) or by eye from the strip (v1)
 *  deliver  a person: a messenger boy walks it to the door
 *  understand  a person: your friend reads it
 *
 * Line chatter: what comes down the wire before the operator starts the
 * telegram (trying the key, calling the other office) is not copied into it.
 * The telegram starts with the first letter keyed that is its first letter,
 * and ends with its last.
 */
import type { Courier, Message } from '../../contracts/thread';
import { isSpace } from '../../codes';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { Clerk, Sender } from './operator';

export type DeskPhase = 'waiting' | 'sending' | 'finishing' | 'with the boy' | 'delivered' | 'nothing came';

export interface DeskOptions {
  /** 'the key and battery', 'the pole changer and transmitter' */
  sendWho: string;
  carryWho(): string;
  carryForm(): string;
  holdBy: 'person' | 'machine';
  holdWho: string;
  holdForm(): string;
  /** How long the clerk takes to finish the copy (count the words, enter the time, envelope it), µs. */
  finishTime: Time;
  /** From the receiving office to your friend's door, km. */
  deliverKm: number;
}

/** Letters keyed by the operator, as the far clerk's copy may lag them by the relays' delay: allowance, µs. */
const CHAIN_ALLOWANCE = ms(60);

export class TelegramDesk {
  phase: DeskPhase = 'waiting';
  /** What this visit's clerk has written into the message. */
  receivedHere = '';
  /** Line chatter he heard but did not copy. */
  chatter = '';
  copiedAt: Time | null = null;
  boyDeparts: Time | null = null;
  boyArrives: Time | null = null;
  deliveredAt: Time | null = null;
  readonly changed = new Emitter<DeskPhase>();
  private check: EventHandle | null = null;
  private offs: (() => void)[] = [];
  private finishing = false;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    private readonly sender: Sender,
    private readonly clerk: Clerk,
    private readonly opts: DeskOptions,
  ) {
    clerk.ear.hasPrior = () => (this.courier.message?.received.length ?? 0) > 0;
    this.offs.push(
      sender.advanced.on(() => this.onSent()),
      clerk.wrote.on((w) => this.onWritten(w.text, w.t0)),
    );
    // a telegram already all sent and copied here but not yet delivered: the boy still has to take it
    const m = courier.message;
    if (m && courier.allSent && m.received.length > 0 && !hasStep(m, 'deliver')) this.finish();
  }

  /** The words in the message as sent. */
  get message(): Message | null {
    return this.courier.message;
  }

  /** Re-attach the clerk after the instruments were rebuilt. */
  dispose(): void {
    for (const off of this.offs) off();
    this.sim.cancel(this.check);
    this.changed.clear();
  }

  private setPhase(p: DeskPhase): void {
    if (p === this.phase) return;
    this.phase = p;
    this.changed.emit(p);
  }

  private onSent(): void {
    const c = this.courier;
    if (this.phase === 'waiting' || this.phase === 'nothing came') this.setPhase('sending');
    c.record('encode', 'person', 'the operator', this.sender.form);
    c.record('send', 'machine', this.opts.sendWho, `current pulses: ${this.sender.form}`);
    if (this.sender.finishedAt !== null) this.waitForClerk();
  }

  private inTelegram(t0: Time): boolean {
    const s = this.sender;
    if (s.startedAt === null || t0 < s.startedAt - 1) return false;
    return s.finishedAt === null || t0 <= s.finishedAt + CHAIN_ALLOWANCE;
  }

  private onWritten(text: string, t0: Time): void {
    if (!this.inTelegram(t0) || this.phase === 'delivered' || this.phase === 'with the boy') {
      this.chatter += text;
      return;
    }
    const c = this.courier;
    const before = c.message?.received ?? '';
    // no space at the very start, and never two
    if (text.startsWith(' ') && (before === '' || before.endsWith(' '))) text = text.slice(1);
    if (!text) return;
    c.receive(text);
    this.receivedHere += text;
    this.copiedAt ??= this.sim.now;
    c.record('carry', 'machine', this.opts.carryWho(), this.opts.carryForm());
    c.record('hold', this.opts.holdBy, this.opts.holdWho, this.opts.holdForm());
    c.record('decode', 'person', this.clerk.who, this.receivedHere);
  }

  /** The operator has sent the last letter: when the clerk has finished copying, he finishes the telegram. */
  private waitForClerk(): void {
    if (this.finishing || this.check) return;
    const look = () => {
      this.check = null;
      const quiet = this.sim.now - this.clerk.lastHeard;
      if (this.clerk.queued > 0 || quiet < sec(2)) {
        this.check = this.sim.after(sec(1), look, 'the clerk is still copying');
        return;
      }
      this.finish();
    };
    this.check = this.sim.after(sec(2), look, 'the clerk listens for more');
  }

  private finish(): void {
    if (this.finishing) return;
    const m = this.courier.message;
    if (!m || m.received.length === 0) {
      this.setPhase('nothing came');
      return;
    }
    this.finishing = true;
    this.setPhase('finishing');
    this.sim.after(
      this.opts.finishTime,
      () => {
        this.boyDeparts = this.sim.now;
        this.boyArrives = this.sim.now + travelTime(this.opts.deliverKm, 'messenger-boy');
        this.setPhase('with the boy');
        this.sim.at(
          this.boyArrives,
          () => {
            const c = this.courier;
            this.deliveredAt = this.sim.now;
            c.record('deliver', 'person', 'a messenger boy', 'the telegram, written out on a blank, in an envelope');
            c.record('understand', 'person', 'your friend', c.message?.received ?? '');
            this.setPhase('delivered');
          },
          'the messenger boy knocks',
        );
      },
      'the clerk hands the envelope to the boy',
    );
  }
}

function hasStep(m: Message, step: string): boolean {
  return m.trail.some((t) => t.step === step);
}

/** Does the text still have something a key can send? */
export function hasKeyable(text: string): boolean {
  return Array.from(text).some((c) => !isSpace(c));
}

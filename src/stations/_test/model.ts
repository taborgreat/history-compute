/**
 * The dev bench for Gate 1 (spec 7.4): a battery, a key and a lamp, plus a
 * dummy adapter that walks the message through all ten steps, one a second.
 * Not on the Map, not in the Reading. Open it at #/bench/_test.
 */
import { STEPS, type Step, type StationAdapter, type Unit } from '../../contracts/thread';
import type { ModelContext, StationModel } from '../../contracts/station';
import { Circuit } from '../../core/circuit';
import { boolSignal } from '../../core/signal';
import { sec } from '../../core/time';

export interface TestModel extends StationModel {
  circuit: Circuit;
  key: ReturnType<Circuit['switch']>;
  battery: ReturnType<Circuit['battery']>;
  lamp: ReturnType<Circuit['lamp']>;
  press(down: boolean): void;
}

const WHO: Record<Step, [by: 'person' | 'machine', who: string]> = {
  write: ['person', 'the writer'],
  encode: ['machine', 'the test encoder'],
  send: ['machine', 'the key'],
  carry: ['machine', 'the wire'],
  route: ['machine', 'the switch'],
  hold: ['machine', 'the store'],
  deliver: ['person', 'a messenger'],
  decode: ['machine', 'the test decoder'],
  understand: ['person', 'your friend'],
  reply: ['person', 'your friend'],
};

export function createTestModel(ctx: ModelContext): TestModel {
  const { sim, courier, wire, paper } = ctx;
  const c = new Circuit(sim, 'test loop');
  const plus = c.node('battery +');
  const keyed = c.node('after key');
  const battery = c.battery('battery', plus, c.gnd, 6, 0.05);
  const key = c.switch('key', plus, keyed, false);
  const lamp = c.lamp('lamp', keyed, c.gnd, 12, 3);

  const lit = boolSignal(sim, 'lamp lit', false);
  lamp.changed.on(() => lit.set(lamp.brightness > 0.5));
  wire.span = sec(8);
  wire.track({ id: 'lamp', label: 'Lamp current', kind: 'digital', high: 'on', low: 'off' }).bind(lit);
  const current = wire.track({ id: 'i', label: 'Loop current', kind: 'analog', unit: 'A', min: 0, max: 0.6 });
  c.solved.on(() => current.push(lamp.current));

  paper.define('Message steps', [
    { key: 'step', label: 'Step' },
    { key: 'by', label: 'By' },
    { key: 'who', label: 'Who' },
    { key: 'form', label: 'Form' },
  ]);

  const encode = (text: string): Unit[] =>
    Array.from(text).map((ch) => ({ char: ch, code: ch.charCodeAt(0).toString(2).padStart(8, '0'), kind: 'char' }));

  const adapter: StationAdapter = {
    does: Object.fromEntries(STEPS.map((s) => [s, WHO[s][0]])) as Record<Step, 'person' | 'machine'>,
    code: 'test bytes',
    encode,
    decode: (units) => units.map((u) => u.char).join(''),
    carry(opts = {}) {
      const text = courier.remaining();
      const n = Math.min(opts.maxChars ?? Infinity, Array.from(text).length);
      const part = Array.from(text).slice(0, n).join('');
      const form = encode(part).map((u) => u.code).join(' ');
      const finishes = n === Array.from(text).length;
      // every chunk is encoded, sent, carried, routed, held and decoded; only the
      // last one is delivered, understood and answered
      const steps: Step[] = finishes
        ? ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand', 'reply']
        : ['encode', 'send', 'carry', 'route', 'hold', 'decode'];
      steps.forEach((step, i) => {
        sim.after(sec(i + 1), () => {
          const [by, who] = WHO[step];
          if (step === 'send') {
            key.set(true);
            sim.after(sec(0.5), () => key.set(false));
            courier.advance(n);
          }
          if (step === 'decode') courier.receive(part);
          if (step === 'reply') {
            paper.row({ step, by, who, form: 'Got it.' });
            courier.reply('Got it.', 'person', who);
            return;
          }
          const f = step === 'encode' || step === 'send' || step === 'carry' ? form : part;
          courier.record(step, by, who, f);
          paper.row({ step, by, who, form: f });
        }, `step ${step}`);
      });
    },
  };

  return {
    adapter,
    circuit: c,
    battery,
    key,
    lamp,
    press(down) {
      key.set(down);
    },
    state: () => ({ key: key.closed ? 'closed' : 'open', 'lamp current (A)': +lamp.current.toFixed(3), lit: lit.value }),
  };
}

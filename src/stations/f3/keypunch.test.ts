/**
 * F3's keypunch on the keyboard part (K-7): the 026's combination keyboard
 * with its FORTRAN keytops, every column keyed on its real key (figures with
 * NUM held), FEED and REL pressed for the card, the keys clickable; and the
 * 026 manual's own speeds for feeding, skipping and release.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { CARD_ROWS, readCard } from '../../codes/card';
import { FEED_US, Keypunch, releaseUs, SKIP_US } from './keypunch';

function keypunch() {
  const sim = new Sim();
  const kp = new Keypunch(sim);
  const keys: string[] = [];
  kp.keyboard.pressed.on((e) => keys.push(e.shifts.length ? `${e.shifts.join('+')}+${e.key.id}` : e.key.id));
  return { sim, kp, keys };
}

describe('F3 · the keypunch’s keyboard is the 026’s', () => {
  it('a FORTRAN line keyed on the combination keyboard: letters plain, figures and = with NUM held, the card fed and released by its keys', () => {
    const { sim, kp, keys } = keypunch();
    expect(kp.keyboard.layout.id).toBe('ibm-026-fortran');
    kp.feed('the keypunch operator');
    sim.runFor(ms(250));
    for (const ch of 'DO 20 K=1') {
      kp.key(ch, 'the keypunch operator');
      sim.runFor(ms(360));
    }
    expect(kp.text).toBe('DO 20 K=1');
    const card = kp.release('the keypunch operator')!;
    sim.runToIdle();
    const columns = Array.from({ length: 80 }, (_, c) => card.column(c).map((i) => CARD_ROWS[i]));
    expect(readCard(columns, '026-fortran').trimEnd()).toBe('DO 20 K=1');
    // 2 is on I and 0 on the / key, = on the # @ key (FORTRAN: = '), 1 on U: each with NUM held
    expect(keys).toEqual([
      'feed',
      'D',
      'O',
      'space',
      'num',
      'figs+I',
      'num',
      'figs+k20',
      'space',
      'K',
      'num',
      'figs+k40',
      'num',
      'figs+U',
      'rel',
    ]);
    expect(kp.keyboard.isDown('num')).toBe(false);
  });

  it('a key clicked on the keyboard punches in the shift it is in: J, and with NUM held, 4', () => {
    const { kp } = keypunch();
    kp.pressKey('J', true); // no card yet: the key goes down, nothing is punched
    kp.pressKey('J', false);
    expect(kp.strokes).toBe(0);
    kp.feed('you');
    kp.pressKey('J', true);
    kp.pressKey('J', false);
    kp.pressKey('num', true);
    kp.pressKey('J', true);
    kp.pressKey('J', false);
    kp.pressKey('num', false);
    kp.pressKey('space', true);
    expect(kp.text).toBe('J4 ');
  });

  it('the 026’s speeds: a card into column 1 in a quarter second, skipping and release at 80 columns a second', () => {
    expect(FEED_US).toBe(ms(250));
    expect(SKIP_US).toBe(ms(12.5));
    expect(releaseUs(30)).toBe(ms(625));
    expect(releaseUs(80)).toBe(ms(12.5));
    const { sim, kp } = keypunch();
    const lines = ['      READ 12', '   12 FORMAT (I5)'];
    let done = -1;
    const end = kp.punchCards(lines, 'the keypunch operator', () => (done = sim.now), ms(360));
    expect(end - sim.now).toBe(Keypunch.timeFor(lines, ms(360)));
    sim.runToIdle();
    expect(done).toBe(end);
    expect(kp.cards).toBe(2);
  });
});

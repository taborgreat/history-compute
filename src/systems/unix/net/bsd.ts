/**
 * 4.2BSD (Berkeley, August 1983) as the bench runs it: the Unix system's
 * '4.3bsd' edition (the Seventh Edition's programs and words on a
 * VAX-11/780, with Berkeley's scheduler and a 100 Hz clock) given 4.2BSD's
 * own name and date. Its `id` stays '4.3bsd' because the Unix system tests
 * the id for the V7-style formats of /etc/ttys and utmp, which 4.2BSD
 * shared.
 *
 * What differs between them that matters for sockets is not in the edition
 * but in the socket layer's options (inet.ts): 4.2BSD's gethostbyname read
 * /etc/hosts (the resolver library came with 4.3BSD, 1986), and its TCP
 * buffers were 2048 bytes (4.3BSD: 4096).
 *
 * Erase and kill are BACKSPACE and ^U here: 4.2BSD's defaults were still #
 * and @ (the Model 33's), which people changed with stty in their .login;
 * a message with an @ in it would otherwise be thrown away as it is typed.
 */
import type { CalendarDate } from '../../../core/calendar';
import { EDITIONS, type Edition } from '../editions';

export function bsdEdition(name: string, year: number, calendar: CalendarDate, over: Partial<Edition> = {}): Edition {
  const base = EDITIONS['4.3bsd'];
  return {
    ...base,
    name,
    year,
    calendar,
    chars: { ...base.chars, erase: '\b', kill: '\u0015' },
    ...over,
  };
}

/** 4.2BSD, a working day in its first autumn. */
export const BSD42: Edition = bsdEdition('4.2BSD', 1983, { year: 1983, month: 10, day: 12 });

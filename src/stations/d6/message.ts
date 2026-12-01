/**
 * The mission's intercepted message, and the way a German teleprinter
 * operator typed a message for the Tunny link.
 *
 * The message is MADE UP for the Bench (named in the Then panel): a long
 * situation report of the kind the Tunny links carried between the German
 * Army's high commands (strength returns, supply states, the day's
 * situation), written in English so you can read the break. Real messages
 * ran to thousands of characters; Colossus's statistics need that length.
 *
 * The operator's habit is real: German teleprinter operators doubled their
 * shift characters (two figure shifts, two letter shifts), and the repeats
 * were one of the things that made ΔP lean toward dots (General Report on
 * Tunny; Wikipedia, "Cryptanalysis of the Lorenz cipher": "telegraphists
 * often repeated shift characters").
 */
import { combinationOf, ita2Encoder, ITA2_FIGS, ITA2_LTRS } from '../../codes';
import { Rng } from '../../core/rng';

/** The made-up report: sectors, strengths, supplies, and the order that must be read before dawn. */
function report(): string {
  const r = new Rng(1944);
  const n = (a: number, b: number) => a + r.int(b - a + 1);
  const grid = () => `${n(10, 99)}${n(10, 99)}`;
  const pick = <T>(xs: readonly T[]) => xs[r.int(xs.length)];
  const enemy = [
    'ENEMY PATROLS ACTIVE BY NIGHT',
    'ENEMY ARTILLERY FIRE ON THE ROADS BEHIND THE LINE',
    'NO ENEMY ACTIVITY OF NOTE',
    'ENEMY AIR ATTACKS ON THE RAILWAY',
    'ENEMY TANKS SEEN MOVING NORTH',
    'ENEMY BRIDGING EQUIPMENT SEEN AT THE RIVER',
  ];
  const state = ['HOLDING', 'DUG IN', 'RELIEVED BY NIGHT', 'MOVING UP', 'IN RESERVE'];
  const parts: string[] = [];
  parts.push(`SITUATION REPORT FOR THE TWENTY FOUR HOURS TO 1800 HOURS. ALL TIMES ARE LOCAL. GRID REFERENCES ARE TO SHEET ${n(10, 40)}.`);
  for (let s = 1; s <= 20; s++) {
    const reg = n(100, 999);
    parts.push(
      `SECTOR ${s}. REGIMENT ${reg} ${pick(state)} ON THE LINE ${grid()} TO ${grid()}. ` +
        `STRENGTH ${n(20, 90)} OFFICERS AND ${n(900, 2400)} MEN, ${n(2, 40)} TANKS READY AND ${n(1, 12)} IN REPAIR, ${n(8, 60)} GUNS. ` +
        `FUEL ${n(40, 400)} CUBIC METRES. AMMUNITION ${n(30, 300)} TONS, ${n(1, 5)} DAYS AT THE PRESENT RATE. ` +
        `${pick(enemy)}. LOSSES ${n(0, 40)} KILLED AND ${n(0, 120)} WOUNDED. ` +
        `REQUESTS ${n(2, 30)} LORRIES AND ${n(100, 900)} ROUNDS FOR THE ${n(10, 21)} CM GUNS.`,
    );
  }
  parts.push(
    'ORDERS FOR TOMORROW. THE RESERVE DIVISION IS TO ASSEMBLY AREA ' +
      `${grid()} BY 0300 HOURS. THE COUNTERATTACK ON HILL 412 BEGINS AT 0530 HOURS AFTER ` +
      `${n(15, 40)} MINUTES OF ARTILLERY FIRE. ALL UNITS TO REPORT READY BY 0500 HOURS. END OF REPORT.`,
  );
  return parts.join(' ');
}

/** The intercepted message the mission asks you to read (about 7,000 characters). */
export const INTERCEPT_TEXT = report();

/** The time in the message by which it must have been read: the counterattack, 05:30. */
export const DEADLINE_HOURS = 5.5;

/**
 * The combinations a German operator's teleprinter sent for a text: ITA2 from
 * the keys, with every shift typed twice (the operators' habit). The machine
 * starts in letters (a letter shift first, ITU-T S.1 §4.4).
 */
export function operatorTyping(text: string): { codes: number[]; chars: number[] } {
  const enc = ita2Encoder();
  const codes: number[] = [];
  /** For each code sent, which character of the text it belongs to (−1 for a shift or a code that carries none). */
  const chars: number[] = [];
  const cps = Array.from(text);
  cps.forEach((ch, i) => {
    for (const u of enc.encode(ch)) {
      const c = combinationOf(u);
      const shift = c === ITA2_FIGS || c === ITA2_LTRS;
      codes.push(c);
      chars.push(shift ? -1 : i);
      if (shift) {
        codes.push(c);
        chars.push(-1);
      }
    }
  });
  return { codes, chars };
}

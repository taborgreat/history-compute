/**
 * Programs for the PDP-8, as PAL source (assembled by pal.ts into the words a
 * person would toggle in, or punch on a RIM tape).
 *
 *  - RIM: DEC's read-in-mode loader for the Teletype's reader (DEC-08-LRAA;
 *    the Users Handbook F-85, Appendix 6), toggled in at 7756–7775.
 *  - HI: prints HI, one character after the other, with no loop (written for
 *    this bench: what you toggle in by hand at F1).
 *  - MESSAGE: prints the characters stored one to a word from 0300 until a
 *    zero word, with a loop and auto-index register 10 (written for this
 *    bench; F1's auto-carry toggles it in with the message, F2's mission
 *    rewrites the HI program this way).
 *  - ECHO: reads each character from the keyboard or the tape reader and
 *    prints it (written for this bench; it lists an ASCII tape punched at A7).
 */
import { assemble, type PalResult } from './pal';

export interface Pdp8Program {
  id: string;
  title: string;
  /** Where it came from. */
  source: string;
  pal: string;
}

export const RIM_PAL = `/ RIM LOADER, LOW-SPEED (TELETYPE) READER
/ DEC-08-LRAA: TOGGLE IT IN AT 7756, START AT 7756
*7756
BEG,    KCC             / CLEAR AC AND THE KEYBOARD FLAG
        KSF             / A CHARACTER IN?
        JMP .-1         / NO: WAIT
        KRB             / READ IT, CLEAR THE FLAG
        CLL RTL         / CHANNEL 8 TO THE SIGN, ...
        RTL
        SPA             / CHANNEL 8 PUNCHED: LEADER
        JMP BEG+1       / SO WAIT FOR THE NEXT
        RTL             / SIX BITS UP; CHANNEL 7 INTO THE LINK
        KSF             / THE SECOND CHARACTER IN?
        JMP .-1
        KRS             / OR IT IN
        SNL             / LINK SET: AN ADDRESS
        DCA I TEMP      / NO: DATA, STORE IT
        DCA TEMP        / YES: KEEP THE ADDRESS
        JMP BEG
TEMP,   0
$
`;

export const HI_PAL = `/ PRINT HI ON THE TELETYPE: NO LOOP, NO NAMES WHEN TOGGLED IN
*200
START,  CLA CLL         / CLEAR THE AC AND THE LINK
        TAD LETH        / THE CODE FOR H
        TLS             / PRINT IT
        TSF             / PRINTED YET?
        JMP .-1         / NO: WAIT
        CLA
        TAD LETI        / THE CODE FOR I
        TLS
        TSF
        JMP .-1
        HLT             / DONE
LETH,   "H
LETI,   "I
$
`;

/** The message printer; the message itself goes at MSG (0300), one character to a word, then a zero word. */
export const MESSAGE_PAL = `/ PRINT THE MESSAGE STORED FROM 0300, ONE CHARACTER
/ TO A WORD, UNTIL A ZERO WORD
*200
START,  CLA CLL
        TAD PTR         / WHERE THE MESSAGE STARTS, LESS ONE
        DCA 10          / INTO AUTO-INDEX REGISTER 10
NEXT,   TAD I 10        / THE NEXT CHARACTER (10 GOES UP FIRST)
        SNA             / ZERO?
        HLT             / YES: THE END
        TLS             / NO: PRINT IT
        TSF             / PRINTED YET?
        JMP .-1         / NO: WAIT
        CLA
        JMP NEXT        / AND ROUND AGAIN
PTR,    MSG-1
MSG=300
$
`;

export const ECHO_PAL = `/ ECHO: PRINT EVERY CHARACTER FROM THE KEYBOARD OR THE READER
*200
START,  KCC             / CLEAR THE KEYBOARD FLAG
LOOK,   KSF             / A CHARACTER?
        JMP LOOK        / NO: LOOK AGAIN
        KRB             / READ IT
        TLS             / PRINT IT
        TSF
        JMP .-1
        JMP LOOK
$
`;

/** F2's mission: the print program rewritten with labels and a loop (the message as character constants). */
export const LOOP_PAL = `/ PRINT A MESSAGE WITH A LOOP
*200
START,  CLA CLL
        TAD PTR         / WHERE THE MESSAGE STARTS, LESS ONE
        DCA 10          / INTO AUTO-INDEX REGISTER 10
NEXT,   TAD I 10        / THE NEXT CHARACTER
        SNA             / ZERO: THE END?
        HLT
        TLS             / PRINT IT
        TSF             / WAIT UNTIL IT HAS GONE
        JMP .-1
        CLA
        JMP NEXT        / ROUND AGAIN
PTR,    MSG-1
MSG,    "H
        "E
        "L
        "L
        "O
        0
$
`;

export const RIM: Pdp8Program = { id: 'rim', title: 'RIM loader (Teletype reader)', source: 'DEC-08-LRAA; PDP-8 Users Handbook F-85 (1966), Appendix 6', pal: RIM_PAL };
export const HI: Pdp8Program = { id: 'hi', title: 'Print HI (no loop)', source: 'written for this bench', pal: HI_PAL };
export const MESSAGE: Pdp8Program = { id: 'message', title: 'Print the message from 0300', source: 'written for this bench', pal: MESSAGE_PAL };
export const ECHO: Pdp8Program = { id: 'echo', title: 'Echo the keyboard or the reader', source: 'written for this bench', pal: ECHO_PAL };
export const LOOP: Pdp8Program = { id: 'loop', title: 'Print a message with a loop', source: 'written for this bench', pal: LOOP_PAL };

export const PDP8_PROGRAMS: readonly Pdp8Program[] = [HI, MESSAGE, ECHO, RIM];

/** Where MESSAGE expects the message. */
export const MESSAGE_AT = 0o300;

const cache = new Map<string, PalResult>();

/** A program assembled (cached). */
export function assembled(p: Pdp8Program | string): PalResult {
  const src = typeof p === 'string' ? p : p.pal;
  let r = cache.get(src);
  if (!r) cache.set(src, (r = assemble(src)));
  return r;
}

/** The words of a program as (address, value) pairs, in order. */
export function programWords(p: Pdp8Program | string): { addr: number; value: number }[] {
  return assembled(p).words.map((w) => ({ addr: w.addr, value: w.value }));
}

/**
 * Runs of consecutive words (each run is toggled in with one LOAD ADDRESS and
 * then DEPOSIT after DEPOSIT, the PC stepping on by itself).
 */
export function runsOf(words: readonly { addr: number; value: number }[]): { at: number; values: number[] }[] {
  const sorted = [...words].sort((a, b) => a.addr - b.addr);
  const runs: { at: number; values: number[] }[] = [];
  for (const w of sorted) {
    const last = runs[runs.length - 1];
    if (last && last.at + last.values.length === w.addr) last.values.push(w.value);
    else runs.push({ at: w.addr, values: [w.value] });
  }
  return runs;
}

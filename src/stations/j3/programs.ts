/**
 * J3's programs for the Altair, all written for this bench (none copied):
 *
 *  - LIGHTS: one light running back and forth across the high address
 *    lights. The address lights show the address bus, so a loop that keeps
 *    reading from an address whose high byte is the pattern keeps those lights
 *    lit (the old front-panel trick). Not "Kill the Bit": no game, no input.
 *  - HELLO: prints HELLO on the Teletype through the 88-SIO, short enough to
 *    toggle in.
 *  - LOADER: a bootstrap loader in the manner of MITS's (toggled in at 0,
 *    reading a program from paper tape through the 88-SIO), but the bench's
 *    own: it skips the tape's blank leader, stores every row from 0100H until
 *    a set number of pages has come in, and jumps to 0100H.
 *
 * Altair people worked in octal: the switches and lights are grouped in
 * threes. The listings give each byte in octal and hex.
 */
import { assemble8080 } from '../../systems/cpu/machines/i8080-asm';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';
import { PaperTape } from '../../parts/paper-tape/model';
import { BASIC_PAGES, basicBytes } from './basic';

export interface AltairProgram {
  id: 'lights' | 'hello' | 'loader';
  title: string;
  source: string;
  /** Where it goes and where it starts. */
  at: number;
}

export const LIGHTS_SOURCE = `; The bench's light show for the Altair (my own program): one light runs
; back and forth across the high address lights, A8 to A15. The address
; lights show the address bus; LDAX D reads from the address in DE, so while
; the loop reads, the bus (and the lights) show D, the pattern.
        ORG 0
START:  LXI D,0100H     ; D: the pattern, one light (A8); E: 0
        MVI H,0         ; H: which way it moves (0: left, 1: right)
STEP:   IN 0FFH         ; the sense switches (A15-A8 up): how long a step lasts
        ORI 10H         ; at least 16 rounds
        MOV B,A
DELAY:  LDAX D          ; read from the pattern's address: the lights show it
        LDAX D
        LDAX D
        LDAX D
        DCR C
        JNZ DELAY       ; 256 times round
        DCR B
        JNZ DELAY
        MOV A,H
        ORA A
        MOV A,D
        JNZ RIGHT
        RLC             ; one place left, toward A15
        MOV D,A
        CPI 80H
        JNZ STEP
        INR H           ; at A15: turn round
        JMP STEP
RIGHT:  RRC             ; one place right, toward A8
        MOV D,A
        CPI 01H
        JNZ STEP
        DCR H           ; at A8: turn round
        JMP STEP
        END START
`;

export const HELLO_SOURCE = `; Print HELLO on the Teletype (my own program, short enough to toggle in).
; The 88-SIO: status at port 0 (bit 7 low: ready to send), data at port 1.
        ORG 0
START:  LXI H,MSG
NEXT:   IN 0            ; the 88-SIO's status
        RLC             ; bit 7 (not ready) into the carry
        JC NEXT
        MOV A,M
        ORA A
        JZ DONE         ; 00H: the end
        OUT 1           ; to the Teletype
        INX H
        JMP NEXT
DONE:   HLT
MSG:    DB 'HELLO',0DH,0AH,0
        END START
`;

/** The loader's source for a tape of `pages` pages (the operator sets the last byte of CPI for the tape, as MITS's loaders had a byte per tape). */
export function loaderSource(pages = BASIC_PAGES): string {
  return `; The bench's bootstrap loader (my own, in the manner of MITS's): toggled in
; at 0, it reads a program from paper tape through the 88-SIO into 0100H and
; jumps to it. The tape: a blank leader (rows of 00H), then the program, page
; after page. The leader's rows all go into 0100H until the first row that is
; not 00H; from then on every row is kept, until ${pages} pages have come in.
PAGES   EQU ${pages}       ; pages on the tape (BENCH BASIC: ${BASIC_PAGES})
        ORG 0
START:  LXI H,0100H
        MVI D,0
WAIT:   IN 0            ; has a row come in? (bit 0 low)
        RRC
        JC WAIT
        IN 1            ; the row
        MOV M,A         ; into memory
        ORA D           ; still the leader? (00H, and nothing kept yet)
        JZ WAIT         ; then the next row goes into the same place
        MOV D,A         ; (not zero from now on)
        INX H
        MOV A,H
        CPI 1+PAGES     ; past the last page?
        JNZ WAIT
        JMP 0100H       ; run it
        END START
`;
}

export const PROGRAMS: AltairProgram[] = [
  { id: 'lights', title: 'Light show (toggle it in)', source: LIGHTS_SOURCE, at: 0 },
  { id: 'hello', title: 'HELLO on the Teletype (toggle it in)', source: HELLO_SOURCE, at: 0 },
  { id: 'loader', title: 'Bootstrap loader for the BASIC tape (toggle it in)', source: loaderSource(), at: 0 },
];

export function programById(id: AltairProgram['id']): AltairProgram {
  return PROGRAMS.find((p) => p.id === id)!;
}

/** The program's bytes in order from its start (for toggling in). */
export function assembled(p: AltairProgram): { asm: IntelAsmResult; bytes: number[] } {
  const asm = assemble8080(p.source);
  const bytes: number[] = [];
  for (const b of asm.image) bytes[b.addr - p.at] = b.value;
  return { asm, bytes: Array.from(bytes, (v) => v ?? 0) };
}

/** Octal, as the Altair's people wrote it: 3 digits a byte, 6 an address ('041', '000100'). */
export function oct(v: number, digits = 3): string {
  return v.toString(8).padStart(digits, '0');
}

/** The tape BENCH BASIC came on: a blank leader, the program from 0100H page by page, a blank trailer. */
export function basicTape(): PaperTape {
  const t = new PaperTape(8, 'BENCH BASIC (binary)');
  t.blank(30);
  for (const b of basicBytes()) t.append(b);
  t.blank(20);
  return t;
}

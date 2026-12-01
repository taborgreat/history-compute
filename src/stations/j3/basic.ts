/**
 * BENCH BASIC: the tiny BASIC on J3's paper tape, written for the bench in the
 * 8080's own assembly language (it is not Altair BASIC, which is Microsoft's
 * program, nor any other tiny BASIC). A bootstrap loader toggled in at 0000H
 * reads the tape into memory from 0100H and jumps there; it then talks to the
 * Teletype Model 33 through the MITS 88-SIO (status port 0, data port 1, both
 * flags active low), echoing what you type (full duplex). It keeps integers
 * of 16 bits (−32768 to 32767) in 26 variables A–Z and understands PRINT
 * (strings in double quotes, expressions, ; to run on, , to the next column
 * of eight, a ; or , at the end to stay on the line), LET (the word may be
 * left out), IF … THEN (a statement or a line number; relations = < > <= >=
 * <>), GOTO, END, and numbered lines stored in order (a number alone deletes
 * its line) with RUN, LIST and NEW; expressions with + − * / and parentheses,
 * unary minus. ← (SHIFT O) rubs out the last character typed; CTRL C stops a
 * running program. It does not have FOR/NEXT, GOSUB, INPUT, strings in
 * variables, arrays, functions, several statements on a line or SAVE: what a
 * hobbyist could type in and use with 4K of memory, small enough (1,383
 * bytes, six 256-byte pages of tape) to read in about two and a half minutes
 * at the Teletype's ten characters a second, leaving about 2.2 KB (06F1H up
 * to 64 bytes below the stack at 1000H) for the program. Arithmetic wraps
 * round past 32767 (no overflow error); dividing by zero is an error.
 *
 *   basicBytes()       the bytes the tape carries (from 0100H, whole pages)
 *   BASIC_SOURCE       the listing, for the Code lens
 */
import { assemble8080 } from '../../systems/cpu/machines/i8080-asm';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';

/** Where the tape's bytes go, and where it starts. */
export const BASIC_ORG = 0x0100;
/** What it prints when it starts. */
export const BASIC_BANNER = 'BENCH BASIC';
/** What it prints at the start of each line when it is ready for one. */
export const BASIC_PROMPT = '*';

export const BASIC_SOURCE = `; BENCH BASIC: a tiny integer BASIC for a 4K Altair 8800, written for the bench.
; The bootstrap loader reads this from the tape into 0100H and jumps to it.
; The console is the Teletype Model 33 on the MITS 88-SIO serial board.

SIOST   EQU 0           ; 88-SIO status: bit 0 low = a character has come in,
SIODA   EQU 1           ;   bit 7 low = ready to send; and its data port
STACK   EQU 1000H       ; the top of 4K: the stack grows down from here
CR      EQU 0DH         ; RETURN
LF      EQU 0AH         ; LINE FEED
RUBOUT  EQU 5FH         ; the Teletype's left arrow (SHIFT O): rub out
CTRLC   EQU 03H         ; CTRL C: stop a running program
LINEMAX EQU 72          ; the longest line (a Model 33 line)

        ORG 0100H

; ---- START: clear the variables and the program, print the banner ----------
START:  LXI SP,STACK
        LXI H,VARS
        MVI B,52        ; 26 variables of two bytes
CLRV:   MVI M,0
        INX H
        DCR B
        JNZ CLRV
        LXI H,PROG
        SHLD PEND       ; no program yet
        XRA A
        STA COL
        LXI H,MBANR
        CALL PRSTR

; ---- READY: a fresh stack, nothing running; the prompt; read a line --------
READY:  LXI SP,STACK
        LXI H,0
        SHLD CURLP      ; 0: lines are typed in, not run from the program
        LDA COL
        ORA A
        CNZ CRLF        ; start a fresh line
MAIN:   MVI A,'*'       ; the prompt
        CALL PUTC
        CALL GETLN      ; DE -> the line typed
        CALL SKIPSP
        CPI CR
        JZ MAIN         ; an empty line
        CALL GETNUM     ; a line number in front?
        JC STMT         ; no: do it now
        MOV A,H
        ORA L
        JZ WHAT         ; line 0 is not allowed
        CALL SKIPSP
        JMP EDIT        ; yes: store it

; ---- STMT: one statement at DE: find its keyword and go to it ------------
STMT:   CALL SKIPSP
        CPI CR
        JZ ENDSTM
        LXI H,STMTS
        JMP FIND

; ---- ENDSTM: the line must end here; then the next line, if running -------
ENDSTM: CALL SKIPSP
        CPI CR
        JNZ WHAT        ; something left over: not understood
        LHLD CURLP
        MOV A,H
        ORA L
        JZ READY        ; typed in: back for another line (on a fresh one)
        XCHG
        INX H           ; the next line starts after this one's RETURN

; ---- RUNL: run the line at HL (past the last line: the program ends) ------
RUNL:   XCHG            ; DE -> the line
        LHLD PEND
        MOV A,E
        SUB L
        MOV A,D
        SBB H
        JNC READY       ; at the end of the program
        XCHG
        SHLD CURLP      ; the line now running
        IN SIOST        ; a key pressed? CTRL C stops the program
        RRC
        JC RUN2
        IN SIODA
        ANI 7FH
        CPI CTRLC
        JNZ RUN2        ; (any other key is thrown away)
        LXI H,MSTOP
        JMP ERROR
RUN2:   INX H
        INX H           ; past the line number
        XCHG            ; DE -> its text
        JMP STMT

; ---- FIND: match the text at DE with the keywords in the table at HL ------
; Each keyword's last letter has bit 7 set, and its routine's address follows.
; The table ends with 0 and the routine for no keyword. DE moves past a match.
FIND:   PUSH D          ; where the text starts, to try each keyword
FIND1:  MOV A,M
        ORA A
        JZ FIND4        ; the end of the table
        MOV B,A
        LDAX D
        XRA B
        ANI 7FH
        JNZ FIND3       ; a letter differs: the next keyword
        INX D
        INX H
        MOV A,B
        ORA A
        JP FIND1        ; not the last letter yet
        POP B           ; matched: forget where the text began
FIND2:  MOV A,M         ; go to the routine whose address is at HL
        INX H
        MOV H,M
        MOV L,A
        PCHL
FIND3:  POP D           ; back to the start of the text
        PUSH D
FIND5:  MOV A,M         ; skip the rest of this keyword
        INX H
        ORA A
        JP FIND5
        INX H           ; and its address
        INX H
        JMP FIND1
FIND4:  POP D
        INX H
        JMP FIND2

STMTS:  DB 'PRIN','T'+80H
        DW PRINT
        DB 'LE','T'+80H
        DW LET
        DB 'I','F'+80H
        DW IFST
        DB 'GOT','O'+80H
        DW GOTO
        DB 'RU','N'+80H
        DW RUN
        DB 'LIS','T'+80H
        DW LIST
        DB 'NE','W'+80H
        DW NEW
        DB 'EN','D'+80H
        DW ENDST
        DB 0
        DW LET          ; no keyword: an assignment, LET left out
THENT:  DB 'THE','N'+80H
        DW THEN1
        DB 0
        DW WHAT

; ---- LET V=expression ------------------------------------------------------
LET:    CALL SKIPSP
        CALL VARADR     ; HL -> the variable
        JC WHAT
        INX D
        PUSH H
        CALL SKIPSP
        CPI '='
        JNZ WHAT
        INX D
        CALL EXPR
        XCHG            ; DE = the value
        XTHL            ; HL -> the variable; the text pointer kept
        MOV M,E
        INX H
        MOV M,D
        POP D
        JMP ENDSTM

; ---- PRINT: strings and numbers; ; runs on, , goes to the next column of 8 -
PRINT:  CALL SKIPSP
        CPI CR
        JZ PRNL         ; PRINT alone: an empty line
PR1:    CPI '"'
        JZ PRQ
        CALL EXPR
        CALL PRNUM
        JMP PR3
PRQ:    INX D           ; a string, up to its closing quote
PR2:    LDAX D
        CPI CR
        JZ PR3          ; (one not closed ends with the line)
        INX D
        CPI '"'
        JZ PR3
        CALL PUTC
        JMP PR2
PR3:    CALL SKIPSP
        CPI ';'
        JZ PR4
        CPI ','
        JZ PR5
PRNL:   CALL CRLF
        JMP ENDSTM
PR4:    INX D
        CALL SKIPSP
        CPI CR
        JZ ENDSTM       ; a ; at the end: stay on this line
        JMP PR1
PR5:    INX D
PR6:    MVI A,' '       ; spaces to the next column of eight
        CALL PUTC
        LDA COL
        ANI 7
        JNZ PR6
        CALL SKIPSP
        CPI CR
        JZ ENDSTM
        JMP PR1

; ---- IF expression relation expression THEN statement or line number -----
IFST:   CALL EXPR
        PUSH H          ; the left side
        MVI C,0         ; the relation as bits: 1 less, 2 equal, 4 greater
IF1:    CALL SKIPSP
        MVI B,1
        CPI '<'
        JZ IF2
        MVI B,2
        CPI '='
        JZ IF2
        MVI B,4
        CPI '>'
        JNZ IF3
IF2:    MOV A,C
        ORA B
        MOV C,A
        INX D
        JMP IF1
IF3:    MOV A,C
        ORA A
        JZ WHAT         ; no relation
        STA RELOP
        CALL EXPR       ; the right side
        POP B           ; the left side
        MOV A,B         ; compare as signed numbers: flip both signs,
        XRI 80H         ;   then compare as unsigned ones
        MOV B,A
        MOV A,H
        XRI 80H
        MOV H,A
        MOV A,C         ; left - right
        SUB L
        MOV C,A
        MOV A,B
        SBB H
        MVI B,1
        JC IF4          ; less
        ORA C
        MVI B,2
        JZ IF4          ; equal
        MVI B,4         ; greater
IF4:    LDA RELOP
        ANA B
        JZ IF5          ; not so: skip the rest of the line
        CALL SKIPSP
        LXI H,THENT
        JMP FIND
THEN1:  CALL SKIPSP
        CALL GETNUM
        JNC GOTO1       ; THEN a line number: go there
        JMP STMT        ; THEN a statement: do it
IF5:    LDAX D
        CPI CR
        JZ ENDSTM
        INX D
        JMP IF5

; ---- GOTO line -------------------------------------------------------------
GOTO:   CALL EXPR
GOTO1:  MOV B,H
        MOV C,L
        CALL FINDLN
        JZ RUNL
        LXI H,MNOLN
        JMP ERROR

; ---- RUN, NEW, END ---------------------------------------------------------
RUN:    LXI H,PROG
        JMP RUNL
NEW:    LXI H,PROG
        SHLD PEND
ENDST:  JMP READY

; ---- LIST: every line, in order -----------------------------------------
LIST:   LXI H,PROG
LIST1:  XCHG
        LHLD PEND
        XCHG
        CALL CPHLDE
        JNC READY       ; past the last line
        MOV E,M
        INX H
        MOV D,M
        INX H
        PUSH H
        XCHG
        CALL PRNUM      ; the line number and a space
        POP H
LIST2:  MOV A,M
        INX H
        CPI CR
        JZ LIST3
        CALL PUTC
        JMP LIST2
LIST3:  CALL CRLF
        JMP LIST1

; ---- EDIT: store a numbered line (HL = its number, DE -> its text) -------
; Lines are kept in order: two bytes of line number, the text, a RETURN.
EDIT:   SHLD LNUM
        XCHG
        SHLD TXTP
        LHLD LNUM
        MOV B,H
        MOV C,L
        CALL FINDLN     ; HL -> where it goes; zero if that line is there
        SHLD PLACE
        CZ DELLN        ; take the old line out
        LHLD TXTP
        MOV A,M
        CPI CR
        JZ MAIN         ; a number alone: the line is gone
        LXI B,2         ; its size: the number, the text, the RETURN
ED1:    MOV A,M
        INX H
        INX B
        CPI CR
        JNZ ED1
        LHLD PEND
        DAD B
        XCHG            ; DE = where the program would end
        LXI H,-64
        DAD SP          ; keep 64 bytes for the stack
        CALL CPHLDE
        LXI H,MFULL
        JC ERROR        ; no room
        LHLD PLACE
        CALL MOVUP      ; open a gap of BC bytes
        LHLD LNUM
        XCHG
        LHLD PLACE
        MOV M,E         ; the line number
        INX H
        MOV M,D
        INX H
        XCHG
        LHLD TXTP
ED2:    MOV A,M         ; the text and its RETURN
        STAX D
        INX H
        INX D
        CPI CR
        JNZ ED2
        JMP MAIN

; ---- FINDLN: HL -> the first line numbered BC or more (or the end) --------
;      zero flag set if that line is numbered BC
FINDLN: LXI H,PROG
FL1:    XCHG
        LHLD PEND
        XCHG
        CALL CPHLDE
        JNC FL3         ; the end of the program: not there
        MOV E,M
        INX H
        MOV D,M
        DCX H           ; DE = this line's number
        MOV A,E
        SUB C
        MOV A,D
        SBB B
        JNC FL4         ; BC or more: here
        INX H
        INX H
FL2:    MOV A,M         ; on to the next line
        INX H
        CPI CR
        JNZ FL2
        JMP FL1
FL3:    XRA A
        INR A           ; not zero: not found
        RET
FL4:    MOV A,E
        CMP C
        RNZ
        MOV A,D
        CMP B
        RET

; ---- DELLN: take out the line at HL, moving the rest down -----------------
DELLN:  MOV D,H
        MOV E,L         ; DE: where the rest goes
        INX H
        INX H
DL1:    MOV A,M         ; HL: the start of the next line
        INX H
        CPI CR
        JNZ DL1
        PUSH H
        LHLD PEND
        MOV B,H
        MOV C,L         ; BC: the end
        POP H
DL2:    MOV A,L
        CMP C
        JNZ DL3
        MOV A,H
        CMP B
        JZ DL4
DL3:    MOV A,M
        STAX D
        INX H
        INX D
        JMP DL2
DL4:    XCHG
        SHLD PEND       ; the program ends sooner
        RET

; ---- MOVUP: move everything from HL to the end up by BC bytes -------------
MOVUP:  PUSH H
        LHLD PEND
        MOV D,H
        MOV E,L         ; DE: the old end
        DAD B
        SHLD PEND       ; HL: the new end
        POP B           ; BC: where the gap opens
MV1:    MOV A,E
        CMP C
        JNZ MV2
        MOV A,D
        CMP B
        RZ
MV2:    DCX D           ; from the top down, so nothing is overwritten
        DCX H
        LDAX D
        MOV M,A
        JMP MV1

; ---- CPHLDE: compare HL with DE: carry if HL < DE, zero if equal ----------
CPHLDE: MOV A,H
        CMP D
        RNZ
        MOV A,L
        CMP E
        RET

; ---- EXPR: an expression at DE into HL: terms joined by + and - -----------
EXPR:   CALL TERM
EX1:    CALL SKIPSP
        CPI '+'
        JZ EX2
        CPI '-'
        RNZ
        INX D
        PUSH H
        CALL TERM
        POP B
        MOV A,C         ; HL = BC - HL
        SUB L
        MOV L,A
        MOV A,B
        SBB H
        MOV H,A
        JMP EX1
EX2:    INX D
        PUSH H
        CALL TERM
        POP B
        DAD B
        JMP EX1

; ---- TERM: factors joined by * and / --------------------------------------
TERM:   CALL FACT
TE1:    CALL SKIPSP
        CPI '*'
        JZ TE2
        CPI '/'
        RNZ
        INX D
        PUSH H
        CALL FACT
        POP B
        CALL DIVIDE
        JMP TE1
TE2:    INX D
        PUSH H
        CALL FACT
        POP B
        CALL MULT
        JMP TE1

; ---- FACT: a number, a variable, -factor or (expression) -----------------
FACT:   CALL SKIPSP
        CPI '-'
        JZ FA1
        CPI '('
        JZ FA2
        CALL GETNUM
        RNC             ; a number
        LDAX D
        CALL VARADR
        JC WHAT
        INX D
        MOV A,M         ; a variable's value
        INX H
        MOV H,M
        MOV L,A
        RET
FA1:    INX D
        CALL FACT
NEGHL:  MOV A,L         ; HL = -HL
        CMA
        MOV L,A
        MOV A,H
        CMA
        MOV H,A
        INX H
        RET
FA2:    INX D
        CALL EXPR
        CALL SKIPSP
        CPI ')'
        JNZ WHAT
        INX D
        RET

; ---- MULT: HL = BC x HL (the low 16 bits: right for signs too) -----------
MULT:   PUSH D
        XCHG            ; DE: the multiplier
        LXI H,0
        MVI A,16
ML1:    DAD H           ; the product x 2
        XCHG
        DAD H           ; the multiplier's top bit into the carry
        XCHG
        JNC ML2
        DAD B           ; a 1: add the multiplicand
ML2:    DCR A
        JNZ ML1
        POP D
        RET

; ---- DIVIDE: HL = BC / HL, toward zero ------------------------------------
DIVIDE: MOV A,H
        ORA L
        JZ DIVZ
        PUSH D
        MOV A,H
        XRA B           ; the quotient's sign
        PUSH PSW
        CALL ABSHL
        XCHG            ; DE: the divisor, made positive
        MOV H,B
        MOV L,C
        CALL ABSHL
        MOV B,H
        MOV C,L         ; BC: the dividend, made positive
        LXI H,0         ; HL: the remainder
        MVI A,16
DV1:    PUSH PSW
        MOV A,C         ; shift the dividend left, its top bit into HL
        ADD A
        MOV C,A
        MOV A,B
        RAL
        MOV B,A
        MOV A,L
        RAL
        MOV L,A
        MOV A,H
        RAL
        MOV H,A
        MOV A,L         ; does the divisor go?
        SUB E
        MOV L,A
        MOV A,H
        SBB D
        MOV H,A
        JNC DV2
        DAD D           ; no: put it back
        JMP DV3
DV2:    INR C           ; yes: a 1 in the quotient
DV3:    POP PSW
        DCR A
        JNZ DV1
        MOV H,B
        MOV L,C         ; the quotient
        POP PSW
        POP D
        RP
        JMP NEGHL       ; signs differed: negative
DIVZ:   LXI H,MZERO
        JMP ERROR

ABSHL:  MOV A,H         ; HL = |HL|
        ORA A
        RP
        JMP NEGHL

; ---- VARADR: A = a letter: HL -> its variable; carry if not A-Z ----------
VARADR: SUI 'A'
        RC
        CPI 26
        CMC
        RC
        ADD A           ; two bytes each
        ADI LOW VARS
        MOV L,A
        MVI A,HIGH VARS
        ACI 0
        MOV H,A
        ORA A           ; no carry: a variable
        RET

; ---- GETNUM: a decimal number at DE into HL; carry if there was none -----
GETNUM: LXI H,0
        MVI B,0         ; digits read
GN1:    LDAX D
        SUI '0'
        CPI 10
        JNC GN2         ; not a digit
        INX D
        INR B
        PUSH D
        MOV D,H
        MOV E,L
        DAD H
        DAD H
        DAD D
        DAD H           ; HL x 10
        MOV E,A
        MVI D,0
        DAD D           ; and the digit
        POP D
        JMP GN1
GN2:    MOV A,B
        CPI 1           ; carry if no digits
        RET

; ---- SKIPSP: past spaces; A = the next character -------------------------
SKIPSP: LDAX D
        CPI ' '
        RNZ
        INX D
        JMP SKIPSP

; ---- PRNUM: print HL as a signed decimal number, and a space ---------------
PRNUM:  PUSH D
        MOV A,H
        ORA A
        JP PN1
        MVI A,'-'
        CALL PUTC
        CALL NEGHL
PN1:    MVI B,0         ; no digit yet: leading zeros are left out
        LXI D,-10000
        CALL PDIG
        LXI D,-1000
        CALL PDIG
        LXI D,-100
        CALL PDIG
        LXI D,-10
        CALL PDIG
        MOV A,L         ; the units, always
        ADI '0'
        CALL PUTC
        MVI A,' '
        CALL PUTC
        POP D
        RET

; PDIG: one digit: how many times the power of ten (-DE) goes into HL
PDIG:   MVI C,'0'-1
PD1:    INR C
        DAD D
        JC PD1
        MOV A,E         ; once too many: add it back
        CMA
        MOV E,A
        MOV A,D
        CMA
        MOV D,A
        INX D
        DAD D
        MOV A,C
        CPI '0'
        JNZ PD2
        MOV A,B
        ORA A
        RZ              ; a leading zero: nothing
        MVI A,'0'
PD2:    MVI B,1
        JMP PUTC

; ---- GETLN: read a line into LBUF, echoing it; DE -> it ------------------
GETLN:  LXI D,LBUF
        MVI B,0         ; characters so far
GL1:    CALL GETC
        CPI CR
        JZ GL4
        CPI RUBOUT
        JZ GL3
        CPI ' '
        JC GL1          ; NUL (tape leader), LINE FEED, controls: ignored
        CPI 7FH
        JZ GL1          ; RUB OUT: ignored
        MOV C,A
        MOV A,B
        CPI LINEMAX
        JNC GL1         ; the line is full
        MOV A,C
        STAX D
        INX D
        INR B
        CALL PUTC       ; echo it
        JMP GL1
GL3:    MOV C,A         ; rub out the last character
        MOV A,B
        ORA A
        JZ GL1          ; there is none
        DCX D
        DCR B
        MOV A,C
        CALL PUTC       ; echo the arrow
        JMP GL1
GL4:    STAX D          ; the line ends with its RETURN
        CALL CRLF
        LXI D,LBUF
        RET

; ---- GETC: wait for a character from the Teletype --------------------------
GETC:   IN SIOST
        RRC             ; bit 0 into the carry: 1 = nothing yet
        JC GETC
        IN SIODA
        ANI 7FH         ; drop the eighth bit (the keyboard's parity)
        RET

; ---- PUTC: send A to the Teletype, counting the column --------------------
PUTC:   PUSH PSW
PU1:    IN SIOST
        RAL             ; bit 7 into the carry: 1 = the UART is busy
        JC PU1
        POP PSW
        OUT SIODA
        PUSH H
        LXI H,COL
        INR M
        CPI LF
        JNZ PU2
        MVI M,0         ; a new line: column 0
PU2:    POP H
        RET

CRLF:   MVI A,CR
        CALL PUTC
        MVI A,LF
        JMP PUTC

; ---- PRSTR: print the string at HL, up to a 0 ------------------------------
PRSTR:  MOV A,M
        ORA A
        RZ
        CALL PUTC
        INX H
        JMP PRSTR

; ---- ERROR: the message (and the line, if running); ready again ----------
WHAT:   LXI H,MHUH
ERROR:  PUSH H
        LDA COL
        ORA A
        CNZ CRLF
        POP H
        CALL PRSTR
        LHLD CURLP
        MOV A,H
        ORA L
        JZ ER1
        PUSH H
        LXI H,MIN
        CALL PRSTR
        POP H
        MOV E,M         ; the line's number
        INX H
        MOV D,M
        XCHG
        CALL PRNUM
ER1:    CALL CRLF
        JMP READY

MBANR:  DB CR,LF,'BENCH BASIC',CR,LF,0
MHUH:   DB '?HUH',0             ; a line it cannot make sense of
MNOLN:  DB '?NO LINE',0         ; GOTO or THEN to a line not there
MFULL:  DB '?FULL',0            ; no room for another line
MZERO:  DB '?ZERO DIVIDE',0
MSTOP:  DB '?STOP',0            ; CTRL C
MIN:    DB ' IN ',0

; ---- memory: the variables, the line typed, the program -----------------
COL:    DS 1            ; the Teletype's column
CURLP:  DS 2            ; the line running (0: typed in)
PEND:   DS 2            ; where the program ends
LNUM:   DS 2            ; a line being stored: its number,
TXTP:   DS 2            ;   its text,
PLACE:  DS 2            ;   and where it goes
RELOP:  DS 1            ; IF's relation
VARS:   DS 52           ; A to Z, two bytes each
LBUF:   DS 74           ; the line typed
PROG:                   ; the program, from here up toward the stack
        END START
`;

let cached: IntelAsmResult | null = null;

/** The assembled listing (symbols, addresses, errors) for the Code lens and the tests. */
export function assembleBasic(): IntelAsmResult {
  cached ??= assemble8080(BASIC_SOURCE);
  return cached;
}

/** The bytes on the tape: the program from 0100H, padded with zeros to a whole number of 256-byte pages. */
export function basicBytes(): number[] {
  const r = assembleBasic();
  if (r.errors.length) throw new Error(`BENCH BASIC does not assemble: line ${r.errors[0].line}: ${r.errors[0].message}`);
  let top = BASIC_ORG;
  for (const b of r.image) top = Math.max(top, b.addr + 1);
  const pages = Math.ceil((top - BASIC_ORG) / 256);
  const out = new Array<number>(pages * 256).fill(0);
  for (const b of r.image) out[b.addr - BASIC_ORG] = b.value;
  return out;
}

/** How many 256-byte pages the tape carries (the bootstrap loader's count). */
export const BASIC_PAGES = basicBytes().length / 256;

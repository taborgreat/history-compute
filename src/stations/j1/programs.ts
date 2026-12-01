/**
 * J1's programs, written for this bench (none is copied: not the Busicom
 * 141-PF's ROM, not Intel's monitors). For each chip, a calculator and a
 * message printer, assembled by the chip's own assembler.
 *
 * The board around each chip (the bench's own design, named in Then):
 *  - a 4 × 4 key matrix: a column is driven, the rows that answer are read
 *    back; the key's code is column × 4 + row: 0–9 the digits, 10 +, 11 =,
 *    12 C;
 *  - an eight-digit display with a latch per digit: writing a position loads
 *    that digit (BCD to seven segments, leading zeros blanked, as the 7447
 *    decoder's ripple blanking did);
 *  - a Teletype Model 33 on a 20 mA line: on the 4004 and 8008 boards the
 *    program times each unit itself on one output line (1 = mark), as the
 *    MCS-4's own Teletype interface did; on the 8080 board a UART at ports 0
 *    and 1, wired as the Altair's 88-SIO (status bits active low).
 *
 *  4004  ROM 0's input port: the rows; RAM 0's output port: the columns;
 *        ROM 1's port: the digit; RAM 1's port: its position (a write latches it);
 *        RAM 2's port, bit 0: the Teletype line. Total and entry: eight BCD
 *        digits in RAM registers 0 and 1, the units in character 0.
 *  8008  INP 0: the rows; OUT 9: the columns; OUT 10: position × 16 + digit;
 *        OUT 8 bit 0: the Teletype line. Digits one to a byte at 0800H and 0810H.
 *  8080  IN 2: the rows; OUT 2: the columns; OUT 3: position × 16 + digit;
 *        ports 0 and 1: the UART. Packed BCD, two digits to a byte, at 0800H and 0810H.
 */
import { assemble4004 } from '../../systems/cpu/machines/i4004-asm';
import { assemble8008 } from '../../systems/cpu/machines/i8008-asm';
import { assemble8080 } from '../../systems/cpu/machines/i8080-asm';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';

export type Chip = '4004' | '8008' | '8080';
export type ProgramId = 'calculator' | 'message';

export interface J1Program {
  id: ProgramId;
  chip: Chip;
  title: string;
  source: string;
  /** Where the message's characters go (the message program), and how many fit. */
  messageAt?: number;
  capacity?: number;
}

export const KEY_PLUS = 10;
export const KEY_EQUALS = 11;
export const KEY_CLEAR = 12;
/** The key for each code (column × 4 + row). */
export const KEY_LEGENDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '=', 'C', '', '', ''];

export const CALC_4004 = `; The bench's adding machine for the 4004 (my own program, 1971 style).
; Keys: a 4 x 4 matrix, a column driven through RAM 0's output port, the rows
; read through ROM 0's input port; KBP turns a row's one-of-four into 1-4.
; Total: RAM register 0; entry: register 1; eight BCD digits, units first.
; Display: ROM 1's port holds the digit, a write to RAM 1's port latches it
; into the position written.
        ORG 0
RESET:  JMS CLEAR           ; total and entry to 0
        FIM P5,10H          ; show the entry
        JMS SHOW
UP:     JMS SCAN            ; wait until every key is up
        JCN AN,UP
DOWN:   JMS SCAN            ; then for a key to go down
        JCN AZ,DOWN
        LDM 10              ; R4 holds the key's code: a digit below 10
        XCH R7
        LD R4
        CLC
        SUB R7              ; code - 10: carry 0 if it borrowed (a digit)
        JCN C0,DIGIT
        JCN AZ,PLUS         ; 10: +
        DAC
        JCN AZ,EQUALS       ; 11: =
        DAC
        JCN AZ,CLEARK       ; 12: C
        JUN UP              ; a key with no use

; ---- a digit: the entry moves up a place, the new digit comes in at the units
DIGIT:  FIM P1,17H          ; the entry's top digit (register 1, character 7)
        SRC P1
        RDM
        JCN AN,UP           ; eight digits already: ignore the key
        FIM P1,10H
        LD R4
        XCH R8              ; R8: the digit carried in
        LDM 8
        XCH R6              ; eight characters (ISZ counts 8 up to 16)
SHIFT:  SRC P1
        RDM                 ; the old digit
        XCH R8              ; the carried one in its place, the old one carried on
        WRM
        INC R3
        ISZ R6,SHIFT
        FIM P5,10H
        JMS SHOW
        JUN UP

; ---- + adds the entry to the total; = does too, shows it, and clears both
PLUS:   JMS ADDXT
        JMS CLRX
        FIM P5,00H
        JMS SHOW
        JUN UP
EQUALS: JMS ADDXT
        FIM P5,00H
        JMS SHOW
        JMS CLEAR
        JUN UP
CLEARK: JMS CLEAR
        FIM P5,10H
        JMS SHOW
        JUN UP

; ---- total <- total + entry: eight decimal digits with ADM and DAA
ADDXT:  FIM P1,00H          ; the total's units
        FIM P2,10H          ; the entry's units
        LDM 8
        XCH R6
        CLB                 ; A = 0, carry 0
ADD1:   SRC P2
        RDM                 ; a digit of the entry
        SRC P1
        ADM                 ; + the total's digit + the carry
        DAA                 ; back to 0-9; the carry goes on to the next digit
        WRM
        INC R3
        INC R5
        ISZ R6,ADD1
        BBL 0

; ---- clear: the total and the entry (CLRX: the entry only)
CLEAR:  FIM P1,00H
        JMS ZERO8
CLRX:   FIM P1,10H
ZERO8:  LDM 8
        XCH R6
ZERO1:  SRC P1
        LDM 0
        WRM
        INC R3
        ISZ R6,ZERO1
        BBL 0

; ---- show the register P5 points at: digit i to position i
SHOW:   FIM P6,10H          ; SRC 10H: ROM 1's port (the digit)
        FIM P7,40H          ; SRC 40H: RAM 1's port (the position)
        LDM 8
        XCH R6
SHOW1:  SRC P5
        RDM
        SRC P6
        WRR                 ; the digit onto the display's lines
        SRC P7
        LD R11
        WMP                 ; latch it at this position
        INC R11
        ISZ R6,SHOW1
        BBL 0

; ---- scan the keys: A = 0 for none; else A = 1 and R4 = the key's code
SCAN:   FIM P0,00H          ; SRC 00H: RAM 0's port (columns), ROM 0's port (rows)
        SRC P0
        LDM 0
        XCH R2              ; the column, 0-3
        LDM 1
        XCH R3              ; its line: 1, 2, 4, 8
        LDM 12
        XCH R6              ; four columns
SCOL:   LD R3
        WMP                 ; drive the column
        RDR                 ; the rows that answer
        KBP                 ; one row -> 1-4; none -> 0; two -> 15
        JCN AN,SKEY
        LD R3
        CLC
        RAL
        XCH R3
        INC R2
        ISZ R6,SCOL
        BBL 0
SKEY:   XCH R5
        LD R5
        IAC                 ; 15 + 1 carries: two keys in a column
        JCN C1,SNONE
        LD R5
        DAC                 ; the row, 0-3
        XCH R5
        LD R2
        CLC
        RAL
        RAL                 ; the column x 4 (the carry stays 0)
        ADD R5
        XCH R4              ; R4 = column x 4 + row
        BBL 1
SNONE:  BBL 0
`;

export const PRINT_4004 = `; The bench's message printer for the 4004 (my own program). The message is
; in RAM chips 1-3, two 4-bit characters to a letter (high, low), 00H at the
; end. Each letter goes to the Teletype bit by bit on RAM 2's output port,
; bit 0 (1 = mark): a start unit, eight data units low bit first, two stop
; units, 110 baud, each unit timed by counting instruction cycles (10.8 us).
        ORG 0
PRINT:  FIM P6,80H          ; SRC 80H: RAM 2, whose port is the line
        SRC P6
        LDM 1
        WMP                 ; the line at mark
        FIM P4,0DH          ; CR LF first
        JMS SEND
        FIM P4,0AH
        JMS SEND
        FIM P1,40H          ; the message: RAM 1, register 0, character 0
NEXT:   SRC P1
        RDM
        XCH R8              ; the high four bits
        INC R3
        SRC P1
        RDM
        XCH R9              ; the low four
        LD R8
        JCN AN,GO
        LD R9
        JCN AZ,DONE         ; 00H: the end
GO:     JMS SEND
        ISZ R3,NEXT         ; the next letter in this register
        INC R2              ; the next register (and chip)
        LD R2
        JCN AN,NEXT         ; past chip 3: the end of the RAM
DONE:   FIM P4,0DH
        JMS SEND
        FIM P4,0AH
        JMS SEND
HALT:   JUN HALT            ; the 4004 has no halt: it waits here

; ---- send P4 (R8 high, R9 low): eleven units of 9.09 ms
SEND:   FIM P6,80H
        SRC P6
        LDM 0
        WMP                 ; the start unit: space
        JMS DELAY
        LD R9
        XCH R10
        JMS NIB             ; bits 0-3
        LD R8
        XCH R10
        JMS NIB             ; bits 4-7
        LDM 1
        WMP                 ; the stop units: mark
        JMS DELAY
        JMS DELAY
        BBL 0
NIB:    LDM 12
        XCH R11             ; four bits
NIB1:   LD R10
        WMP                 ; bit 0 onto the line
        RAR
        XCH R10             ; the next bit down
        JMS DELAY
        ISZ R11,NIB1
        BBL 0
; 833 cycles with the call: a unit is 841-848 cycles (9.08-9.16 ms) with the instructions around it
DELAY:  FIM P7,37H
DLY1:   NOP
        NOP
        ISZ R15,DLY1
        ISZ R14,DLY1
        BBL 0
`;

export const CALC_8008 = `; The bench's adding machine for the 8008 (my own program, in the 8008's 1972
; mnemonics). The same idea as the 4004's, a digit to a byte; the 8008 has no
; decimal adjust, so each digit is compared with 10 and corrected by hand.
; INP 0: the rows; OUT 9: the column; OUT 10: position x 16 + digit.
; Total at 0800H, entry at 0810H, eight digits each, the units first.
        ORG 0
RESET:  CAL CLEAR
        LLI 10H             ; show the entry
        CAL SHOW
UP:     CAL SCAN            ; wait until every key is up
        NDA
        JFZ UP
DOWN:   CAL SCAN            ; then for a key
        NDA
        JTZ DOWN
        LAB                 ; the key's code
        CPI 10
        JTC DIGIT           ; below 10 (it borrowed): a digit
        JTZ PLUS
        CPI 11
        JTZ EQUALS
        CPI 12
        JTZ CLEARK
        JMP UP

DIGIT:  LHI 08H
        LLI 17H             ; the entry's top digit
        LAM
        NDA
        JFZ UP              ; eight digits already
        LLI 10H
        LCB                 ; C: the digit carried in
        LDI 8
SHIFT:  LAM                 ; the old digit
        LMC                 ; the carried one in its place
        LCA                 ; the old one carried up
        INL
        DCD
        JFZ SHIFT
        LLI 10H
        CAL SHOW
        JMP UP

PLUS:   CAL ADDXT
        CAL CLRX
        LLI 0
        CAL SHOW
        JMP UP
EQUALS: CAL ADDXT
        LLI 0
        CAL SHOW
        CAL CLEAR
        JMP UP
CLEARK: CAL CLEAR
        LLI 10H
        CAL SHOW
        JMP UP

; ---- total <- total + entry, a decimal digit at a time
ADDXT:  LHI 08H
        LLI 0
        LEI 0               ; E: the carry between digits
        LDI 8
ADD1:   LAL
        ORI 10H
        LLA
        LBM                 ; B: the entry's digit
        LAL
        NDI 0FH
        LLA
        LAM                 ; the total's digit
        ADB
        ADE                 ; + the carry
        LEI 0
        CPI 10
        JTC ADD2            ; 0-9: no carry
        SUI 10
        LEI 1
ADD2:   LMA
        INL
        DCD
        JFZ ADD1
        RET

CLEAR:  LHI 08H
        LLI 0
        CAL ZERO8
CLRX:   LHI 08H
        LLI 10H
ZERO8:  LDI 8
ZERO1:  LMI 0
        INL
        DCD
        JFZ ZERO1
        RET

; ---- show the number at L (page 08H): digit i at position i
SHOW:   LHI 08H
        LCI 0               ; C: the position x 16
        LDI 8
SHOW1:  LAM
        ORC
        OUT 10              ; latch it
        LAC
        ADI 10H
        LCA
        INL
        DCD
        JFZ SHOW1
        RET

; ---- scan the keys: A = 0 for none; else A = 1 and B = the key's code
SCAN:   LCI 1               ; C: the column's line
        LDI 0               ; D: the column x 4
SCOL:   LAC
        OUT 9
        INP 0               ; the rows that answer
        NDI 0FH
        JFZ SKEY
        LAD
        ADI 4
        LDA
        LAC
        RLC
        LCA
        CPI 16
        JFZ SCOL
        XRA                 ; A = 0: none
        RET
SKEY:   LBD
SROW:   RRC                 ; the lowest row that answers
        JTC SFOUND
        INB
        JMP SROW
SFOUND: LAI 1
        RET
`;

export const PRINT_8008 = `; The bench's message printer for the 8008 (my own program). The message is
; at 0800H, one character to a byte, 00H at the end. Each goes to the Teletype
; bit by bit on OUT 8, bit 0 (1 = mark), every unit timed by counting states
; (4 us each): LBI 138 makes a unit 2,249-2,268 states with the instructions
; around it (9.00-9.07 ms against 9.09).
        ORG 0
PRINT:  LAI 1
        OUT 8               ; the line at mark
        LAI 0DH
        CAL SEND
        LAI 0AH
        CAL SEND
        LHI 08H
        LLI 0
NEXT:   LAM
        NDA
        JTZ DONE            ; 00H: the end
        CAL SEND
        INL
        JFZ NEXT
        INH
        JMP NEXT
DONE:   LAI 0DH
        CAL SEND
        LAI 0AH
        CAL SEND
        HLT

SEND:   LCA                 ; C: the character
        LAI 0
        OUT 8               ; the start unit: space
        CAL BITDLY
        LDI 8
SBIT:   LAC
        OUT 8               ; bit 0 onto the line
        RRC
        LCA
        CAL BITDLY
        DCD
        JFZ SBIT
        LAI 1
        OUT 8               ; the stop units: mark
        CAL BITDLY
        CAL BITDLY
        RET
BITDLY: LBI 138
BDLY1:  DCB
        JFZ BDLY1
        RET
`;

export const CALC_8080 = `; The bench's adding machine for the 8080 (my own program). The same idea
; again, now two digits to a byte (packed BCD) and DAA to adjust them:
; eight digits in four bytes, a byte at a time.
; IN 2: the rows; OUT 2: the column; OUT 3: position x 16 + digit.
TOTAL   EQU 0800H
ENTRY   EQU 0810H
        ORG 0
RESET:  LXI SP,1000H
        CALL CLEAR
        LXI H,ENTRY
        CALL SHOW
UP:     CALL SCAN           ; wait until every key is up
        JNZ UP
DOWN:   CALL SCAN           ; then for a key
        JZ DOWN
        MOV A,B             ; the key's code
        CPI 10
        JC DIGIT
        JZ PLUS
        CPI 11
        JZ EQUALS
        CPI 12
        JZ CLEARK
        JMP UP

DIGIT:  LDA ENTRY+3         ; the top two digits
        ANI 0F0H
        JNZ UP              ; eight digits already
        LXI H,ENTRY         ; move every digit up a place
        MOV C,B             ; C: the digit carried in
        MVI D,4
SHIFT:  MOV A,M
        MOV E,A
        RLC
        RLC
        RLC
        RLC
        ANI 0F0H            ; the low digit moves up
        ORA C               ; the carried one comes in
        MOV M,A
        MOV A,E
        RRC
        RRC
        RRC
        RRC
        ANI 0FH             ; the high digit carries on
        MOV C,A
        INX H
        DCR D
        JNZ SHIFT
        LXI H,ENTRY
        CALL SHOW
        JMP UP

PLUS:   CALL ADDXT
        CALL CLRX
        LXI H,TOTAL
        CALL SHOW
        JMP UP
EQUALS: CALL ADDXT
        LXI H,TOTAL
        CALL SHOW
        CALL CLEAR
        JMP UP
CLEARK: CALL CLEAR
        LXI H,ENTRY
        CALL SHOW
        JMP UP

; ---- total <- total + entry: four bytes, two decimal digits each
ADDXT:  LXI H,TOTAL
        LXI D,ENTRY
        MVI B,4
        ORA A               ; no carry in
ADD1:   LDAX D
        ADC M
        DAA                 ; two decimal digits at once
        MOV M,A
        INX H
        INX D
        DCR B               ; (leaves the carry alone)
        JNZ ADD1
        RET

CLEAR:  LXI H,TOTAL
        CALL ZERO4
CLRX:   LXI H,ENTRY
ZERO4:  MVI B,4
        XRA A
ZERO1:  MOV M,A
        INX H
        DCR B
        JNZ ZERO1
        RET

; ---- show the number at HL: eight digits, two from each byte
SHOW:   MVI C,0             ; the position x 16
        MVI B,4
SHOW1:  MOV A,M
        ANI 0FH
        ORA C
        OUT 3               ; the low digit
        MOV A,C
        ADI 10H
        MOV C,A
        MOV A,M
        RRC
        RRC
        RRC
        RRC
        ANI 0FH
        ORA C
        OUT 3               ; the high digit
        MOV A,C
        ADI 10H
        MOV C,A
        INX H
        DCR B
        JNZ SHOW1
        RET

; ---- scan the keys: Z for none; NZ with B = the key's code
SCAN:   MVI C,1             ; the column's line
        MVI B,0             ; the column x 4
SCOL:   MOV A,C
        OUT 2
        IN 2                ; the rows that answer
        ANI 0FH
        JNZ SKEY
        MOV A,B
        ADI 4
        MOV B,A
        MOV A,C
        RLC
        MOV C,A
        CPI 16
        JNZ SCOL
        XRA A               ; Z: none
        RET
SKEY:   RRC                 ; the lowest row that answers
        JC SFOUND
        INR B
        JMP SKEY
SFOUND: ORI 1               ; NZ: a key
        RET
`;

export const PRINT_8080 = `; The bench's message printer for the 8080 (my own program). The message is
; at 0800H, one character to a byte, 00H at the end. A UART does the bits:
; the program waits for its status (port 0, bit 7 low: ready) and writes
; each character to port 1.
MSG     EQU 0800H
        ORG 0
PRINT:  LXI SP,1000H
        LXI H,CRLF
        CALL TEXT
        LXI H,MSG
        CALL TEXT
        LXI H,CRLF
        CALL TEXT
        HLT
TEXT:   MOV A,M
        ORA A
        RZ                  ; 00H: the end
WAIT:   IN 0                ; the UART's status
        RAL                 ; bit 7 (not ready) into the carry
        JC WAIT
        MOV A,M
        OUT 1               ; to the Teletype
        INX H
        JMP TEXT
CRLF:   DB 0DH,0AH,0
`;

export const PROGRAMS: J1Program[] = [
  { id: 'calculator', chip: '4004', title: 'Adding machine (4004)', source: CALC_4004 },
  { id: 'message', chip: '4004', title: 'Message printer (4004)', source: PRINT_4004, messageAt: 0x40, capacity: 96 },
  { id: 'calculator', chip: '8008', title: 'Adding machine (8008)', source: CALC_8008 },
  { id: 'message', chip: '8008', title: 'Message printer (8008)', source: PRINT_8008, messageAt: 0x0800, capacity: 1023 },
  { id: 'calculator', chip: '8080', title: 'Adding machine (8080)', source: CALC_8080 },
  { id: 'message', chip: '8080', title: 'Message printer (8080)', source: PRINT_8080, messageAt: 0x0800, capacity: 2047 },
];

export function programFor(chip: Chip, id: ProgramId): J1Program {
  return PROGRAMS.find((p) => p.chip === chip && p.id === id)!;
}

export function assembleFor(chip: Chip, source: string): IntelAsmResult {
  return chip === '4004' ? assemble4004(source) : chip === '8008' ? assemble8008(source) : assemble8080(source);
}

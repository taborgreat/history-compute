/**
 * Programs for the System/360 subset (s360.ts), in assembler (s360-asm.ts).
 *
 * MAILER: the mailing program, for any model of the family. It runs alone on
 * the machine (no operating system): it reads the letter, a line to a card,
 * up to a card with /* in columns 1–2, then one name card for each person,
 * and for each name prints a letter on the 1403: a new page, the name, DEAR
 * FRIEND, and the letter. Every card and every line goes through the channel:
 * the program builds a CCW, points the CAW at it, starts the device with SIO
 * and waits in the wait state until the I/O interruption brings it back.
 * Written for the Bench (1960s style), not taken from an IBM listing.
 */
import { assemble360, type Assembly } from './s360-asm';
import { pswFrom, type Psw } from './s360';

export const MAILER_SOURCE = `*        THE MAILING PROGRAM, FOR ANY MODEL OF SYSTEM/360.
*        CARDS: THE LETTER, A LINE TO A CARD, UP TO A CARD WITH /* IN
*        COLUMNS 1-2; THEN ONE NAME CARD FOR EACH PERSON. FOR EACH NAME
*        IT PRINTS A LETTER: A NEW PAGE, THE NAME, DEAR FRIEND, THE LETTER.
*        IT RUNS ALONE ON THE MACHINE, WITH NO OPERATING SYSTEM.
MAILER   START X'200'
BEGIN    BALR  12,0               R12 POINTS HERE
         USING *,12
         MVC   120(8,0),IONEW     I/O NEW PSW: GO ON AT IORET
         MVC   104(8,0),PGMNEW    PROGRAM NEW PSW: STOP
         LA    5,TEXT             R5: WHERE THE NEXT LINE GOES
         SR    6,6                R6: LINES IN THE LETTER
*        THE LETTER, UP TO THE /* CARD
LINE     BAL   14,READ            A CARD INTO CARD
         BO    DONE               NO CARD: THE DECK HAS ENDED
         CLC   CARD(2),ENDMARK    THE /* CARD?
         BE    NAMES              YES: THE NAMES COME NEXT
         MVC   0(60,5),CARD       KEEP COLUMNS 1-60
         LA    5,60(0,5)
         LA    6,1(0,6)
         B     LINE
*        ONE LETTER FOR EACH NAME CARD
NAMES    BAL   14,READ            A NAME CARD
         BO    DONE               NONE LEFT: FINISHED
         MVI   PCCW,X'8B'         SKIP TO A NEW PAGE
         BAL   14,PRINT
         MVC   PLINE(40),CARD     THE NAME
         MVI   PCCW,X'11'         WRITE, THEN SPACE TWO
         BAL   14,PRINT
         MVC   PLINE(12),DEAR     DEAR FRIEND,
         MVI   PCCW,X'11'
         BAL   14,PRINT
         LA    5,TEXT
         LTR   7,6                LINES OF THE LETTER
         BZ    NAMES
BODY     MVC   PLINE(60),0(5)     ONE LINE OF THE LETTER
         MVI   PCCW,X'09'         WRITE, THEN SPACE ONE
         BAL   14,PRINT
         LA    5,60(0,5)
         BCT   7,BODY
         B     NAMES
DONE     LPSW  STOPPSW            A DISABLED WAIT: THE JOB IS DONE
*        READ: ONE CARD INTO CARD. BO IS TAKEN AT THE END OF THE DECK.
READ     MVC   72(4,0),RCAW       THE CAW POINTS AT THE READ CCW
         SIO   X'00C'             START THE 2540
         BNZ   DONE               NOT STARTED: GIVE UP
         LPSW  WAITPSW            WAIT FOR ITS INTERRUPTION
*        PRINT: PLINE ON THE 1403, UNDER THE COMMAND IN PCCW
PRINT    MVC   72(4,0),PCAW
         SIO   X'00E'             START THE 1403
         BNZ   DONE
         LPSW  WAITPSW
*        EVERY I/O INTERRUPTION COMES HERE (THE I/O NEW PSW)
IORET    MVI   PLINE,C' '         CLEAR THE PRINT LINE: A BLANK,
         MVC   PLINE+1(131),PLINE AND A MOVE THAT OVERLAPS ITSELF
         TM    68(0),X'01'        UNIT EXCEPTION IN THE CSW: NO MORE CARDS
         BR    14                 BACK TO THE CALLER
*        CONSTANTS AND AREAS
         DS    0D
WAITPSW  DC    X'8002000000000000'     CHANNEL 0 ENABLED, WAIT
STOPPSW  DC    X'0002000000000000'     DISABLED WAIT: STOP
IONEW    DC    X'00000000',A(IORET)    I/O INTERRUPTIONS GO ON AT IORET
PGMNEW   DC    X'0002000000000BAD'     A PROGRAM CHECK STOPS THE MACHINE
RCCW     CCW   X'02',CARD,X'20',80     READ A CARD
PCCW     CCW   X'09',PLINE,X'20',132   WRITE A LINE (COMMAND SET EACH TIME)
RCAW     DC    A(RCCW)
PCAW     DC    A(PCCW)
ENDMARK  DC    C'/*'
DEAR     DC    C'DEAR FRIEND,'
CARD     DS    CL80
PLINE    DC    CL132' '
TEXT     DS    CL600                   UP TO TEN LINES OF LETTER
         END   BEGIN`;

let cached: Assembly | null = null;

/** The mailing program, assembled. */
export function mailer(): Assembly {
  return (cached ??= assemble360(MAILER_SOURCE));
}

/** The PSW the operator starts the program with: supervisor state, interruptions off, at the entry. */
export function startPsw(entry: number): Psw {
  return { ...pswFrom([0, 0, 0, 0, 0, 0, 0, 0]), ia: entry };
}

/** How many lines of letter the program has room for (TEXT is 600 bytes, 60 to a line). */
export const MAILER_MAX_LINES = 10;
export const MAILER_LINE = 60;

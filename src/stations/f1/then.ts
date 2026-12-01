/** F1's Then panel: the PDP-8 as it was, every simplification named, and the sources for the numbers. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'The PDP-8 was introduced by Digital Equipment Corporation of Maynard, Massachusetts, on 22 March 1965, at about $18,000 with a Teletype; Edson de Castro was its chief engineer. Some 1,450 of the first model were built, and the PDP-8 family sold in tens of thousands: the first minicomputer cheap enough for one laboratory, one school, one factory line.',
    'It came with no software in it. You set the address on the twelve switches of the switch register, pressed LOAD ADDRESS, set the word, lifted DEPOSIT (the address stepped on by itself), and so on, word by word. Usually you toggled in only DEC’s 16-word RIM loader at 7756, which read the real program from a RIM-format tape in the Teletype’s reader, an address before every word.',
    'The bench’s machine: 4096 words of 12-bit core in 32 pages of 128; an accumulator and a link bit; eight instructions, AND TAD ISZ DCA JMS JMP IOT OPR, with indirect addressing, auto-index registers at 0010–0017, and the microcoded operate groups; 1.5 µs memory cycles (3.0 µs for most instructions, 4.5 indirect); the program interrupt; and the Teletype Model 33 ASR at ten characters a second on devices 03 and 04.',
  ],
  simplifications: [
    'A basic 4K PDP-8 with its Teletype and no options: the memory extension control (Type 183: the DATA FIELD and INST FIELD switches and lamps do nothing), the extended arithmetic element (Type 182: the MULTIPLIER QUOTIENT lamps stay dark; a group 3 operate instruction only clears the AC), the data break (WORD COUNT, CUR ADDR and BREAK stay dark), and the high-speed reader and punch are not fitted.',
    'Every memory cycle is 1.5 µs (the 1966 Users Handbook; DEC’s March 1965 brochure says 1.6 µs); an IOT for a device takes 3.75 µs and ION and IOF 1.5 µs. A cycle’s effects all happen at its end, so the lamps show MA and MB cycle by cycle; the Inside view draws the memory read, the event times and the IOP pulses (a microsecond apart) at approximate points within the cycle.',
    'The program interrupt is taken as one 1.5 µs cycle of a forced JMS 0; the handbook says only that it is "similar to a JMS to location 0".',
    'IAC combined with a rotate, which the PDP-8 did not allow (both act at event time 2), is done as increment then rotate; RAR and RAL together, undefined on the machine, do neither.',
    'The console’s keys act at once (on the machine each was a memory cycle). LOAD ADD, DEP, EXAM, START and CONT do nothing while the machine runs (assumed: press STOP first). DEPOSIT leaves the AC alone (the handbook says only that it forces a DCA with the switches in the MB); after DEPOSIT or EXAMINE the machine is left ready to FETCH from the PC.',
    'The Teletype’s reader runs "under program control", as on the PDP-8: as each character starts into the keyboard buffer the tape stops after it, and KCC or KRB (clearing the keyboard flag) lets it feed the next row; KRS does not. The relay’s own timing is not modelled: a row released before the last one’s stop units have gone follows it at once, so a program as quick as the RIM loader reads ten rows a second, and a slower one holds the tape back instead of losing characters.',
    'A character loaded into the teleprinter buffer while the last one is still going out waits its turn (the real buffer would have garbled the one going out).',
    'A two-instruction wait loop (KSF or TSF, then JMP back to it) is run as one step up to the next event that could raise the flag, at most 2 ms at a time, and never while the clock runs slowly or SING STEP or SING INST is up. The loop count, the time and every register come out exactly as running each instruction (the tests check it), and the Paper sheet writes one row for the run.',
    'Core starts cleared to zero; real core kept whatever was last stored, even with the power off.',
    'The Teletype is DEC’s: an ASR, full duplex, its eighth unit always marking (ASCII + 200 octal). The bench’s tapes have three inches of leader and trailer; DEC suggested about two feet.',
    'The cabinet is the table model, at full size, as DEC’s brochure draws it; the switch handles’ colours and the panel’s artwork are approximate. The lamps are small filaments that take about 25 ms to light and 45 ms to go out (assumed). The operator is a figurine beside the full-size machine.',
    'The operator’s pace is assumed: a switch flicked in 0.35 s, a key in 0.6 s, the next word read off the coding sheet in 1.5 s, a tape threaded in 20 s.',
    '“Put it in at once” is the bench’s shortcut, which the PDP-8 did not have: it is counted, and the mission does not accept it.',
    'The RIM loader is DEC’s; the other programs (HI, the message printer, the echo) were written for this bench in the PDP-8’s instructions. The coding sheets show them in PAL’s notation (with MACRO-8’s "H for a character’s code) beside the octal words: at F1 the programmer worked each word out by hand; the bench’s assembler (F2’s) checks them.',
  ],
  sources: [
    'Digital Equipment Corporation, PDP-8 Users Handbook F-85 (1966): Table 3 "Operator console controls and indicators" and Table 4 "Teletype controls and indicators", "Operating Procedures" (manual data storage; loading RIM tapes), the instruction pages (execution and event times), "Program Interrupt", and "Teletype and Control" (KSF … TLS, 3.75 µs, ASCII + 200, the reader’s tape feed latch).',
    'Digital Equipment Corporation, PDP-8: A High Speed Digital Computer, brochure F-81 (March 1965): the table model and its swinging palets, the console, the features (Computer History Museum, 102683307).',
    'Digital Equipment Corporation, PDP-8 pocket reference card F-86 (May 1965), transcribed by D. W. Jones (University of Iowa): instruction codes, cycles and event times.',
    'Digital Equipment Corporation, Read-In Mode (RIM) Loader, DEC-08-LRAA: the low-speed loader at 7756–7776, as listed in the Users Handbook and in M. Eberhard’s PDP-8 loaders sheet.',
    'D. W. Jones, The DEC PDP-8 Frequently Asked Questions and the console terminal interface notes (University of Iowa): device codes 03 and 04, KCC starting the next read, the flags and the interrupt.',
    'Computer History Museum catalogue, PDP-8 (1965): overall 33 × 21½ × 22 in; Wikipedia, "PDP-8": introduced 22 March 1965, Edson de Castro, about 1,450 of the first model.',
  ],
};

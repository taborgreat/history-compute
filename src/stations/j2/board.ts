/**
 * The board the 1702A runs in: an 8008 with a PROM socket at 0000H–00FFH, in
 * the manner of Intel's SIM8-01 prototyping board (1972: an 8008 and sockets
 * for 1702A PROMs), simplified to what the banner needs: no RAM (the 8008 keeps
 * its call stack on the chip), one output latch (port 8) whose bit 0 drives a
 * Teletype Model 33's receive loop (1 = mark, current flowing), and a RESET
 * button. The 8008 had no reset input: boards like this jammed an RST 0 into
 * it through the interrupt line at power-up; the bench's RESET starts it at
 * 0000H.
 *
 * There is no UART: the program itself times every unit of every character,
 * 110 baud, by counting states (4 µs each at 500 kHz), as the 4004 and 8008
 * development boards did.
 *
 *   const board = new BannerBoard(sim);
 *   board.insert(chip);  board.reset();      // the 8008 reads the PROM and prints the banner
 */
import { encodeAscii } from '../../codes/ascii';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { I8008 } from '../../systems/cpu/machines/i8008';
import { assemble8008 } from '../../systems/cpu/machines/i8008-asm';
import type { IntelAsmResult } from '../../systems/cpu/machines/intel-asm';
import { CpuRunner } from '../../systems/cpu/runner';
import { Model33 } from '../../systems/terminal/model33';
import type { Eprom1702A } from './eprom';
import { WORDS } from './eprom';

/** The banner printer, written for this bench in the 8008's own mnemonics. */
export const BANNER_SOURCE = `; THE START-UP BANNER, in the 1702A at 0000H on the 8008 board.
; At reset the 8008 starts here. It sends each byte of the banner that
; follows the program to the Teletype, one unit at a time on output
; port 8 (bit 0: 1 = mark), 110 baud: a start unit, eight data units
; (low bit first), two stop units. A unit is 9.09 ms: 2,273 states of
; 4 us, counted out in a loop. The banner ends at the first byte that
; reads 00H, which is what an unburned byte of a 1702A reads.

        ORG 0
START:  LAI 1           ; the line to mark (idle)
        OUT 8
        LBI 0           ; and hold it there: 256 x 16 states, 16 ms
        CAL DELAY
        CAL CRLF        ; a fresh line
        LHI 0           ; H,L -> the banner, in this chip's page
        LLI BANNER
NEXT:   LAM             ; the next byte of the banner
        NDA             ; (sets zero at the end)
        JTZ DONE        ; 00H: an unburned byte, the end
        CAL SEND
        INL
        JFZ NEXT        ; on, unless past the end of the chip
DONE:   CAL CRLF
        HLT

CRLF:   LAI 0DH         ; carriage return
        CAL SEND
        LAI 0AH         ; line feed
        CAL SEND
        RET

; SEND: the byte in A down the line, as one character.
; Every unit is 2,267-2,273 states from the one before (9.07-9.09 ms).
SEND:   LCA             ; C: the bits still to send
        LAI 0           ; the start unit: space
        OUT 8
        LDI 8           ; D: eight data units
        LBI 139         ; one unit, less the work around it
        CAL DELAY
BIT:    LAC
        NDI 1           ; the next bit, alone
        OUT 8
        LAC             ; shift it away
        RRC
        LCA
        LAA             ; (does nothing: four states for the timing)
        LBI 137
        CAL DELAY
        DCD
        JFZ BIT
        LAA             ; (timing)
        LAI 1           ; two stop units: mark
        OUT 8
        LBI 139
        CAL DELAY
        LBI 138
        CAL DELAY
        RET

; DELAY: B times round, 16 states (64 us) a time.
DELAY:  DCB
        JFZ DELAY
        RET

BANNER:                 ; the banner's bytes are burned from here on
        END
`;

let assembled: IntelAsmResult | null = null;

/** The banner program, assembled (once). */
export function bannerProgram(): IntelAsmResult {
  if (!assembled) assembled = assemble8008(BANNER_SOURCE);
  return assembled;
}

/** Where the banner starts in the chip (right after the program). */
export function bannerAt(): number {
  return bannerProgram().symbols.get('BANNER') ?? 0;
}

/** How many bytes of banner fit after the program. */
export function bannerCapacity(): number {
  return WORDS - bannerAt();
}

export interface BannerImage {
  /** All 256 words to burn: the program, then the banner, then 00H (left unburned). */
  image: number[];
  /** The banner's bytes. */
  bytes: number[];
  /** Characters of the text that went in (code points, a new line counting once). */
  used: number;
  /** The text that went in, and what did not fit. */
  fitted: string;
  overflow: string;
}

/**
 * The banner's bytes for a text: 7-bit ASCII as a Model 33 prints it
 * (capitals: the 1963 code), a new line as CR LF, as many characters as fit
 * after the program (and no more than `maxChars`).
 */
export function bannerImage(text: string, maxChars = Infinity): BannerImage {
  const prog = bannerProgram();
  const image = new Array<number>(WORDS).fill(0);
  for (const b of prog.image) image[b.addr] = b.value;
  const at = bannerAt();
  const room = WORDS - at;
  const bytes: number[] = [];
  const chars = [...text];
  let used = 0;
  for (const ch of chars) {
    if (used >= maxChars) break;
    const codes = ch === '\n' ? [0x0d, 0x0a] : encodeAscii(ch, { version: 1963 }).map((u) => parseInt(u.code, 16));
    // 00H would end the banner early: a NUL (or anything without a code) is left out
    const ok = codes.filter((c) => c !== 0);
    if (bytes.length + ok.length > room) break;
    bytes.push(...ok);
    used++;
  }
  bytes.forEach((b, i) => (image[at + i] = b & 0x7f));
  return { image, bytes, used, fitted: chars.slice(0, used).join(''), overflow: chars.slice(used).join('') };
}

/** The banner text a chip holds (its bytes after the program, up to the first 00H). */
export function bannerText(words: readonly number[]): string {
  let s = '';
  for (let a = bannerAt(); a < WORDS; a++) {
    const b = words[a] & 0x7f;
    if (!b) break;
    s += b === 0x0d ? '' : b === 0x0a ? '\n' : String.fromCharCode(b);
  }
  return s;
}

export class BannerBoard {
  readonly cpu = new I8008();
  readonly runner: CpuRunner<I8008>;
  readonly tty: Model33;
  /** The chip in the PROM socket, or null. */
  socket: Eprom1702A | null = null;
  /** Output port 8's latch: bit 0 drives the Teletype line (1 = mark). Preset at power-up. */
  port8 = 0xff;
  /** Times RESET was pressed. */
  resets = 0;
  /** Every unit the program put on the line: the level and when. */
  readonly unitOut = new Emitter<{ level: boolean; t: Time }>();
  readonly changed = new Emitter<void>();
  private readonly offs: (() => void)[] = [];

  constructor(readonly sim: Sim) {
    // one event per instruction until the model's fast clock sets `ahead`; lean records
    this.runner = new CpuRunner(sim, this.cpu, { stepName: 'instruction', lean: true });
    this.tty = new Model33(sim, { set: 'KSR', ascii: 1963, duplex: 'full', name: 'the board’s Teletype' });
    this.cpu.io = {
      in: () => 0xff,
      out: (port, v) => {
        if (port !== 8) return;
        this.port8 = v & 0xff;
        const level = (v & 1) === 1;
        this.tty.line.toTerminal.set(level);
        this.unitOut.emit({ level, t: this.cpu.execTime });
      },
      outside: (port) => port === 8,
    };
    // nothing has run yet: the 8008 waits for RESET
    this.cpu.halted = true;
    this.cpu.haltReason = 'not started';
    this.offs.push(this.runner.changed.on(() => this.changed.emit()));
  }

  /** Put a chip in the PROM socket (null takes it out). The board is stopped while the socket is open. */
  insert(chip: Eprom1702A | null): void {
    if (this.runner.running) this.runner.abort();
    this.socket = chip;
    this.changed.emit();
  }

  /**
   * RESET: the 8008 starts at 0000H, reading its program and the banner from
   * the PROM. (An empty socket reads FFH everywhere: on the 8008, HLT.)
   */
  reset(): void {
    this.runner.abort();
    const chip = this.socket;
    const words = chip ? chip.readAll() : new Array<number>(WORDS).fill(0xff);
    for (let a = 0; a < WORDS; a++) this.cpu.memory.write(a, words[a], 'the PROM');
    this.cpu.reset();
    this.resets++;
    this.runner.resetCount();
    this.runner.run();
    this.changed.emit();
  }

  get running(): boolean {
    return this.runner.running;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.runner.dispose();
    this.tty.dispose();
    this.unitOut.clear();
    this.changed.clear();
  }
}

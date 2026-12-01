/** A6's Then panel: the history, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'The American Standards Association approved X3.4, the American Standard Code for Information Interchange, on 17 June 1963: seven bits, 128 positions, with capitals, digits, punctuation and controls, and columns 6 and 7 left unassigned. That October the international committee (ISO/TC 97/SC 2) put the small letters there, and made the unassigned "format effector 0" a backspace, so an accented letter could be sent as the letter, a backspace and the accent. The United States adopted the revision as X3.4-1967 on 5 July 1967; ISO published it as Recommendation 646 that December.',
    'The layout is deliberate. "Capital and small letters differ only with respect to bit-6; this is one of the many points taken into account to simplify the design of associated keyboards" (a British account of the ISO draft, 1964). The digits sit in column 3, so their low four bits are the digit in binary. The first two columns are controls, commands to the machine rather than characters to print.',
    'Carriage return and line feed are two characters because a printing machine makes two motions: "Line Feed moves the paper a unit distance and Carriage Return moves back to the left margin" (the same account). Teleprinters sent both, and so does every line of an HTTP header and an email.',
    'The eighth bit is for checking. The Teletype Model 33 was shipped with even parity: the eighth bit is set so that the count of ones in all eight is even, and a single bit turned over on the line makes it odd.',
  ],
  simplifications: [
    'The line is a perfect start-stop line at the Model 33\'s 110 baud: one start unit, the seven bits low-order first, the parity bit, two stop units (src/core/serial.ts). The receiver samples each unit in its middle.',
    'Your terminal is a box with its code bars shown as lamps; you type on your own keyboard or click the chart. A newline in the message is typed as RETURN and then LINE FEED. A typist types as fast as the line takes the characters (the Model 33 locked its keys while a character went out), with 20 ms between them (assumed).',
    'The other maker\'s printer is a page printer with the library\'s teleprinter carriage (72 columns; its speeds are the carriage part\'s assumptions). It prints the graphics, moves for CR, LF, BS and the tab (stops every 8 columns, assumed), rings its bell for BEL, and does nothing for the other controls, DEL, or 1963\'s unassigned positions.',
    'In 1963 position 0/8 was "format effector 0", with no defined meaning; this printer does nothing for it. It became the backspace in the international drafts from late 1963, and in the American standard of 1967.',
    'With 1963\'s code, a small letter typed is sent as its capital (what a capitals-only keyboard did); the Code lens can drop it instead. ^ and _ go as 1963\'s ↑ and ←; { | } ~ and ` had no 1963 position and cannot be sent. Characters outside ASCII lose their accents (é goes as e), as the codes library does.',
    'On a parity error this printer prints nothing and lights its lamp, and the far end of the message gets a mark (U+FFFD) for the character. Real equipment differed: the Model 33 itself did not check parity on receiving; computers and later terminals did.',
    'The noise button turns over exactly one chosen bit of the next character. Two bits turned over in one character keep the count even and pass the check; that is described, not offered.',
    'Your friend is a figurine at the scale of the machines.',
  ],
  sources: [
    'ASA X3.4-1963, *American Standard Code for Information Interchange* (17 June 1963): the code chart and legend (scanned in T. Jennings, "An annotated history of some character codes"), as given in src/codes/ascii.ts.',
    'USAS X3.4-1967 and V. Cerf, RFC 20, *ASCII format for Network Interchange* (1969): the 1967 chart and the names of its controls and graphics, as given in src/codes/ascii.ts.',
    'E. N. Fischer, "The Evolution of Character Codes, 1874–1968" (2000): the ISO decisions of October 1963 (small letters in columns 6 and 7, format effector 0 made the backspace), X3.4-1965, X3.4-1967 (adopted 5 July 1967), ISO 646 and CCITT No. 5.',
    'A British account of the ISO draft 7- and 6-bit codes (1964), in E. N. Fischer\'s collection *Source documents on the history of character codes, 1964* (Internet Archive): "Capital and small letters differ only with respect to bit-6"; the meanings of carriage return, line feed, backspace and bell; even parity on seven-bit punched tape.',
    'ASA X3.15-1966 (low-order bit first on a serial line), ECMA-10 (1965, eight-hole tape) and Teletype Bulletin 310B (the Model 33\'s even parity and 110 baud), as cited in src/codes/ascii.ts.',
  ],
};

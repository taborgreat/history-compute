/** M2's Then panel: the token theory and its critics, cuneiform, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';
import { CUNEIFORM_SOURCES } from '../../codes/cuneiform';

export const THEN: StationThen = {
  notes: [
    'Small clay tokens turn up across the Near East from about 7500 BCE. **Denise Schmandt-Besserat** argued that they were counters for goods: cones, spheres and disks for measures of grain, an ovoid for a jar of oil, a disk with a cross for a sheep, one token for each unit. About 3300 BCE (at Habuba Kabira and Susa, for example) tokens were sealed in hollow clay balls, and their shapes were pressed on the outside so the contents could be read without breaking the seal. About 3200 BCE solid tablets with impressed signs replaced the envelopes; about 3100 BCE signs were drawn with a pointed stylus; and by about 3000 BCE some signs stood for sounds.',
    'Her broad sequence (counters in envelopes, then tablets with number signs, then pictographs) is widely accepted; her readings of particular shapes are not. **Paul Zimansky** (1993) pointed out that virtually none of her "complex" tokens has been found inside an envelope, that her sheep token is known from only fifteen examples in her catalogue, and that there is no reason to think a shape meant the same thing everywhere for thousands of years. Envelopes held mostly plain tokens. The bench uses her readings, as the spec asks, and this is the debate behind them.',
    'In Uruk, about 3200 BCE, the first tablets were accounts: who owed what. Their signs, drawn and pressed into clay, became wedges pressed with a cut reed: cuneiform. By the Old Babylonian period (about 1900–1600 BCE) a letter was written mostly by sound, in syllable signs, with Sumerian word signs for common words, and many were sealed in clay envelopes for the road. One that survives was written to a trader at Ur, Ea-nasir, by a customer, Nanni, complaining about bad copper (about 1750 BCE; British Museum).',
    'A Sumerian proverb praises the scribe whose hand can keep up with the mouth. It took years at school to get there, and someone at the far end with the same training to read what came.',
  ],
  simplifications: [
    'v1–v2: the token shapes mean what Schmandt-Besserat says they mean (a disk with a cross is a sheep, a cone a measure of grain, an ovoid a jar of oil, a tetrahedron a day’s work), one token for each, at most 30 of a kind. Everything in a message that is not a count of these goods cannot be made into tokens and is lost. The envelope is shown as an open bowl closed with a lid; how the hollow balls were made around their tokens is not certain.',
    'v3: the signs are a small real set (src/codes/cuneiform.ts): the number signs, about thirty Sumerian word signs (UDU sheep, UR5.RA a loan, ŠE barley, KÙ.BABBAR silver…), and the Old Babylonian syllable signs. English words are spelled by sound with simple rules on their letters: e is written with the i-signs (many signs were read both ways), o as u, f as p, v and w with the PI sign, h as ḫ; a sound with no vowel cannot be written. So "arrived" reaches Ur as "ariwid". A real scribe would have put the message into Akkadian.',
    'The signs are drawn in the standard shapes cuneiform fonts use, which are Neo-Assyrian (first millennium BCE), not an Old Babylonian scribe’s. The tablet keeps a gap between words and no punctuation; real tablets ran the signs on, and the reader found the words. Real letters began "To X say: thus says Y" (a-na X qí-bí-ma um-ma Y-ma); the bench writes only the message.',
    'Above 59, numbers are written the Old Babylonian place-value way with no zero, so 60 is written exactly like 1 and read back as one, as a real reader without context would.',
    'Times are assumed (no measured figures were found): half a second for each wedge, with each sign’s wedges counted by eye from its standard shape; two seconds to set a token in the envelope and two more to press it on the outside; two minutes to close an envelope or wrap a case; fifteen seconds to roll a seal; at the far end a second to count each token and a second and a half to read each sign. Wet clay takes a wedge for six hours, then stiffens; scribes kept unfinished tablets damp.',
    'The case’s address reads a-na ur, "to Ur"; real envelopes named the person and carried the sender’s seal impression. The cylinder seal rolled here shows a made-up frieze of animals and people.',
    'The messenger walks 30 km a day, eight hours a day, resting at night (core/carry.ts, from Herodotus); with a donkey, 25 km a day (Old Assyrian caravans). Uruk to Ur is about 60 km in a straight line between the two sites; the real way along the canals was longer, and many letters went by boat.',
    'The tablet, tokens, envelope and stylus are at real size; the people are figurines at the scale of the bench, and the road is a strip map.',
  ],
  sources: [
    'D. Schmandt-Besserat, *Before Writing*, vol. 1: *From Counting to Cuneiform* (Austin, 1992); *How Writing Came About* (Austin, 1996).',
    'D. Schmandt-Besserat, "Tokens and Writing: The Cognitive Development" (University of Texas): token shapes and meanings; envelopes about 3300 BCE; impressed tablets about 3200 BCE; pictographs about 3100 BCE; phonetic signs about 3000 BCE.',
    'P. Zimansky, review of *Before Writing*, *Journal of Field Archaeology* 20 (4): 513–517 (1993): the critique of the complex tokens and of the sheep token.',
    'P. Amiet, "Il y a 5000 ans les Élamites inventaient l’écriture", *Archeologia* 12: 16–23 (1966): tokens (calculi) in clay envelopes at Susa.',
    ...CUNEIFORM_SOURCES,
    'Herodotus, *Histories* 5.53 (the foot pace used by core/carry.ts); K. R. Veenhof, *Aspects of Old Assyrian Trade and its Terminology* (Leiden, 1972) on donkey caravans.',
    'Pleiades gazetteer of ancient places: the locations of Uruk (Warka) and Ur (Tell el-Muqayyar), about 60 km apart.',
    'British Museum: the letter from Nanni to Ea-nasir, Ur, about 1750 BCE (BM 131236).',
  ],
};

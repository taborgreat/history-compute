/**
 * The codebook (vocabulaire) both ends of the line share: how a dispatch is
 * turned into numbered signals at Lille and back into words at Paris. Pure.
 *
 * The SHAPE is Chappe's 1795 code (Holzmann 1995; Dilhac 2001):
 *  - the FIRST DIVISION: 92 single signs for the letters, the figures 0–9 and
 *    some frequent syllables, each sent as one signal and then CLOSED (both
 *    indicators folded at the end);
 *  - the SECOND DIVISION: a book of 92 pages of 92 lines (8,464 entries) of
 *    syllables, words and phrases, each sent as two signals, the page and then
 *    the line (Dilhac and the Code Chappe article; Holzmann 1995 has line, then
 *    page).
 * The CONTENT is the bench's own, in English: the original tables are lost,
 * and which word stood on which line was a secret even from the stationnaires.
 *  - Division 1 here: A–Z, 0–9, an end-of-word sign, punctuation, and the 44
 *    commonest English letter pairs (Norvig 2013, after Mayzner) for the
 *    "frequent syllables".
 *  - Division 2 here: about six hundred common words, the words of the period's
 *    dispatches, and a few whole phrases, set out in alphabetical order across
 *    the 92 pages.
 */
import { stripAccents } from '../../codes';
import type { Unit } from '../../contracts/thread';

// --- division 1: single signs ---------------------------------------------------------------

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const DIGITS = '0123456789'.split('');
/** The end-of-word sign, written as a space. */
export const WORD_END = ' ';
const PUNCT = ['.', ',', '?', "'", '-', ':', ';', '!', '(', ')', '&'];
/** The commonest English letter pairs, most frequent first (Norvig 2013, Mayzner revisited). */
const PAIRS = 'TH HE IN ER AN RE ON AT EN ND TI ES OR TE OF ED IS IT AL AR ST TO NT NG SE HA AS OU IO LE VE CO ME DE HI RI RO IC NE EA RA CE LI CH'.split(' ');

/** Division 1, signs 1–92. */
export const DIVISION_1: string[] = [...LETTERS, ...DIGITS, WORD_END, ...PUNCT, ...PAIRS];
if (DIVISION_1.length !== 92) throw new Error(`division 1 has ${DIVISION_1.length} signs, not 92`);
const DIV1_INDEX = new Map(DIVISION_1.map((s, i) => [s, i + 1]));

// --- division 2: the book of 92 pages ---------------------------------------------------------

/** Phrases that have a line of their own (the period's vocabularies held phrases as well as words). */
const PHRASES = [
  'I AM REPLYING TO YOUR LAST DISPATCH',
  'RESTORED TO THE REPUBLIC',
  'HAS BEEN RETAKEN',
  'THE ARMY OF THE NORTH',
  'THE NATIONAL CONVENTION',
  'THE COMMITTEE OF PUBLIC SAFETY',
  'THE ENEMY HAS',
  'WRITE BACK',
  'AS SOON AS POSSIBLE',
  'AWAIT FURTHER ORDERS',
  'ON THE WAY',
];

const WORDS = `
A ABLE ABOUT ABOVE ACCEPT ACROSS ACT ACTION ADD AFTER AGAIN AGAINST AGO AGREE AHEAD AID AIR ALL ALLOW ALMOST ALONE ALONG
ALREADY ALSO ALTHOUGH ALWAYS AM AMONG AMSTERDAM AN AND ANOTHER ANSWER ANY ANYTHING APPEAR APPROACH ARE AREA ARMS ARMY AROUND
ARRIVAL ARRIVE ARRIVED ARRIVES AS ASK ASSEMBLY AT ATTACK AWAIT AWAY BACK BAD BANK BATTALION BATTLE BE BEAR BECAUSE BECOME
BEEN BEFORE BEGIN BEGUN BEHIND BEING BELGIUM BELOW BEST BETTER BETWEEN BIG BOAT BODY BOOK BOTH BOULOGNE BREAD BREST BRIDGE
BRING BROTHER BROUGHT BRUSSELS BUILD BURNED BUSINESS BUT BUY BY CALL CALLED CAME CAMP CAN CANNON CANNOT CAPTAIN CAPTURED
CARE CARRY CASE CAUSE CAVALRY CERTAIN CHANGE CHILD CHILDREN CITIZEN CITY CLEAR CLOSE CLOSED COAST COLD COLUMN COME COMING
COMMAND COMMANDER COMMITTEE COMPANY CONDE CONTINUE CONVENTION CONVOY CORN COST COULD COUNTRY COURIER COURSE CROSSED DANGER
DARK DAY DAYS DEAD DEAR DECREE DEFEAT DEFEATED DEPART DEPARTED DID DIFFERENT DISPATCH DIVISION DO DOES DONE DOOR DOUBT DOWN
DUNKIRK DURING EACH EARLY EAST EIGHT ELSE END ENEMY ENOUGH ENTERED EVEN EVENING EVER EVERY EXPECT EYE FACE FACT FAIR FALL
FALLEN FAMILY FAR FATHER FEW FIELD FIFTY FIND FINE FIRE FIRST FIVE FLAG FLEET FOG FOLLOW FOOD FOOT FOR FORCE FORCES FORM
FORTRESS FORTY FORWARD FOUND FOUR FRANCE FRENCH FRIDAY FRIEND FRIENDS FROM FRONT FULL FURTHER GARRISON GAVE GENERAL GET GIVE
GIVEN GLAD GO GOD GOING GOLD GONE GOOD GOT GRAIN GREAT GROUND GUARD GUNS HAD HALF HAND HAPPY HARBOUR HAS HAVE HE HEAD HEALTH
HEAR HEARD HEAVY HELD HELP HER HERE HIGH HILL HIM HIS HOLD HOLLAND HOME HOPE HORSE HOUR HOURS HOUSE HOW HUNDRED I IF ILL IMMEDIATELY
IN INFANTRY INFORM INSTEAD INTO IS IT ITS JOIN JUST KEEP KILLED KIND KING KNOW KNOWN LAND LARGE LAST LATE LATER LAW LEAD LEARN
LEAST LEAVE LEFT LESS LET LETTER LETTERS LIFE LIGHT LIKE LILLE LINE LITTLE LIVE LONG LOOK LOSS LOST LOVE LOW LYON MADE MAINZ
MAKE MAN MANY MARCH MARCHED MARCHING MARSEILLE MAY ME MEAN MEET MEN MESSAGE MET MIDDAY MIGHT MILAN MILE MILES MIND MINISTER
MINUTES MISS MONDAY MONEY MONTH MORE MORNING MOST MOTHER MOVE MOVED MUCH MUST MY NAME NAVY NEAR NEED NEVER NEW NEWS NEXT NIGHT
NINE NO NONE NOON NOR NORTH NOT NOTHING NOW NUMBER OF OFF OFFICE OFFICER OFTEN OLD ON ONCE ONE ONLY OPEN OR ORDER ORDERED
ORDERS OTHER OUR OUT OVER OWN PAPER PARIS PART PASS PASSED PEACE PEOPLE PERHAPS PLACE PLAN PLEASE POINT PORT POSITION POSSIBLE
POWDER PRESENT PRICE PRISONERS PROMISE PUBLIC PUT QUESNOY QUICK QUICKLY QUITE RAIN RATHER READ READY REAL RECEIVED REMAIN
REPLY REPORT REPRESENTATIVE REPUBLIC REST RETAKEN RETREAT RETURN RETURNED RIGHT RIVER ROAD ROUEN RUN SAFE SAFELY SAFETY SAID
SAILED SAME SATURDAY SAW SAY SEA SECOND SECRET SEE SEEN SEND SENT SET SEVEN SEVERAL SHALL SHE SHIP SHIPS SHORT SHOULD SHOW
SIDE SIEGE SIGNAL SINCE SISTER SIX SMALL SO SOLDIERS SOME SON SOON SORRY SOUTH SPEAK STAND START STATION STAY STILL STOP
STORM STRASBOURG STRONG SUCH SUNDAY SUPPLIES SURE SURRENDER SURRENDERED TAKE TAKEN TELEGRAPH TELL TEN THAN THANK THAT THE
THEIR THEM THEN THERE THESE THEY THING THINK THIRD THIS THOSE THOUGH THOUSAND THREE THROUGH THURSDAY TIME TO TODAY TOGETHER
TOLD TOMORROW TONIGHT TOO TOOK TOULON TOWARD TOWER TOWN TRAIN TROOPS TRUE TRY TUESDAY TURIN TWENTY TWO UNDER UNTIL UP UPON
US USE VALENCIENNES VERY VICTORY WAIT WAITING WALL WANT WAR WAS WATER WAY WE WEATHER WEDNESDAY WEEK WELL WENT WERE WEST
WHAT WHEN WHERE WHETHER WHICH WHILE WHO WHOLE WHY WIFE WILL WIND WINTER WISH WITH WITHIN WITHOUT WOMAN WORD WORK WOUNDED
WRITE WRITTEN WRONG YEAR YES YESTERDAY YET YOU YOUNG YOUR`
  .trim()
  .split(/\s+/);

export interface BookEntry {
  page: number;
  line: number;
  text: string;
}

/** Division 2: every entry, in page and line order. */
export const BOOK: BookEntry[] = (() => {
  const all = [...new Set([...WORDS, ...PHRASES])].sort((a, b) => a.localeCompare(b));
  const out: BookEntry[] = [];
  const pages = 92;
  for (let p = 1; p <= pages; p++) {
    const from = Math.floor(((p - 1) * all.length) / pages);
    const to = Math.floor((p * all.length) / pages);
    const onPage = all.slice(from, to);
    // spread the page's entries over its 92 lines, as a sparse book would look
    onPage.forEach((text, j) => out.push({ page: p, line: 1 + Math.floor((j * 92) / Math.max(1, onPage.length)), text }));
  }
  return out;
})();

const BY_TEXT = new Map(BOOK.map((e) => [e.text, e]));
const BY_PLACE = new Map(BOOK.map((e) => [`${e.page}.${e.line}`, e]));
/** The longest phrase in the book, in words. */
const LONGEST = Math.max(...BOOK.map((e) => e.text.split(' ').length));

export function bookEntry(page: number, line: number): BookEntry | undefined {
  return BY_PLACE.get(`${page}.${line}`);
}

export function lookUp(text: string): BookEntry | undefined {
  return BY_TEXT.get(text.toUpperCase());
}

/** The entries on one page. */
export function page(p: number): BookEntry[] {
  return BOOK.filter((e) => e.page === p);
}

// --- the dispatch as entries ---------------------------------------------------------------------

/** One item of a dispatch: a book entry (two signals), or a first-division sign (one signal, closed). */
export type Entry =
  | { kind: 'book'; text: string; page: number; line: number; from: number; to: number }
  | { kind: 'sign'; text: string; n: number; from: number; to: number };

/** Signals for an entry: the book's page and line, or the one sign. */
export function entrySignals(e: Entry): number[] {
  return e.kind === 'book' ? [e.page, e.line] : [e.n];
}

/** How the entry is written in the director's register: '34.46' or '17'. */
export function entryCode(e: Entry): string {
  return e.kind === 'book' ? `${e.page}.${e.line}` : String(e.n);
}

/** What the codebook can carry: capitals, figures, a little punctuation. Accents are dropped (é → E). */
export function normalise(text: string): string {
  return stripAccents(text).toUpperCase().replace(/[\r\n\t ]/g, ' ');
}

const WORD_CHAR = /[A-Z0-9'-]/;
const SIGN_PUNCT = new Set(PUNCT.filter((p) => p !== "'" && p !== '-'));
/** Punctuation written straight after the word before it. */
const CLOSING = new Set(['.', ',', '?', ':', ';', '!', ')']);

interface Token {
  text: string;
  kind: 'word' | 'punct';
  from: number;
  to: number;
}

/** Split normalised text into words and punctuation, with their places in the text (code points). */
function tokens(text: string): Token[] {
  const cs = Array.from(text);
  const out: Token[] = [];
  let i = 0;
  while (i < cs.length) {
    const c = cs[i];
    if (WORD_CHAR.test(c)) {
      let j = i;
      while (j < cs.length && WORD_CHAR.test(cs[j])) j++;
      out.push({ text: cs.slice(i, j).join(''), kind: 'word', from: i, to: j });
      i = j;
    } else {
      if (SIGN_PUNCT.has(c)) out.push({ text: c, kind: 'punct', from: i, to: i + 1 });
      i++;
    }
  }
  return out;
}

/**
 * The Lille director's work: the dispatch as codebook entries. Whole phrases
 * and words from the book where it has them (longest first); anything else
 * spelled with the first division, using a letter pair wherever one fits; an
 * end-of-word sign after a spelled word when another word follows.
 * `useBook: false` spells everything (to compare).
 */
export function encodeDispatch(text: string, opts: { useBook?: boolean } = {}): Entry[] {
  const useBook = opts.useBook ?? true;
  const norm = normalise(text);
  const toks = tokens(norm);
  const out: Entry[] = [];
  for (let t = 0; t < toks.length; ) {
    const tok = toks[t];
    if (tok.kind === 'punct') {
      out.push({ kind: 'sign', text: tok.text, n: DIV1_INDEX.get(tok.text)!, from: tok.from, to: tok.to });
      t++;
      continue;
    }
    // the longest run of words that is a line in the book
    let hit: { e: BookEntry; n: number } | null = null;
    if (useBook) {
      for (let n = Math.min(LONGEST, toks.length - t); n >= 1; n--) {
        const run = toks.slice(t, t + n);
        if (run.some((x) => x.kind !== 'word')) continue;
        const e = BY_TEXT.get(run.map((x) => x.text).join(' '));
        if (e) {
          hit = { e, n };
          break;
        }
      }
    }
    if (hit) {
      out.push({ kind: 'book', text: hit.e.text, page: hit.e.page, line: hit.e.line, from: tok.from, to: toks[t + hit.n - 1].to });
      t += hit.n;
      continue;
    }
    // spell it
    const cs = tok.text;
    for (let i = 0; i < cs.length; ) {
      const pair = cs.slice(i, i + 2);
      const sign = pair.length === 2 && DIV1_INDEX.has(pair) ? pair : cs[i];
      const n = DIV1_INDEX.get(sign);
      if (n) out.push({ kind: 'sign', text: sign, n, from: tok.from + i, to: tok.from + i + sign.length });
      i += sign.length;
    }
    const next = toks[t + 1];
    if (next && next.kind === 'word') out.push({ kind: 'sign', text: WORD_END, n: DIV1_INDEX.get(WORD_END)!, from: tok.to, to: tok.to });
    t++;
  }
  return out;
}

/** A director at Paris writing down what the entries say, with the spacing a clerk would give them. */
export class FairCopy {
  text = '';
  private pendingSpace = false;

  /** Add one entry; returns the text it added. */
  add(e: { kind: 'book' | 'sign'; text: string }): string {
    const before = this.text.length;
    const t = e.text;
    const space = () => {
      if (this.text && !this.text.endsWith(' ')) this.text += ' ';
    };
    if (e.kind === 'book' || t === '&') {
      // a whole word: a space before it, and one owed after it
      space();
      this.text += t;
      this.pendingSpace = true;
    } else if (t === WORD_END) {
      space();
      this.pendingSpace = false;
    } else if (CLOSING.has(t)) {
      this.text += t;
      this.pendingSpace = true;
    } else if (t === "'" || t === '-') {
      this.text += t;
      this.pendingSpace = false;
    } else {
      // a letter, figure or letter pair of a spelled word (or an opening bracket)
      if (this.pendingSpace) space();
      this.text += t;
      this.pendingSpace = false;
    }
    return this.text.slice(before);
  }
}

/** The text the far end writes down for these entries. */
export function decodeEntries(entries: { kind: 'book' | 'sign'; text: string }[]): string {
  const f = new FairCopy();
  for (const e of entries) f.add(e);
  return f.text.trim();
}

/** Look up a first-division sign. */
export function division1(n: number): string | undefined {
  return DIVISION_1[n - 1];
}

/** The number of signals a dispatch of these entries takes (not counting the start and end service signals). */
export function signalCount(entries: Entry[]): number {
  return entries.reduce((s, e) => s + entrySignals(e).length, 0);
}

// --- the adapter's units ---------------------------------------------------------------------------------

/** Text into the code's units: one unit per entry, its code '34.46' (page.line) or '17' (a first-division sign). */
export function encodeUnits(text: string): Unit[] {
  return encodeDispatch(text).map((e) => ({ char: e.text, code: entryCode(e), kind: 'char' as const }));
}

/** Units back into text, read from their codes through the book (as the Paris director would). */
export function decodeUnits(units: readonly Unit[]): string {
  const entries: { kind: 'book' | 'sign'; text: string }[] = [];
  for (const u of units) {
    const m = /^(\d+)\.(\d+)$/.exec(u.code);
    if (m) {
      const e = bookEntry(Number(m[1]), Number(m[2]));
      if (e) entries.push({ kind: 'book', text: e.text });
    } else if (/^\d+$/.test(u.code)) {
      const s = division1(Number(u.code));
      if (s !== undefined) entries.push({ kind: 'sign', text: s });
    }
  }
  return decodeEntries(entries);
}

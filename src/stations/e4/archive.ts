/**
 * The archive both drives hold (headless): 1,000 messages, one a day for the
 * 1,000 days before the bench's date, each a record of 100 characters:
 *
 *   cols 1–10   the date, 1957-03-14
 *   cols 12–23  from
 *   cols 25–36  to
 *   cols 38–100 the text (63 characters)
 *
 * On the tape (UNIVAC): the records in date order, six to a block, each a
 * 10-word item (120 characters, the last 20 blank), as UNIVAC programmers
 * packed six ten-word items into a 60-word block. On the disk (RAMAC): each
 * record at the address its date gives: YMMDD, Y the year counted from the
 * archive's first (0–4), so 14 March in the third year is 20314: disk 20,
 * track 31, record 4. Every date has its own place: no index, no search.
 */
import { addDays, type CalendarDate } from '../../core/calendar';
import { Rng } from '../../core/rng';

export const RECORDS = 1000;
export const RECORD_CHARS = 100;
export const ITEM_CHARS = 120;
export const ITEMS_PER_BLOCK = 6;
/** Text columns in a record. */
export const TEXT_CHARS = 63;

export interface ArchiveRecord {
  n: number;
  date: CalendarDate;
  from: string;
  to: string;
  text: string;
}

const NAMES = ['ADA', 'BEN', 'CORA', 'DAN', 'EDITH', 'FRANK', 'GRACE', 'HAL', 'IRIS', 'JOE', 'KAY', 'LEO', 'MAE', 'NED', 'OLIVE', 'PAUL'];
const PLACES = ['CHICAGO', 'BOSTON', 'DENVER', 'MEMPHIS', 'TOLEDO', 'TULSA', 'ALBANY', 'DAYTON', 'OMAHA', 'SAVANNAH'];
const GOODS = ['SPOOLS', 'CRATES OF BOLTS', 'BALES', 'DRUMS OF OIL', 'REAMS', 'CASES', 'SACKS OF FLOUR', 'COILS OF WIRE'];
const VERBS = ['SHIPS', 'ARRIVES', 'IS HELD', 'LEAVES', 'IS DELAYED', 'IS CONFIRMED'];
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

export function pad(s: string, n: number): string {
  const a = Array.from(s).slice(0, n);
  return a.join('') + ' '.repeat(Math.max(0, n - a.length));
}

export function fmtDate(d: CalendarDate): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

/** A record as its 100 characters. */
export function recordText(r: ArchiveRecord): string {
  return `${fmtDate(r.date)} ${pad(r.from, 12)} ${pad(r.to, 12)} ${pad(r.text, TEXT_CHARS)}`;
}

/** Read a record's fields back from its characters (as read off the tape or the disk). */
export function parseRecord(s: string): { date: string; from: string; to: string; text: string } {
  const a = Array.from(s);
  return { date: a.slice(0, 10).join(''), from: a.slice(11, 23).join('').trim(), to: a.slice(24, 36).join('').trim(), text: a.slice(37, 100).join('').trim() };
}

/** The disk address of a date: YMMDD, the year counted from the archive's first. */
export function dateAddress(d: CalendarDate, firstYear: number): number {
  const y = d.year - firstYear;
  if (y < 0 || y > 4) throw new Error(`no disk address for ${fmtDate(d)}: the archive's years are ${firstYear}–${firstYear + 4}`);
  return y * 10000 + d.month * 100 + d.day;
}

/** The 1,000 days of messages before `today`, the oldest first. */
export function buildArchive(today: CalendarDate, special?: { date: CalendarDate; from: string; to: string; text: string }): ArchiveRecord[] {
  const rng = new Rng(1951);
  const first = addDays(today, -RECORDS);
  const out: ArchiveRecord[] = [];
  for (let n = 0; n < RECORDS; n++) {
    const date = addDays(first, n);
    const from = rng.pick(NAMES);
    let to = rng.pick(NAMES);
    if (to === from) to = NAMES[(NAMES.indexOf(from) + 3) % NAMES.length];
    const k = rng.int(3);
    const text =
      k === 0
        ? `${10 * (1 + rng.int(60))} ${rng.pick(GOODS)} ${rng.pick(VERBS)} ${rng.pick(DAYS)} FOR ${rng.pick(PLACES)}`
        : k === 1
          ? `MEET THE ${1 + rng.int(11)} OCLOCK TRAIN FROM ${rng.pick(PLACES)} ${rng.pick(DAYS)}`
          : `ORDER ${1000 + rng.int(9000)} ${rng.pick(VERBS)} - CALL ${rng.pick(NAMES)} IN ${rng.pick(PLACES)}`;
    out.push({ n, date, from, to, text });
  }
  if (special) {
    const i = out.findIndex((r) => r.date.year === special.date.year && r.date.month === special.date.month && r.date.day === special.date.day);
    if (i >= 0) out[i] = { n: i, date: out[i].date, from: special.from, to: special.to, text: special.text };
  }
  return out;
}

/** The tape's blocks: six 120-character items each (a record and 20 blank characters). */
export function tapeBlocks(records: ArchiveRecord[]): string[] {
  const blocks: string[] = [];
  for (let i = 0; i < records.length; i += ITEMS_PER_BLOCK) {
    blocks.push(
      records
        .slice(i, i + ITEMS_PER_BLOCK)
        .map((r) => pad(recordText(r), ITEM_CHARS))
        .join(''),
    );
  }
  return blocks;
}

/** The items in a block's 720 characters. */
export function blockItems(block: string): string[] {
  const a = Array.from(block);
  const out: string[] = [];
  for (let i = 0; i < ITEMS_PER_BLOCK; i++) out.push(a.slice(i * ITEM_CHARS, i * ITEM_CHARS + RECORD_CHARS).join(''));
  return out;
}

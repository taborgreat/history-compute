/**
 * E4 · Magnetic tape and the first disk: UNIVAC (1951) and RAMAC (1956). The
 * headless bench: one archive of 1,000 messages held two ways, side by side.
 *
 *  v1  UNIVAC's tape: the archive on a reel on Uniservo 1, a blank reel on
 *      Uniservo 2 for the new tape an update writes (src/parts/tape-drive)
 *  v2  IBM's RAMAC: the archive on the 350 disk file (src/parts/disk-drive)
 *
 * Both are live in both versions, so the same lookup can run on both at once;
 * the version picks the one in front, the one the message goes into, and the
 * one the Wire lens watches. A lookup on tape winds from the start, reading
 * block after block until the date turns up; on the disk the date is the
 * address: one seek, one turn at most. An update on tape copies the whole tape
 * onto the new reel; on the disk one record is rewritten in place.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { addDays, type CalendarDate } from '../../core/calendar';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { DiskFile, fmtAddress, type DiskOp } from '../../parts/disk-drive/model';
import { decodeRamac, encodeRamac } from '../../parts/disk-drive/ramac-code';
import { TapeDrive, TapeReel, type TapeOp } from '../../parts/tape-drive/model';
import { decodeUnivac, encodeUnivac, univacText } from '../../parts/tape-drive/univac-code';
import { blockItems, buildArchive, dateAddress, fmtDate, ITEMS_PER_BLOCK, pad, parseRecord, recordText, RECORDS, tapeBlocks, TEXT_CHARS, type ArchiveRecord } from './archive';

export type E4Version = 'v1' | 'v2';
export function versionOf(v: string | null): E4Version {
  return v === 'v2' ? 'v2' : 'v1';
}

/** The bench's date: an October in each machine's time (the archive is the 1,000 days before it). */
export const TODAY: Record<E4Version, CalendarDate> = { v1: { year: 1953, month: 10, day: 7 }, v2: { year: 1957, month: 10, day: 7 } };

/** The message from last March, in the archive on the 14th (made up to carry the message). */
export const LAST_MARCH = { from: 'FRIEND', to: 'YOU', text: 'THE 400 SPOOLS SHIP ON 2 MAY - KEEP THIS NOTE - BEN' };

/** A typist's pace at the Unityper or the keypunch (assumed): about 5 characters a second. */
export const TYPIST_CPS = 5;

export type Medium = 'tape' | 'disk';

/** One lookup or update, as it went. */
export interface Job {
  id: number;
  medium: Medium;
  kind: 'find' | 'update';
  /** The record wanted (its number in the archive) and its date. */
  record: number;
  date: string;
  startedAt: Time;
  doneAt: Time | null;
  /** Tape: blocks read (and written); disk: seeks made. */
  blocksRead: number;
  blocksWritten: number;
  seeks: number;
  /** What was found (the record's characters), or null. */
  found: string | null;
  note: string;
}

export interface E4Model extends StationModel {
  readonly version: E4Version;
  readonly today: CalendarDate;
  readonly firstYear: number;
  readonly records: ArchiveRecord[];
  /** Uniservo 1 (the archive) and Uniservo 2 (the new tape). */
  readonly tape: TapeDrive;
  readonly tape2: TapeDrive;
  readonly disk: DiskFile;
  readonly jobs: Job[];
  readonly changed: Emitter<void>;
  /** The record the bench is after now (for the views' marks). */
  wanted: number | null;
  /** The typist is keying the message in. */
  typing: boolean;
  /** You are reading the record read back, until this time (null: not reading). */
  readingUntil: Time | null;
  /** The date of record n, and the record of a date. */
  dateOf(n: number): CalendarDate;
  recordOf(d: CalendarDate): number;
  addressOf(n: number): number;
  /** Find record n: on tape (rewind if need be, then read forward till its block) or on disk (one read at its address). */
  find(medium: Medium, n: number, done?: (j: Job) => void): Job;
  /** Change record n's text: tape, a whole new tape written; disk, one record rewritten in place. */
  update(medium: Medium, n: number, text: string, done?: (j: Job) => void): Job;
  /** The same lookup on both at once. */
  findBoth(n: number): Job[];
  busy(medium: Medium): boolean;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the archive
  encode: 'person', // a typist keys it: at the Unityper (onto tape) or the keypunch (onto cards for the 305)
  send: 'machine', // the computer writes the record into the archive
  carry: 'none',
  route: 'none',
  hold: 'machine', // the tape reel, the disk file
  deliver: 'machine', // a lookup reads it back
  decode: 'machine', // the printer types it out
  understand: 'person', // you read it
  reply: 'none',
};

export function createE4(ctx: ModelContext): E4Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const today = TODAY[version];
  sim.calendar = today;
  if (sim.clockStart === null) sim.clockStart = 9;
  // the message from last March: your friend's, on the 14th
  const special = (params.special as { date: CalendarDate; from: string; to: string; text: string } | undefined) ?? { ...LAST_MARCH, date: { year: today.year, month: 3, day: 14 } };
  const records = buildArchive(today, special);
  const firstYear = records[0].date.year;
  const changed = new Emitter<void>();
  const tape = new TapeDrive(sim, { name: 'Uniservo 1', reel: TapeReel.of('the archive', tapeBlocks(records)) });
  const tape2 = new TapeDrive(sim, { name: 'Uniservo 2', reel: new TapeReel('a blank reel') });
  const disk = new DiskFile(sim, { name: 'the 350' });
  disk.fill(records.map((r) => [dateAddress(r.date, firstYear), recordText(r)]));
  const jobs: Job[] = [];
  const timers: EventHandle[] = [];
  let jobId = 0;
  for (const d of [tape, tape2]) d.changed.on(() => changed.emit());
  disk.changed.on(() => changed.emit());

  const dateOf = (n: number) => addDays(records[0].date, n);
  const recordOf = (d: CalendarDate) => records.findIndex((r) => r.date.year === d.year && r.date.month === d.month && r.date.day === d.day);
  const addressOf = (n: number) => dateAddress(dateOf(n), firstYear);
  const busy = (m: Medium) => (m === 'tape' ? tape.busy || tape2.busy : disk.busy);

  // ---- the Paper lens: one row per block read or written, per disk access ------------------------------------------
  paper.define(version === 'v1' ? 'The tape: one row per block' : 'The disk: one row per access', [
    { key: 'drive', label: 'Drive', predict: false },
    { key: 'op', label: 'Order' },
    { key: 'where', label: 'Where', hint: 'the block on the tape, or the address on the disk (disk, track, record)' },
    { key: 'first', label: 'First date there', hint: 'the date of the first record in that block, or of the record read' },
    { key: 'took', label: 'Took', hint: 'from the order to its end' },
    { key: 'elapsed', label: 'Since the lookup began', predict: false },
    { key: 'note', label: 'What happened', predict: false },
  ]);
  const fmtS = (t: Time) => (t >= 1e6 ? `${(t / 1e6).toFixed(2)} s` : `${(t / 1000).toFixed(1)} ms`);
  let currentJob: Job | null = null;
  const onTape = (name: string) => (op: TapeOp) => {
    if (op.kind === 'rewind') {
      paper.row({ drive: name, op: 'rewind', where: 'to the start', first: '', took: fmtS(op.doneAt - op.requestedAt), elapsed: currentJob ? fmtS(sim.now - currentJob.startedAt) : '', note: op.note });
      return;
    }
    const first = op.text ? parseRecord(blockItems(op.text)[0]).date : '';
    paper.row({ drive: name, op: op.kind === 'read' ? (op.dir === 1 ? 'read' : 'read backward') : 'write', where: op.block === null ? 'the end' : `block ${op.block}`, first, took: fmtS(op.doneAt - op.requestedAt), elapsed: currentJob ? fmtS(sim.now - currentJob.startedAt) : '', note: op.note });
  };
  tape.done.on(onTape('Uniservo 1'));
  tape2.done.on(onTape('Uniservo 2'));
  disk.done.on((op: DiskOp) => {
    paper.row({ drive: 'the 350', op: op.kind, where: fmtAddress(op.address), first: parseRecord(op.text).date, took: fmtS(op.doneAt - op.requestedAt), elapsed: currentJob ? fmtS(sim.now - currentJob.startedAt) : '', note: op.note });
  });

  // ---- the Wire lens: the tape's speed and its blocks; the arm and its records -------------------------------------------
  wire.span = sec(3);
  const speed = wire.track({ id: 'tape-speed', label: 'Uniservo 1: tape speed', kind: 'analog', unit: 'in/s', min: -110, max: 110, interp: 'linear', color: '#c9a24a' });
  const head = wire.track({ id: 'tape-head', label: 'Uniservo 1: block under the head', kind: 'digital', high: 'block', low: 'gap', color: '#6fd3ff' });
  const speed2 = wire.track({ id: 'tape2-speed', label: 'Uniservo 2: tape speed', kind: 'analog', unit: 'in/s', min: -110, max: 110, interp: 'linear', color: '#9d7bff' });
  const armDisk = wire.track({ id: 'arm-disk', label: 'The 350: the carriage (disk)', kind: 'analog', unit: 'disk', min: 0, max: 49, interp: 'linear', color: '#ff8a5c' });
  const armTrack = wire.track({ id: 'arm-track', label: 'The 350: the arm (track; below 0 out of the stack)', kind: 'analog', unit: 'track', min: -20, max: 99, interp: 'linear', color: '#7ee081' });
  const rec = wire.track({ id: 'record', label: 'The 350: record under the head', kind: 'digital', high: 'reading', low: '', color: '#6fd3ff' });
  for (const t of [speed, head, speed2, rec]) t.push(0, 0);
  armDisk.push(0, 0);
  armTrack.push(0, 0);
  // the motions are known in advance: sample them on every change of state, and at their ends
  const sampleTape = (d: TapeDrive, tr: typeof speed) => {
    tr.push(Math.round(d.speed() * 10) / 10);
  };
  tape.changed.on(() => {
    sampleTape(tape, speed);
    head.push(tape.activeBlock !== null);
  });
  tape2.changed.on(() => sampleTape(tape2, speed2));
  tape.done.on((op) => {
    if (op.block !== null && op.kind !== 'rewind') head.mark(op.startedAt, op.startedAt + (tape.reel!.blockInches / tape.spec.ips) * 1e6, `${op.block}`, 1);
    sampleTape(tape, speed);
  });
  disk.changed.on(() => {
    armDisk.push(Math.round(disk.arm.disk * 100) / 100);
    armTrack.push(Math.round(disk.arm.track * 10) / 10);
    rec.push(disk.state === 'reading' || disk.state === 'writing');
  });
  disk.done.on((op) => rec.mark(op.doneAt - disk.recordTime, op.doneAt, fmtAddress(op.address), 1));
  // ---- finding a record ------------------------------------------------------------------------------------------------------
  const newJob = (medium: Medium, kind: Job['kind'], n: number): Job => {
    const j: Job = { id: ++jobId, medium, kind, record: n, date: fmtDate(dateOf(n)), startedAt: sim.now, doneAt: null, blocksRead: 0, blocksWritten: 0, seeks: 0, found: null, note: '' };
    jobs.push(j);
    currentJob = j;
    model.wanted = n;
    changed.emit();
    return j;
  };
  const finishJob = (j: Job, note: string, done?: (j: Job) => void) => {
    j.doneAt = sim.now;
    j.note = note;
    changed.emit();
    done?.(j);
  };
  /** Read forward from where the tape is (rewinding first if the block is behind) until block k is read. */
  const tapeTo = (k: number, j: Job, then: (blockText: string) => void) => {
    const go = () => {
      tape.readForward((op) => {
        if (op.end || op.block === null) return finishJob(j, 'the tape ran out before the record', undefined);
        j.blocksRead++;
        changed.emit();
        if (op.block >= k) then(op.text);
        else go();
      });
    };
    if (tape.nextBlock > k) {
      tape.rewind(() => go());
    } else go();
  };

  const find = (medium: Medium, n: number, done?: (j: Job) => void): Job => {
    const j = newJob(medium, 'find', n);
    if (medium === 'tape') {
      const k = Math.floor(n / ITEMS_PER_BLOCK);
      tapeTo(k, j, (text) => {
        const item = blockItems(text)[n % ITEMS_PER_BLOCK];
        j.found = item;
        finishJob(j, `wound past ${j.blocksRead - 1} blocks (${(j.blocksRead - 1) * ITEMS_PER_BLOCK} records) to block ${k}: ${fmtS(sim.now - j.startedAt)}`, done);
      });
    } else {
      const a = addressOf(n);
      disk.read(a, (op) => {
        j.seeks = op.seek > 0 ? 1 : 0;
        j.found = op.text;
        finishJob(j, `one seek to ${fmtAddress(a)} (${(op.seek / 1000).toFixed(0)} ms), ${(op.latency / 1000).toFixed(1)} ms for it to come round: ${fmtS(sim.now - j.startedAt)}`, done);
      });
    }
    return j;
  };

  /** Tape: copy the whole archive onto the blank reel on Uniservo 2, the record changed on the way; disk: rewrite it in place. */
  const update = (medium: Medium, n: number, text: string, done?: (j: Job) => void): Job => {
    const j = newJob(medium, 'update', n);
    const newText = univacText(text).slice(0, TEXT_CHARS);
    const change = (rec100: string) => {
      const f = parseRecord(rec100);
      return `${f.date} ${pad(f.from, 12)} ${pad(f.to, 12)} ${pad(newText, TEXT_CHARS)}`;
    };
    if (medium === 'tape') {
      const kChange = Math.floor(n / ITEMS_PER_BLOCK);
      const total = tape.reel!.blocks.length;
      tape2.load(new TapeReel('the new tape'));
      let k = 0;
      const step = () => {
        if (k >= total) return;
        tape.readForward((op) => {
          j.blocksRead++;
          let block = op.text;
          if (op.block === kChange) {
            const items = blockItems(block);
            items[n % ITEMS_PER_BLOCK] = change(items[n % ITEMS_PER_BLOCK]);
            block = items.map((it) => pad(it, 120)).join('');
          }
          k++;
          // write this block while the next is being read (two drives, working at once)
          tape2.write(block, () => {
            j.blocksWritten++;
            changed.emit();
            if (j.blocksWritten === total) {
              // the new tape holds the archive now; the old one is kept (the father, in case)
              j.found = blockItems(tape2.reel!.blocks[kChange].text())[n % ITEMS_PER_BLOCK];
              finishJob(j, `read all ${total} blocks of the old tape and wrote all ${total} onto a new one: ${fmtS(sim.now - j.startedAt)}`, done);
            }
          });
          step();
        });
      };
      const begin = () => step();
      if (!tape.atStart) tape.rewind(begin);
      else begin();
    } else {
      disk.update(addressOf(n), change, (op) => {
        j.seeks = op.seek > 0 ? 1 : 0;
        j.found = op.text;
        finishJob(j, `rewrote ${fmtAddress(op.address)} in place: one seek, ${(op.latency / 1000).toFixed(1)} ms for it to come round, one turn, and the write: ${fmtS(sim.now - j.startedAt)}`, done);
      });
    }
    return j;
  };

  // ---- the message: typed in, written into the archive, found and read back ----------------------------------------------
  let carrying = false;
  const medium: Medium = version === 'v1' ? 'tape' : 'disk';
  /** New messages: on tape, after the archive's last block; on the disk, in the free disk 49, record after record. */
  let nextDiskSlot = 49000;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const rest = Array.from(courier.remaining());
    const count = Math.min(opts.maxChars ?? rest.length, rest.length);
    if (count <= 0) return;
    carrying = true;
    const chunk = rest.slice(0, count).join('');
    const who = version === 'v1' ? 'a typist at the Unityper' : 'a keypunch operator';
    // the typist keys it, a character at a time, at about 5 a second
    const typeTime = sec(count / TYPIST_CPS);
    let typed = 0;
    const units: Unit[] = [];
    model.typing = true;
    const typeNext = () => {
      if (typed >= count) {
        model.typing = false;
        changed.emit();
        return written();
      }
      const ch = Array.from(chunk)[typed++];
      units.push(...(version === 'v1' ? encodeUnivac(ch) : encodeRamac(ch)));
      courier.advance(1);
      courier.record('encode', 'person', who, units.map((u) => u.code).join(' '));
      timers.push(sim.after(typeTime / count, typeNext, `${who} keys a character`));
    };
    const header = `${fmtDate(today)} ${pad('YOU', 12)} ${pad('FRIEND', 12)} `;
    // the characters the code can carry, cut into records of 63; each record's own length kept, so trailing spaces survive
    const text = version === 'v1' ? univacText(chunk) : decodeRamac(encodeRamac(chunk));
    const parts: string[] = [];
    for (let i = 0; i < Math.max(1, text.length); i += TEXT_CHARS) parts.push(Array.from(text).slice(i, i + TEXT_CHARS).join(''));
    const recs = parts.map((t) => header + pad(t, TEXT_CHARS));
    /** A record's text as read back: as many characters as went in. */
    const textOf = (rec100: string, i: number) => Array.from(rec100).slice(37, 37 + Array.from(parts[i]).length).join('');
    const written = () => {
      if (medium === 'tape') {
        // wind to the end of what is written, then write the new block(s) after it
        const toEnd = () => {
          if (tape.nextBlock < tape.reel!.blocks.length) tape.readForward(() => toEnd());
          else writeTape(0);
        };
        const blocks: string[] = [];
        for (let i = 0; i < recs.length; i += ITEMS_PER_BLOCK) blocks.push(recs.slice(i, i + ITEMS_PER_BLOCK).map((r) => pad(r, 120)).join(''));
        let firstBlock = 0;
        const writeTape = (b: number) => {
          if (b === 0) firstBlock = tape.nextBlock;
          if (b >= blocks.length) {
            courier.record('send', 'machine', 'UNIVAC, onto the archive tape', `${blocks.length} block${blocks.length > 1 ? 's' : ''} after block ${firstBlock - 1}`);
            courier.record('hold', 'machine', 'the archive tape on Uniservo 1', 'magnetized patches on metal tape: one line of eight channels a character');
            // read it back: backward, as UNIVAC checked what it wrote
            return readBack(0);
          }
          tape.write(blocks[b], () => writeTape(b + 1));
        };
        const got: string[] = new Array(recs.length).fill('');
        const readBack = (b: number) => {
          if (b >= blocks.length) return delivered(got.join(''));
          tape.readBackward((op) => {
            const bi = (op.block ?? firstBlock) - firstBlock;
            blockItems(op.text).forEach((it, k) => {
              const i = bi * ITEMS_PER_BLOCK + k;
              if (i < recs.length) got[i] = textOf(it, i);
            });
            readBack(b + 1);
          });
        };
        if (!tape.atStart && tape.nextBlock >= tape.reel!.blocks.length) writeTape(0);
        else toEnd();
      } else {
        const addrs = recs.map(() => nextDiskSlot++);
        let w = 0;
        const writeNext = () => {
          if (w >= recs.length) {
            courier.record('send', 'machine', 'the 305, onto the disk file', `record${addrs.length > 1 ? 's' : ''} ${addrs.map(fmtAddress).join(', ')}`);
            courier.record('hold', 'machine', 'the 350 disk file', 'magnetized spots on a turning disk: seven places a character');
            let got = '';
            let r = 0;
            const readNext = () => {
              if (r >= addrs.length) return delivered(got);
              const i = r;
              disk.read(addrs[r++], (op) => {
                got += textOf(op.text, i);
                readNext();
              });
            };
            return readNext();
          }
          disk.write(addrs[w], recs[w], () => {
            w++;
            writeNext();
          });
        };
        writeNext();
      }
    };
    const delivered = (got: string) => {
      courier.receive(got);
      const all = courier.message?.received ?? got;
      // you read it: about 15 letters a second, after a moment to pick it up (assumed)
      model.readingUntil = sim.now + sec(2 + Array.from(got).length / 15);
      courier.record('deliver', 'machine', medium === 'tape' ? 'UNIVAC, reading the tape back' : 'the 305, reading the disk', medium === 'tape' ? 'read back from the tape' : 'read back from the disk');
      courier.record('decode', 'machine', medium === 'tape' ? 'the Uniprinter' : 'the 305’s typewriter', all);
      courier.record('understand', 'person', 'you', all);
      carrying = false;
      changed.emit();
    };
    typeNext();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: version === 'v1' ? 'UNIVAC code (excess-three, zone, check pulse)' : 'the 305’s code (the card code, with a check)',
    encode: (text) => (version === 'v1' ? encodeUnivac(text) : encodeRamac(text)),
    decode: (units) => (version === 'v1' ? decodeUnivac(units) : decodeRamac(units)),
    carry,
  };

  const model: E4Model = {
    version,
    today,
    firstYear,
    records,
    tape,
    tape2,
    disk,
    jobs,
    changed,
    wanted: null,
    typing: false,
    readingUntil: null,
    adapter,
    dateOf,
    recordOf,
    addressOf,
    find,
    update,
    findBoth(n) {
      return [find('tape', n), find('disk', n)];
    },
    busy,
    state() {
      const last = (m: Medium) => [...jobs].reverse().find((j) => j.medium === m) ?? null;
      const lt = last('tape');
      const ld = last('disk');
      return {
        version,
        today: fmtDate(today),
        records: RECORDS,
        tape: tape.state,
        'tape block': tape.headBlock(),
        disk: disk.state,
        'disk arm': `disk ${Math.round(disk.arm.disk)}, track ${Math.round(disk.arm.track)}`,
        'last tape lookup': lt ? `${lt.kind} record ${lt.record}: ${lt.doneAt !== null ? fmtS(lt.doneAt - lt.startedAt) : 'under way'}` : '—',
        'last disk lookup': ld ? `${ld.kind} record ${ld.record}: ${ld.doneAt !== null ? fmtS(ld.doneAt - ld.startedAt) : 'under way'}` : '—',
      };
    },
    dispose() {
      for (const h of timers) sim.cancel(h);
      tape.dispose();
      tape2.dispose();
      disk.dispose();
      changed.clear();
    },
  };
  return model;
}

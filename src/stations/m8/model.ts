/**
 * M8 · Pascal's and Leibniz's calculators, and binary: the headless bench.
 *
 *  v1  the Pascaline (1642): eight wheels with Pascal's falling carry
 *  v2  + Leibniz's stepped reckoner: multiplies by turning the crank again and again
 *  v3  + binary arithmetic (1703): the same sums on paper with only 0 and 1
 *
 * Each version keeps what came before on the bench and adds one thing. Gears
 * do the arithmetic, but a person sets every number, turns every turn, reads
 * the windows, and writes the answer, which a boy carries across town (post.ts).
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type StationAdapter, type Step, type Unit } from '../../contracts/thread';
import { ACCOUNTS, fromBinary, group, splitNumbers, toBinary } from './arith';
import { BinaryDesk } from './binary';
import { Pascaline, type PascalineLayout } from './pascaline';
import { Post, type Letter } from './post';
import { Reckoner } from './reckoner';

export type M8Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): M8Version {
  return v === 'v2' || v === 'v3' ? v : 'v1';
}

export interface M8Model extends StationModel {
  readonly version: M8Version;
  readonly post: Post;
  readonly pascaline: Pascaline;
  readonly reckoner: Reckoner | null;
  readonly binary: BinaryDesk | null;
  /** The machine this version is about. */
  readonly focus: 'pascaline' | 'reckoner' | 'binary';
  /** Account entries dialled into the Pascaline so far (in order). */
  readonly entered: number;
  /** The letter with the question has been read here. */
  readonly questionRead: boolean;
  /** The answer letter, once it has been read at the far end. */
  readonly answerRead: Letter | null;
  /** The operator dials the next account entry (or all of them) into the Pascaline. */
  addEntry(): void;
  addAllEntries(): void;
  /** The question arrives by letter (missions): the current message comes in from the far end. */
  letterArrives(minutesAgo: number): void;
  /** Write the answer and send it back (once, to a question that came by letter; otherwise the message as it stands goes). */
  sendAnswer(text?: string): Letter | null;
  /** The answer as it would be written now. */
  answerText(): string;
}

const DOES: Record<Step, Doer> = Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>;

/** In v3 the letter's numbers are written in binary, as Leibniz wrote them; the far end needs his table to read them. */
export function writeBinary(text: string): string {
  return splitNumbers(text)
    .map((p) => (p.number ? toBinary(BigInt(p.text)) : p.text))
    .join('');
}

function encodeWith(binary: boolean) {
  return (text: string): Unit[] => {
    const units: Unit[] = [];
    for (const p of splitNumbers(text)) {
      if (binary && p.number) {
        const bits = toBinary(BigInt(p.text));
        units.push({ char: p.text, code: bits, bits: [...bits].map(Number), kind: 'char' });
      } else for (const ch of Array.from(p.text)) units.push({ char: ch, code: ch, kind: 'char' });
    }
    return units;
  };
}

function decode(units: Unit[]): string {
  return units.map((u) => (u.bits ? fromBinary(u.code).toString() : u.char)).join('');
}

export function createM8(ctx: ModelContext): M8Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const binaryCode = version === 'v3';
  sim.clockStart ??= 9;
  sim.dateStart ??= version === 'v1' ? '12 March 1645' : version === 'v2' ? '3 June 1694' : '5 May 1703';

  const post = new Post(
    sim,
    courier,
    { here: 'your room', there: "your friend's house", km: 1.5, by: 'messenger-boy' },
    { you: 'you', friend: 'your friend', carrier: 'a boy' },
    binaryCode ? writeBinary : (t) => t,
  );
  post.bindWire(wire);

  const focus = version === 'v1' ? 'pascaline' : version === 'v2' ? 'reckoner' : 'binary';
  const layout = (['decimal', 'livres', 'toises'] as const).includes(params.layout as PascalineLayout) ? (params.layout as PascalineLayout) : 'decimal';
  // the machine in focus writes the Paper and Wire lenses; the others sit quietly on the bench
  const pascaline = new Pascaline(sim, layout, focus === 'pascaline' ? paper : null, focus === 'pascaline' ? wire : null);
  const reckoner = version !== 'v1' ? new Reckoner(sim, focus === 'reckoner' ? paper : null, focus === 'reckoner' ? wire : null) : null;
  const binary = version === 'v3' ? new BinaryDesk(sim, paper, wire) : null;

  if (focus === 'pascaline') {
    paper.define('The Pascaline: each dial of the stylus', Pascaline.paperColumns());
    wire.span = 12e6;
  } else if (focus === 'reckoner') {
    paper.define('The stepped reckoner: each turn of the crank', Reckoner.paperColumns());
    wire.span = 40e6;
  } else {
    paper.define('Binary addition, column by column (Leibniz 1703)', BinaryDesk.paperColumns());
    wire.span = 60e6;
  }

  let entered = 0;
  let planned = 0;
  let questionRead = false;
  let answerRead: Letter | null = null;
  let answerLetter: Letter | null = null;
  post.read.on((l) => {
    if (l.dir === 'in') questionRead = true;
    if (l === answerLetter) answerRead = l;
  });

  const addEntry = () => {
    if (planned >= ACCOUNTS.length) return;
    const i = planned++;
    pascaline.enterMain(ACCOUNTS[i], `entry ${i + 1}: ${group(ACCOUNTS[i])}${pascaline.def.main ? ' ' + pascaline.def.main : ''}`);
    pascaline.then(() => {
      entered = Math.max(entered, i + 1);
    }, `entry ${i + 1} is in`);
  };

  const answerText = (): string => {
    if (focus === 'reckoner' && reckoner) return `The answer is ${reckoner.value().toString()}.`;
    if (focus === 'binary' && binary) return `The total is ${binary.totalValue().toString()} livres.`;
    const v = pascaline.shownBig();
    if (pascaline.layout === 'decimal') return `The total is ${v.toString()}${entered ? ' livres' : ''}.`;
    return `The total is ${pascaline.format(v)}`;
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: binaryCode ? "French in ink; numbers in Leibniz's binary (0 and 1)" : 'French in ink, with Arabic numerals',
    encode: encodeWith(binaryCode),
    decode,
    carry(opts = {}) {
      post.send({ maxChars: opts.maxChars });
    },
  };

  return {
    version,
    post,
    pascaline,
    reckoner,
    binary,
    focus,
    adapter,
    get entered() {
      return entered;
    },
    get questionRead() {
      return questionRead;
    },
    get answerRead() {
      return answerRead;
    },
    addEntry,
    addAllEntries() {
      while (planned < ACCOUNTS.length) addEntry();
    },
    letterArrives(minutesAgo) {
      post.receive({ departsAt: sim.now - minutesAgo * 60e6 });
    },
    sendAnswer(text) {
      // one answer to each question; with no question come by letter, the message as it stands goes instead
      if (answerLetter) return null;
      if (!questionRead) return post.send();
      const l = post.answer(text ?? answerText());
      if (l) answerLetter = l;
      return l;
    },
    answerText,
    state: () => ({
      version,
      windows: pascaline.windows(),
      shown: pascaline.shownBig().toString(),
      bar: pascaline.bar,
      'entries in': entered,
      carries: pascaline.stats.carries,
      'longest ripple': pascaline.stats.longestRipple,
      ...(reckoner ? { result: reckoner.value().toString(), 'crank turns': reckoner.stats.turns, 'pentagons standing': reckoner.result.pending().length } : {}),
      ...(binary ? { 'binary total': binary.total ?? '', 'binary entries': binary.stats.entries } : {}),
      questionRead,
      answerRead: !!answerRead,
      ...post.state(),
    }),
  };
}

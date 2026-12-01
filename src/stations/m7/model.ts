/**
 * M7 · Logarithms, tables and human computers: the headless bench.
 *
 *  v1  Napier's tables: a computer multiplies with a book of logarithms (Briggs's base 10)
 *  v2  the slide rule: the same product in seconds, to three figures
 *  v3  Prony's table factory: a room of people makes a whole table, and checks it by differences
 *
 * Every step is a person: the computer at the book or the rule, the room's
 * three ranks, the boy who carries the letters (post.ts).
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type StationAdapter, type Step, type Unit } from '../../contracts/thread';
import { Post, type Letter } from './post';
import { RuleComputer } from './rule';
import { fmt, TablesComputer } from './tables';
import { fmtUnits, Workshop, type WorkshopConfig } from './workshop';

export type M7Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): M7Version {
  return v === 'v2' || v === 'v3' ? v : 'v1';
}

/** The navigator's numbers (made up for the Bench): two seven-figure numbers from his reckoning. */
export const NAVIGATOR = { a: 4738.215, b: 2914.662 } as const;

export interface M7Model extends StationModel {
  readonly version: M7Version;
  readonly focus: 'tables' | 'rule' | 'workshop';
  readonly post: Post;
  readonly tables: TablesComputer | null;
  readonly rule: RuleComputer | null;
  readonly workshop: Workshop | null;
  /** The two numbers to multiply (from the letter, if it has two). */
  readonly question: { a: number; b: number };
  readonly questionRead: boolean;
  readonly answerRead: Letter | null;
  /** The question comes in by letter (missions). */
  letterArrives(minutesAgo: number): void;
  /** Set the numbers to multiply (v1, v2). */
  ask(a: number, b: number): void;
  /** Start (or finish) the work on the machine in front of you. */
  work(all?: boolean): void;
  /** The answer, written out and sent back by letter (once, to a question that came by letter; otherwise the message as it stands goes). */
  sendAnswer(text?: string): Letter | null;
  answerText(): string;
}

const DOES: Record<Step, Doer> = Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>;

/** The first two numbers in a letter ("the product of 4738.215 and 2914.662"). */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/\d[\d, ]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/[, ]/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
}

export function createM7(ctx: ModelContext): M7Model {
  const { sim, courier, wire, paper, params } = ctx;
  const version = versionOf(ctx.version);
  const focus = version === 'v1' ? 'tables' : version === 'v2' ? 'rule' : 'workshop';
  sim.clockStart ??= version === 'v3' ? 8 : 14;

  const post = new Post(sim, courier, { here: 'your room', there: "your friend's house", km: 2, by: 'messenger-boy' }, { you: 'you', friend: 'your friend', carrier: 'a boy' });
  post.bindWire(wire);

  const figures = params.figures === 5 ? 5 : 7;
  const tables = focus === 'tables' ? new TablesComputer(sim, figures, paper, wire) : null;
  const rule = focus === 'rule' ? new RuleComputer(sim, paper, wire) : null;
  const cfg: Partial<WorkshopConfig> = {};
  for (const k of ['mathematicians', 'planners', 'workers', 'errorRate', 'sheetRows', 'rows'] as const) if (typeof params[k] === 'number') cfg[k] = params[k] as number;
  const workshop = focus === 'workshop' ? new Workshop(sim, cfg, paper, wire) : null;

  if (tables) {
    paper.define('The worksheet: a product by logarithms', TablesComputer.paperColumns());
    wire.span = 1.8e8;
  } else if (rule) {
    paper.define('The slide rule: each setting and reading', RuleComputer.paperColumns());
    wire.span = 6e7;
  } else {
    paper.define('Sheet 1, as its worker fills it: the method of differences', Workshop.paperColumns());
    wire.span = 3.6e10;
  }

  let question: { a: number; b: number } = { a: NAVIGATOR.a, b: NAVIGATOR.b };
  let questionRead = false;
  let answerRead: Letter | null = null;
  let answerLetter: Letter | null = null;
  post.read.on((l) => {
    if (l.dir === 'in') {
      questionRead = true;
      const n = numbersIn(l.plain);
      if (n.length >= 2 && focus !== 'workshop') question = { a: n[0], b: n[1] };
    }
    if (l === answerLetter) answerRead = l;
  });

  const answerText = (): string => {
    if (tables) {
      const j = tables.job;
      return j?.product ? `The product of ${fmt(j.a)} and ${fmt(j.b)} is ${fmt(j.product)}, by the tables.` : 'The work is not finished.';
    }
    if (rule) {
      const j = rule.job;
      return j?.product ? `The product of ${fmt(j.a)} and ${fmt(j.b)} is about ${fmt(j.product)}, by the slide rule.` : 'The work is not finished.';
    }
    const w = workshop!;
    const t = w.phase === 'done' ? w.table() : [];
    if (!t.length) return 'The table is not finished.';
    const first = w.config.first;
    const last = first + t.length - 1;
    const p = (u: bigint) => fmtUnits(u * 10n ** 7n, 7);
    return `The logarithms of ${first} to ${last}, to seven places, are done and checked: log ${first} = ${p(t[0])} … log ${last} = ${p(t[t.length - 1])}.`;
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'Written English, with Arabic numerals',
    encode: (text: string): Unit[] => Array.from(text).map((ch) => ({ char: ch, code: ch, kind: 'char' })),
    decode: (units: Unit[]) => units.map((u) => u.char).join(''),
    carry(opts = {}) {
      post.send({ maxChars: opts.maxChars });
    },
  };

  return {
    version,
    focus,
    post,
    tables,
    rule,
    workshop,
    adapter,
    get question() {
      return question;
    },
    get questionRead() {
      return questionRead;
    },
    get answerRead() {
      return answerRead;
    },
    letterArrives(minutesAgo) {
      post.receive({ departsAt: sim.now - minutesAgo * 60e6 });
    },
    ask(a, b) {
      if (a > 0 && b > 0) question = { a, b };
    },
    work(all = true) {
      if (tables) {
        if (!tables.job || (tables.job.done >= 8 && !tables.busy) || tables.job.a !== question.a || tables.job.b !== question.b) {
          if (tables.busy) return;
          tables.start(question.a, question.b);
        }
        if (all) tables.all();
        else tables.next();
      } else if (rule) {
        if (!rule.job || (rule.job.done >= 4 && !rule.busy) || rule.job.a !== question.a || rule.job.b !== question.b) {
          if (rule.busy) return;
          rule.start(question.a, question.b);
        }
        if (all) rule.all();
        else rule.next();
      } else workshop!.begin();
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
      ...(tables ? tables.state() : rule ? rule.state() : workshop!.state()),
      questionRead,
      answerRead: !!answerRead,
      ...post.state(),
    }),
  };
}

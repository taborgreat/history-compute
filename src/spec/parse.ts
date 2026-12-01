/**
 * Parses the build document (history-of-computing-sim.md, Part 3) into station
 * metadata, and the Reading (history-of-computing.md) into its bench links.
 *
 * Owned by the lead. Pure functions: used at build time by vite-plugins/spec.ts
 * and directly by tests. The documents are the single source of truth for every
 * station's title, years, five things, versions, message, mission, wall,
 * done-when list and leads-to.
 */

export interface FiveThings {
  input: string;
  computing: string;
  medium: string;
  storage: string;
  output: string;
}

export interface SpecVersion {
  id: string; // 'v1'
  title: string; // 'the embossing register (1844)'
  detail: string; // what changed, in the doc's words
}

export interface SpecHowBlock {
  heading: string; // 'How it works' or 'How it works (core)'
  steps: string[]; // numbered steps, if any
  text: string; // free text, if the block is a paragraph
}

export interface SpecStation {
  id: string; // 'a2', 'a3b', 'd1b', 'z', 'n'
  code: string; // 'A2', 'A3b', 'Z', 'N'
  branch: string; // 'M' | 'A' | ... | 'J' | 'Z' | 'N'
  title: string; // 'Electric telegraph and Morse code'
  when: string; // the heading's parenthetical: '1837–1844', 'France, 1790s'
  whatItIs: string;
  how: SpecHowBlock[];
  five: FiveThings | null;
  versions: SpecVersion[];
  message: string;
  mission: { brief: string; wall: string } | null;
  onTheBench: string;
  lenses: Record<string, string>;
  build: string;
  doneWhen: string[];
  leadsTo: string[]; // station ids
  leadsToText: string;
  tables: string[][][]; // any other tables (N's layer table)
  extra: Record<string, string>; // any other labelled block
}

export interface SpecBranch {
  id: string; // 'M'
  name: string; // 'Marks by hand: people as the computers'
  intro: string;
  stations: string[]; // station ids in doc order
}

export interface ParsedSpec {
  branches: SpecBranch[];
  stations: SpecStation[];
}

export interface ReadingLink {
  station: string; // 'a2'
  version: string | null; // 'v1' or null
  text: string; // the link text
  index: number; // order of appearance
}

const STATION_HEADING = /^#{3,4}\s+([A-Z]\d*[a-z]?)\s+·\s+(.+?)\s*$/;
const BRANCH_HEADING = /^###\s+Branch\s+([A-Z])\s+—\s+(.+?)\s*$/;
const LABEL_LINE = /^\*\*(.+?)\*\*\s*(.*)$/;

/** Branch letter of a station code: 'A3b' -> 'A', 'Z' -> 'Z'. */
export function branchOf(code: string): string {
  return code.charAt(0).toUpperCase();
}

/** Splits 'Electric telegraph and Morse code (1837–1844)' into title and parenthetical. */
export function splitTitle(text: string): { title: string; when: string } {
  const t = text.trim();
  if (!t.endsWith(')')) return { title: t, when: '' };
  // find the matching '(' for the final ')'
  let depth = 0;
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i];
    if (c === ')') depth++;
    else if (c === '(') {
      depth--;
      if (depth === 0) {
        return { title: t.slice(0, i).trim(), when: t.slice(i + 1, -1).trim() };
      }
    }
  }
  return { title: t, when: '' };
}

function cleanLabel(label: string): string {
  return label.trim().replace(/[.:]$/, '').trim();
}

function parseTable(lines: string[]): string[][] {
  const rows: string[][] = [];
  for (const line of lines) {
    const cells = line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // separator row
    rows.push(cells);
  }
  return rows;
}

/** Station ids named at the start of a 'Leads to' line. Single branch letters map to that branch's first station. */
export function parseLeadsTo(text: string, firstOfBranch: Record<string, string>): string[] {
  const head = text.split(/\.(\s|$)/)[0] ?? '';
  const noParens = head.replace(/\([^)]*\)/g, '');
  const out: string[] = [];
  for (const raw of noParens.split(/,/)) {
    const item = raw.trim().replace(/^and\s+/, '');
    const m = /^([A-JMZN])(\d+[a-z]?)?$/.exec(item.split(/\s+/)[0] ?? '');
    if (!m) continue;
    const word = item.split(/\s+/);
    if (m[2]) {
      out.push((m[1] + m[2]).toLowerCase());
    } else if (word.length === 1) {
      // a bare letter: Z and N are stations; any other letter is a branch
      const letter = m[1];
      if (letter === 'Z' || letter === 'N') out.push(letter.toLowerCase());
      else if (firstOfBranch[letter]) out.push(firstOfBranch[letter]);
    }
  }
  return [...new Set(out)];
}

export function parseVersions(text: string): SpecVersion[] {
  const out: SpecVersion[] = [];
  const re = /`(v\d+)`\s*\*\*(.+?)\*\*\s*([^`]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({
      id: m[1],
      title: m[2].trim().replace(/[.:]$/, '').trim(),
      detail: m[3].trim(),
    });
  }
  return out;
}

interface RawStation {
  code: string;
  heading: string;
  branch: string;
  lines: string[];
}

export function parseSpec(md: string): ParsedSpec {
  const all = md.split(/\r?\n/);
  const start = all.findIndex((l) => /^##\s+Part 3\./.test(l));
  const end = all.findIndex((l, i) => i > start && /^##\s+Part 4\./.test(l));
  if (start < 0 || end < 0) throw new Error('spec: Part 3 / Part 4 headings not found');
  const lines = all.slice(start + 1, end);

  const branches: SpecBranch[] = [];
  const raws: RawStation[] = [];
  let branch: SpecBranch | null = null;
  let cur: RawStation | null = null;

  for (const line of lines) {
    const b = BRANCH_HEADING.exec(line);
    if (b) {
      branch = { id: b[1], name: b[2], intro: '', stations: [] };
      branches.push(branch);
      cur = null;
      continue;
    }
    const s = STATION_HEADING.exec(line);
    if (s) {
      const code = s[1];
      const br = code === 'Z' || code === 'N' ? code : branchOf(code);
      cur = { code, heading: s[2], branch: br, lines: [] };
      raws.push(cur);
      if (br === 'Z' || br === 'N') {
        branch = null;
      } else if (branch && branch.id === br) {
        branch.stations.push(code.toLowerCase());
      }
      continue;
    }
    if (cur) cur.lines.push(line);
    else if (branch && line.trim() && !line.startsWith('---')) {
      branch.intro = (branch.intro ? branch.intro + ' ' : '') + line.trim();
    }
  }

  const firstOfBranch: Record<string, string> = {};
  for (const br of branches) if (br.stations[0]) firstOfBranch[br.id] = br.stations[0];

  const stations = raws.map((r) => parseStation(r, firstOfBranch));
  return { branches, stations };
}

function parseStation(r: RawStation, firstOfBranch: Record<string, string>): SpecStation {
  const { title, when } = splitTitle(r.heading);
  const st: SpecStation = {
    id: r.code.toLowerCase(),
    code: r.code,
    branch: r.branch,
    title,
    when,
    whatItIs: '',
    how: [],
    five: null,
    versions: [],
    message: '',
    mission: null,
    onTheBench: '',
    lenses: {},
    build: '',
    doneWhen: [],
    leadsTo: [],
    leadsToText: '',
    tables: [],
    extra: {},
  };

  // 1. pull out tables
  const body: string[] = [];
  let table: string[] | null = null;
  const flushTable = () => {
    if (!table) return;
    const rows = parseTable(table);
    const header = (rows[0] ?? []).map((c) => c.toLowerCase());
    if (header[0] === 'input' && header[1] === 'computing' && rows[1]) {
      const d = rows[1];
      st.five = { input: d[0] ?? '', computing: d[1] ?? '', medium: d[2] ?? '', storage: d[3] ?? '', output: d[4] ?? '' };
    } else {
      st.tables.push(rows);
    }
    table = null;
  };
  for (const line of r.lines) {
    if (line.trim().startsWith('|')) {
      (table ??= []).push(line);
      continue;
    }
    flushTable();
    if (line.trim() === '---') continue;
    body.push(line);
  }
  flushTable();

  // 2. labelled blocks
  interface Block {
    label: string;
    lines: string[];
  }
  const blocks: Block[] = [];
  let blk: Block | null = null;
  for (const line of body) {
    const m = LABEL_LINE.exec(line);
    if (m && /[.:]$/.test(m[1].trim())) {
      blk = { label: cleanLabel(m[1]), lines: m[2] ? [m[2]] : [] };
      blocks.push(blk);
      continue;
    }
    if (blk && line.trim()) blk.lines.push(line);
  }

  for (const b of blocks) {
    const text = b.lines.join('\n').trim();
    const label = b.label;
    if (label === 'What it is') st.whatItIs = text;
    else if (label.startsWith('How it works')) {
      const steps = b.lines.map((l) => /^\s*\d+\.\s+(.*)$/.exec(l)?.[1]).filter((x): x is string => !!x);
      st.how.push({ heading: label, steps, text: steps.length ? '' : text });
    } else if (label === 'Versions') st.versions = parseVersions(text);
    else if (label === 'The message') st.message = text;
    else if (label === 'Mission') {
      const [brief, wall] = text.split(/\*\*The wall:\*\*/);
      st.mission = { brief: (brief ?? '').trim(), wall: (wall ?? '').trim() };
    } else if (label === 'On the bench') st.onTheBench = text;
    else if (label === 'Lenses') {
      for (const l of b.lines) {
        const m = /^\s*-\s+\*\*(.+?):\*\*\s*(.*)$/.exec(l);
        if (m) st.lenses[m[1].trim()] = m[2].trim();
      }
    } else if (label === 'Build') st.build = text;
    else if (label === 'Done when') {
      st.doneWhen = b.lines.map((l) => /^\s*-\s+\[[ x]\]\s+(.*)$/.exec(l)?.[1]).filter((x): x is string => !!x);
    } else if (label === 'Leads to') {
      st.leadsToText = text;
      st.leadsTo = parseLeadsTo(text, firstOfBranch);
    } else st.extra[label] = text;
  }
  return st;
}

/** Every `bench:` link in the Reading, in order of appearance. */
export function parseReadingLinks(md: string): ReadingLink[] {
  const out: ReadingLink[] = [];
  const re = /\[([^\]]+)\]\(bench:([a-z0-9]+)(?:@(v\d+))?\)/g;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(md))) {
    out.push({ text: m[1], station: m[2], version: m[3] ?? null, index: i++ });
  }
  return out;
}

/** Station ids in the order the Reading first links them: the Learn order. */
export function readingOrder(md: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of parseReadingLinks(md)) {
    if (!seen.has(l.station)) {
      seen.add(l.station);
      out.push(l.station);
    }
  }
  return out;
}

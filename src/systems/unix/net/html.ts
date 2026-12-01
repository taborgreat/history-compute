/**
 * HTML as the first browsers read it (the "HTML Tags" note at CERN, 1991–92;
 * Andreessen's IMG, February 1993; the tags NCSA Mosaic drew in 1993): a
 * page is text with tags in angle brackets, and the browser decides how it
 * looks. The subset here:
 *
 *   <TITLE>               the page's title (shown by the browser, not in the page)
 *   <H1> … <H6>           headings
 *   <P>                   a new paragraph (in 1991 a separator between paragraphs; a container later)
 *   <A HREF="…">…</A>     a link: its text, and the URL it leads to;  <A NAME="…"> a place to link to
 *   <UL> <OL> <LI>        lists;  <DL> <DT> <DD> a glossary
 *   <ADDRESS>             who wrote the page
 *   <PRE> (<XMP> <LISTING>)  text kept exactly as typed, in a fixed-width font
 *   <IMG SRC="…" ALT="…">  a picture inside the page (1993)
 *   <BR> <HR>             a line break; a rule across the page
 *   <B> <I> <EM> <STRONG> <CODE> <TT>   emphasis and typewriter text (1993)
 *   <ISINDEX>             the page can be searched
 *   &lt; &gt; &amp; &quot; &#nn; and a few accented letters by name
 *
 * Anything else is passed over, its text kept: a browser of the time showed
 * what it could and ignored the rest. Outside <PRE>, runs of spaces and new
 * lines are one space, so how the source is laid out doesn't matter.
 */

export type HtmlStyle = 'plain' | 'bold' | 'italic' | 'fixed';

export interface HtmlRun {
  kind: 'text';
  text: string;
  /** The link this text is part of (an index into `links`), or null. */
  link: number | null;
  style: HtmlStyle;
}

export interface HtmlImage {
  kind: 'img';
  src: string;
  alt: string;
  align: string;
  link: number | null;
  /** Its index in `images`. */
  index: number;
}

export type HtmlInline = HtmlRun | HtmlImage;

export type HtmlBlockKind = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'li' | 'dt' | 'dd' | 'address' | 'pre' | 'hr';

export interface HtmlBlock {
  kind: HtmlBlockKind;
  inlines: HtmlInline[];
  /** Lists it is inside. */
  depth: number;
  /** An ordered list's item number. */
  ordinal?: number;
  /** <A NAME>s that start here. */
  anchors: string[];
}

export interface HtmlLink {
  href: string;
  /** Its words as the page shows them. */
  text: string;
}

export interface HtmlDoc {
  title: string;
  blocks: HtmlBlock[];
  links: HtmlLink[];
  images: { src: string; alt: string }[];
  isindex: boolean;
}

const NAMED: Record<string, string> = {
  lt: '<', gt: '>', amp: '&', quot: '"', nbsp: ' ', copy: '©',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', Eacute: 'É', aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', Auml: 'Ä',
  iacute: 'í', icirc: 'î', iuml: 'ï', oacute: 'ó', ocirc: 'ô', ouml: 'ö', Ouml: 'Ö', uacute: 'ú', ugrave: 'ù', ucirc: 'û',
  uuml: 'ü', Uuml: 'Ü', ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', szlig: 'ß', aring: 'å', Aring: 'Å', oslash: 'ø', aelig: 'æ',
};

/** &amp; &lt; &#233; … as the characters they stand for (an unknown name is left as written). */
export function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|[a-zA-Z]+);?/g, (all, name: string) => {
    if (name.startsWith('#')) {
      const n = Number(name.slice(1));
      return n > 0 && n < 256 ? String.fromCharCode(n) : all;
    }
    return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
  });
}

/** Text written safely into a page: < > & as entities, and anything past Latin-1 as '?'. */
export function escapeHtml(s: string): string {
  return Array.from(s, (c) => {
    if (c === '<') return '&lt;';
    if (c === '>') return '&gt;';
    if (c === '&') return '&amp;';
    const code = c.codePointAt(0)!;
    return code > 255 ? '?' : c;
  }).join('');
}

function attrs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export function parseHtml(src: string): HtmlDoc {
  const doc: HtmlDoc = { title: '', blocks: [], links: [], images: [], isindex: false };
  let block: HtmlBlock | null = null;
  let link: number | null = null;
  const styles: HtmlStyle[] = [];
  const lists: { kind: 'ul' | 'ol' | 'dl'; n: number }[] = [];
  let pre = false;
  let inTitle = false;
  let pendingAnchors: string[] = [];

  const style = (): HtmlStyle => styles[styles.length - 1] ?? 'plain';
  const close = () => {
    if (!block) return;
    // trim the spaces at the block's ends
    const runs = block.inlines;
    const first = runs[0];
    if (first && first.kind === 'text' && block.kind !== 'pre') first.text = first.text.replace(/^ +/, '');
    const last = runs[runs.length - 1];
    if (last && last.kind === 'text' && block.kind !== 'pre') last.text = last.text.replace(/ +$/, '');
    block.inlines = runs.filter((r) => r.kind === 'img' || r.text !== '');
    if (block.inlines.length || block.kind === 'hr' || block.anchors.length) doc.blocks.push(block);
    block = null;
  };
  const open = (kind: HtmlBlockKind, ordinal?: number) => {
    close();
    block = { kind, inlines: [], depth: lists.length, ordinal, anchors: pendingAnchors };
    pendingAnchors = [];
    return block;
  };
  const current = (): HtmlBlock => block ?? open('p');
  const anchor = (name: string) => {
    if (block) block.anchors.push(name);
    else pendingAnchors.push(name);
  };
  const addText = (raw: string) => {
    if (inTitle) {
      doc.title += decodeEntities(raw);
      return;
    }
    let text = decodeEntities(raw);
    if (!pre) {
      text = text.replace(/\s+/g, ' ');
      if (!block && !text.trim()) return;
    }
    const b = current();
    const prev = b.inlines[b.inlines.length - 1];
    if (!pre) {
      const prevEnds = !prev || (prev.kind === 'text' && (prev.text.endsWith(' ') || prev.text.endsWith('\n')));
      if (prevEnds) text = text.replace(/^ +/, '');
      if (!text) return;
    }
    if (prev && prev.kind === 'text' && prev.link === link && prev.style === style()) prev.text += text;
    else b.inlines.push({ kind: 'text', text, link, style: pre ? 'fixed' : style() });
    if (link !== null) doc.links[link].text += text;
  };

  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      addText(src.slice(i));
      break;
    }
    if (lt > i) addText(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    const gt = src.indexOf('>', lt);
    if (gt < 0) {
      addText(src.slice(lt));
      break;
    }
    const inner = src.slice(lt + 1, gt);
    i = gt + 1;
    const m = /^(\/?)([a-zA-Z][a-zA-Z0-9]*)\s*([\s\S]*)$/.exec(inner);
    if (!m) {
      addText(src.slice(lt, gt + 1));
      continue;
    }
    const end = m[1] === '/';
    const tag = m[2].toLowerCase();
    const a = end ? {} : attrs(m[3]);
    if (tag === 'title') {
      inTitle = !end;
      continue;
    }
    if (HEADINGS.has(tag)) {
      if (end) close();
      else open(tag as HtmlBlockKind);
      continue;
    }
    switch (tag) {
      case 'p':
        if (end) close();
        else open('p');
        break;
      case 'address':
        if (end) close();
        else open('address');
        break;
      case 'pre':
      case 'xmp':
      case 'listing':
        if (end) {
          close();
          pre = false;
        } else {
          open('pre');
          pre = true;
          // a new line right after the tag is not part of the text
          if (src[i] === '\n') i++;
          else if (src.startsWith('\r\n', i)) i += 2;
        }
        break;
      case 'ul':
      case 'ol':
      case 'dl':
      case 'menu':
      case 'dir':
        close();
        if (end) lists.pop();
        else lists.push({ kind: tag === 'ol' ? 'ol' : tag === 'dl' ? 'dl' : 'ul', n: 0 });
        break;
      case 'li': {
        if (end) {
          close();
          break;
        }
        const l = lists[lists.length - 1];
        if (l) l.n++;
        open('li', l?.kind === 'ol' ? l.n : undefined);
        break;
      }
      case 'dt':
      case 'dd':
        if (end) close();
        else open(tag);
        break;
      case 'hr':
        open('hr');
        close();
        break;
      case 'br':
        addTextRaw('\n');
        break;
      case 'a':
        if (end) link = null;
        else {
          if (a.name) anchor(a.name);
          if (a.href !== undefined) {
            doc.links.push({ href: a.href, text: '' });
            link = doc.links.length - 1;
          }
        }
        break;
      case 'img': {
        if (end) break;
        const b = current();
        doc.images.push({ src: a.src ?? '', alt: a.alt ?? '' });
        b.inlines.push({ kind: 'img', src: a.src ?? '', alt: a.alt ?? '', align: (a.align ?? 'bottom').toLowerCase(), link, index: doc.images.length - 1 });
        break;
      }
      case 'b':
      case 'strong':
        if (end) styles.pop();
        else styles.push('bold');
        break;
      case 'i':
      case 'em':
      case 'cite':
        if (end) styles.pop();
        else styles.push('italic');
        break;
      case 'tt':
      case 'code':
      case 'kbd':
      case 'samp':
        if (end) styles.pop();
        else styles.push('fixed');
        break;
      case 'isindex':
        doc.isindex = true;
        break;
      default:
        // html, head, body, nextid, and anything unknown: passed over
        break;
    }
  }
  close();
  doc.title = doc.title.replace(/\s+/g, ' ').trim();
  for (const l of doc.links) l.text = l.text.replace(/\s+/g, ' ').trim();
  return doc;

  function addTextRaw(t: string) {
    const b = current();
    b.inlines.push({ kind: 'text', text: t, link, style: style() });
  }
}

/** All the words of a page as a reader takes them in: each block's text, one block a line. */
export function pageText(doc: HtmlDoc): string {
  return doc.blocks
    .map((b) =>
      b.inlines
        .map((r) => (r.kind === 'text' ? r.text : r.alt))
        .join('')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');
}

/**
 * A page laid out for a terminal, as a line-mode browser did: the title,
 * headings, paragraphs wrapped at the width, list items with a bullet, and
 * each link's number in brackets after its words ([3]). Pictures show their
 * ALT text (or [IMAGE]).
 */
export function lineModeText(doc: HtmlDoc, width = 79): string[] {
  const out: string[] = [];
  const blank = () => {
    if (out.length && out[out.length - 1] !== '') out.push('');
  };
  if (doc.title) out.push(center(doc.title, width), '');
  for (const b of doc.blocks) {
    if (b.kind === 'hr') {
      blank();
      out.push('_'.repeat(Math.min(width, 60)));
      continue;
    }
    let text = '';
    for (const r of b.inlines) {
      if (r.kind === 'text') {
        text += r.text;
        // a link's number goes right after its last word
        if (r.link !== null && (b.inlines[b.inlines.indexOf(r) + 1] as HtmlRun | undefined)?.link !== r.link) text += `[${r.link + 1}]`;
      } else text += r.alt ? r.alt : '[IMAGE]';
    }
    if (b.kind === 'pre') {
      blank();
      out.push(...text.split('\n').map((l) => l.slice(0, width)));
      continue;
    }
    const indent = '   '.repeat(Math.max(0, b.depth));
    if (b.kind.startsWith('h')) {
      blank();
      const t = b.kind === 'h1' ? text.toUpperCase() : text;
      for (const l of wrap(t, width - indent.length)) out.push(b.kind === 'h1' ? center(l, width) : indent + l);
      out.push('');
      continue;
    }
    if (b.kind === 'li' || b.kind === 'dt' || b.kind === 'dd') {
      const lead = b.kind === 'li' ? (b.ordinal ? `${b.ordinal}. ` : '* ') : b.kind === 'dd' ? '    ' : '';
      const lines = wrap(text, width - indent.length - lead.length);
      lines.forEach((l, i) => out.push(indent + (i ? ' '.repeat(lead.length) : lead) + l));
      continue;
    }
    blank();
    for (const l of wrap(text, width - indent.length)) out.push(indent + l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

/** Words into lines of at most `width` (a word longer than that gets a line of its own); '\n' (from <BR>) ends a line. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      if (!w) continue;
      if (!line) line = w;
      else if (line.length + 1 + w.length <= width) line += ' ' + w;
      else {
        lines.push(line);
        line = w;
      }
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

function center(s: string, width: number): string {
  const t = s.length > width ? s.slice(0, width) : s;
  return ' '.repeat(Math.max(0, Math.floor((width - t.length) / 2))) + t;
}

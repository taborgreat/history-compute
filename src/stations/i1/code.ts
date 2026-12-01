/**
 * I1's Code lens. A terminal isn't programmed; it is set up (SET-UP on the
 * VT100) and it is driven by what the host sends. So: the line; the VT100's
 * SET-UP features; a scratchpad where you write what the host should send, in
 * termcap's notation (\E for ESC, ^X for a control), and send it; the
 * sequences this terminal understands; what the box program sent; and the
 * last things the terminal did.
 */
import type { ViewContext } from '../../contracts/station';
import { charTime } from '../../core/serial';
import { seqText, vt05Fills, type GlassAct } from '../../systems/terminal/glass';
import { codeEditor, section, segmented, toggle } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import type { I1Model } from './model';

/** termcap-style notation into bytes: \E or ^[ is ESC, ^X a control, \r \n \t \b \0 \\ and \^. */
export function parseNotation(src: string): string {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '\\' && n !== undefined) {
      i++;
      out += n === 'E' || n === 'e' ? '\x1b' : n === 'r' ? '\r' : n === 'n' ? '\n' : n === 't' ? '\t' : n === 'b' ? '\b' : n === '0' ? '\0' : n;
    } else if (c === '^' && n !== undefined && n >= '?' && n <= '_') {
      i++;
      out += n === '?' ? '\x7f' : String.fromCharCode(n.charCodeAt(0) - 0x40);
    } else if (c === '^' && n !== undefined && n >= 'a' && n <= 'z') {
      i++;
      out += String.fromCharCode(n.charCodeAt(0) - 0x60);
    } else out += c;
  }
  return out;
}

/** Bytes back into the notation, for showing what a program sent. */
export function toNotation(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x1b) out += '\\E';
    else if (c === 0x0d) out += '\\r';
    else if (c === 0x0a) out += '\\n';
    else if (c === 0) out += '\\0';
    else if (c < 0x20) out += '^' + String.fromCharCode(c + 0x40);
    else if (c === 0x7f) out += '^?';
    else if (ch === '\\') out += '\\\\';
    else out += ch;
  }
  return out;
}

const EXAMPLES: Record<string, string> = {
  vt100:
    '\\E[H\\E[2J\\E[2;5HHello from the host.\\E[4;5H\\E[1mbold\\E[m \\E[4munderline\\E[m \\E[7mreverse\\E[m \\E[5mblink\\E[m' +
    '\\E[6;5H\\E(0lqqqqqqqqk\\E[7;5Hx\\E[7;14Hx\\E[8;5Hmqqqqqqqqj\\E(B' +
    '\\E[10;1H\\E#6Double width\\E[12;1H\\E#3Double height\\E[13;1H\\E#4Double height\\E[16;1H',
  vt52: '\\EH\\EJ\\EY"$Hello from the host.\\EY$$ESC Y moves the cursor: line and column, each plus 32.\\EY&$\\EKerased to the end of the line\\EY(!',
  vt05: '^]\\0\\0\\0\\0^_\\0\\0\\0\\0^N"\\0\\0\\0\\0$HELLO FROM THE HOST: CTRL-N, A LINE AND A COLUMN, EACH PLUS 32.^N$\\0\\0\\0\\0$THE VT05 HAS NO ESCAPE SEQUENCES.\\r\\n\\0\\0\\0\\0',
};

const REFERENCE: Record<string, [string, string, string][]> = {
  vt100: [
    ['CUP', '\\E[ line ; column H', 'cursor to the line and column (1 is the first; nothing means 1)'],
    ['CUU CUD CUF CUB', '\\E[ n A  B  C  D', 'cursor up, down, right, left n (stops at the margins)'],
    ['ED', '\\E[ 0 J  1 J  2 J', 'erase to the end of the screen, from its start, all of it'],
    ['EL', '\\E[ 0 K  1 K  2 K', 'erase to the end of the line, from its start, all of it'],
    ['SGR', '\\E[ 0;1;4;5;7 m', 'attributes: off, bold, underline, blink, reverse'],
    ['DECSTBM', '\\E[ top ; bottom r', 'the scrolling region'],
    ['IND NEL RI', '\\ED  \\EE  \\EM', 'down a line, next line, up a line (scrolling at the margins)'],
    ['DECSC DECRC', '\\E7  \\E8', 'save and restore the cursor'],
    ['DECDHL DECDWL DECSWL', '\\E#3 \\E#4  \\E#6  \\E#5', 'double height (top, bottom half), double width, single'],
    ['SCS', '\\E(0  \\E(B', 'the line-drawing set, and back to ASCII'],
    ['DECALN', '\\E#8', 'fill the screen with E'],
    ['SM RM', '\\E[?7h \\E[?7l …', 'modes: ?1 cursor keys, ?2 VT52, ?4 smooth scroll, ?5 reverse screen, ?6 origin, ?7 wraparound, 20 new line'],
    ['DA DSR', '\\E[c  \\E[6n', 'what are you? where is the cursor? (the terminal answers the host)'],
    ['DECLL', '\\E[1;3q', 'keyboard lights L1–L4'],
  ],
  vt52: [
    ['ESC Y', '\\EY line column', 'cursor to the line and column, each sent as a character: 32 plus the number (0 is the first)'],
    ['ESC A B C D', '\\EA \\EB \\EC \\ED', 'cursor up, down, right, left'],
    ['ESC H', '\\EH', 'cursor home'],
    ['ESC J  ESC K', '\\EJ  \\EK', 'erase to the end of the screen, of the line'],
    ['ESC I', '\\EI', 'reverse line feed: up a line, scrolling down at the top'],
    ['ESC F  ESC G', '\\EF  \\EG', 'graphics characters on and off'],
    ['ESC Z', '\\EZ', 'identify: answers ESC / K'],
    ['ESC = ESC >', '\\E=  \\E>', 'the keypad sends escape sequences, or digits'],
  ],
  vt05: [
    ['CAD', '^N line column', 'cursor to the line and column, each 32 plus the number; fills after the line'],
    ['C↑ C↓ C→ C←', '^Z  ^K  ^X  ^H', 'cursor up, down (no scroll), right, left'],
    ['HOME', '^]', 'cursor to line 1, column 1'],
    ['EOL  EOS', '^^  ^_', 'erase to the end of the line, of the screen'],
    ['LF CR TAB BEL', '^J  ^M  ^I  ^G', 'as on a teletype; LF on line 20 scrolls'],
    ['fill', '\\0', `NUL: what the host sends while the VT05 finishes a slow function (4 at 2400 baud)`],
  ],
};

export function mountI1Code(el: HTMLElement, _ctx: ViewContext, model: I1Model): { update(): void; dispose(): void } {
  clear(el);
  const term = model.term;
  const kind = term.kind;
  const ct = charTime(term.line.format);

  // ---- the line -----------------------------------------------------------------------------------------------
  const lineSec = section(
    'The line',
    h(
      'p',
      null,
      `${term.baud} baud. Each character is a start unit, eight data units (the seven-bit ASCII code, low-order bit first, and an eighth unit, spacing) and ${term.line.format.stopBits === 2 ? 'two stop units' : 'a stop unit'}: ${(ct / 1000).toFixed(2)} ms a character, ${Math.round(1e6 / ct)} characters a second, against the Model 33's ten. ` +
        (kind === 'vt05' ? `At this speed the host follows every slow function with ${vt05Fills(term.baud)} fill characters (NUL).` : kind === 'vt100' ? 'When its 64-character silo is half full, the VT100 sends XOFF; at 16 it sends XON.' : ''),
    ),
  );

  // ---- SET-UP --------------------------------------------------------------------------------------------------
  const setupSec = section(kind === 'vt100' ? 'SET-UP (the VT100’s own settings)' : 'Fixed settings');
  if (kind === 'vt100') {
    const s = term.setup;
    setupSec.append(
      toggle({ label: 'Wraparound', value: s.wraparound, hint: 'The 81st character goes to the start of the next line. Off: it replaces the 80th.', onChange: (v) => (s.wraparound = v) }).el,
      toggle({ label: 'New line', value: s.newline, hint: 'LF also returns the cursor, and RETURN sends CR LF.', onChange: (v) => (s.newline = v) }).el,
      toggle({ label: 'Smooth scroll', value: s.smoothScroll, hint: 'One scan a frame, six lines a second: the silo fills at 9600 baud and the terminal sends XOFF.', onChange: (v) => (s.smoothScroll = v) }).el,
      segmented<'block' | 'underline'>({ label: 'Cursor', value: s.cursor, options: [{ value: 'block', label: 'Block' }, { value: 'underline', label: 'Underline' }], onChange: (v) => (s.cursor = v) }).el,
      toggle({ label: 'Auto XON/XOFF', value: s.autoXonXoff, hint: 'Ask the host to stop when the silo fills.', onChange: (v) => (s.autoXonXoff = v) }).el,
      segmented<'ansi' | 'vt52'>({ label: 'Mode', value: s.ansi ? 'ansi' : 'vt52', options: [{ value: 'ansi', label: 'ANSI' }, { value: 'vt52', label: 'VT52' }], hint: 'In VT52 mode it understands the VT52’s codes (ESC Y …) instead of ESC [ …', onChange: (v) => (s.ansi = v === 'ansi') }).el,
      toggle({ label: 'Light screen', value: s.lightScreen, hint: 'Dark characters on a light screen (DECSCNM).', onChange: (v) => {
        s.lightScreen = v;
        term.screen.version++;
      } }).el,
      toggle({ label: 'Keyclick', value: s.keyclick, onChange: (v) => (s.keyclick = v) }).el,
      toggle({ label: 'On line', value: term.online, hint: 'Off: LOCAL. What you type goes straight to the screen, and nothing to the host.', onChange: (v) => term.setOnline(v) }).el,
    );
  } else {
    setupSec.append(
      h(
        'p',
        null,
        kind === 'vt52'
          ? 'The VT52 has switches for the speed and little else: 24 lines of 80, upper and lower case, no wraparound (a character in the last column replaces the one there), no highlighting.'
          : 'The VT05: 20 lines of 72, capitals only on the screen (small letters arrive and are shown as capitals), no wraparound, no escape sequences.',
      ),
      toggle({ label: 'On line', value: term.online, hint: 'Off: LOCAL. What you type goes straight to the screen.', onChange: (v) => term.setOnline(v) }).el,
    );
  }

  // ---- the scratchpad ----------------------------------------------------------------------------------------------
  const ed = codeEditor({ value: EXAMPLES[kind], rows: 6 });
  const sendBtn = h('button', { class: 'btn', type: 'button' }, 'Send it from the host');
  const note = h('span', { class: 'ctl-hint' }, '');
  sendBtn.addEventListener('click', () => {
    const bytes = parseNotation(ed.value);
    if (model.you.raw) {
      note.textContent = 'The editor is running on your line: quit it first (ESC, then Q), or its next redraw will cover this.';
    } else note.textContent = `${bytes.length} bytes: ${((bytes.length * ct) / 1000).toFixed(1)} ms at ${term.baud} baud.`;
    model.you.writeRaw(bytes);
  });
  const padSec = section(
    'What the host sends: try it',
    h('p', null, 'Write bytes for the host to send to your terminal, in termcap’s notation: \\E is ESC, ^X a control character (^M CR, ^J LF, ^[ ESC), \\0 NUL. They go down the line one by one; the terminal acts on each as it arrives.'),
    ed.el,
    h('div', { class: 'hud-row' }, sendBtn, note),
  );

  // ---- the reference ------------------------------------------------------------------------------------------------
  const table = h(
    'table',
    { class: 'mono', style: 'border-collapse:collapse; font-size:12px; width:100%;' },
    h('tr', null, h('th', { style: 'text-align:left; padding:2px 8px 2px 0' }, 'Name'), h('th', { style: 'text-align:left; padding:2px 8px 2px 0' }, 'Sent as'), h('th', { style: 'text-align:left' }, 'Does')),
    ...REFERENCE[kind].map(([n, s, d]) => h('tr', null, h('td', { style: 'padding:2px 8px 2px 0; vertical-align:top' }, n), h('td', { style: 'padding:2px 8px 2px 0; vertical-align:top; white-space:nowrap' }, s), h('td', { style: 'font-family:inherit' }, d))),
  );
  const refSec = section(kind === 'vt100' ? 'What the VT100 understands (ANSI X3.64)' : kind === 'vt52' ? 'What the VT52 understands' : 'What the VT05 understands', table);

  // ---- the box program, and the last acts ------------------------------------------------------------------------------
  const boxPre = h('pre', { class: 'mono', style: 'white-space:pre-wrap; word-break:break-all; font-size:11px; margin:0;' }, '(type box at the shell to run it)');
  const boxSec = section('What `box` sent', h('p', null, 'Every move by escape sequence: no carriage returns, line feeds or spaces to get anywhere.'), boxPre);
  const logPre = h('pre', { class: 'mono', style: 'font-size:11px; margin:0; white-space:pre-wrap;' }, '');
  const logSec = section('The last things your terminal did', logPre);
  const recent: GlassAct[] = [];
  const off = term.acted.on((a) => {
    if (a.kind === 'print') {
      const last = recent[recent.length - 1];
      if (last && last.kind === 'print' && last.cell && a.cell && last.cell.row === a.cell.row && a.cell.col === last.cell.col + last.bytes.length) {
        recent[recent.length - 1] = { ...last, bytes: [...last.bytes, ...a.bytes] };
        return;
      }
    }
    recent.push(a);
    if (recent.length > 14) recent.shift();
  });

  el.append(lineSec, setupSec, padSec, refSec, boxSec, logSec);
  let boxShown: unknown = null;
  let logKey = '';
  return {
    update() {
      const b = model.lastBox;
      if (b && b !== boxShown && b.sent) {
        boxShown = b;
        boxPre.textContent = toNotation(b.sent);
      }
      const key = `${recent.length}:${recent[recent.length - 1]?.t ?? 0}:${recent[recent.length - 1]?.bytes.length ?? 0}`;
      if (key !== logKey) {
        logKey = key;
        logPre.textContent = recent.map((a) => (a.kind === 'print' ? `${JSON.stringify(String.fromCharCode(...a.bytes))}  → text at line ${a.cell!.row + 1}` : `${seqText(a.bytes).padEnd(18)} ${a.name.padEnd(8)} ${a.meaning}`)).join('\n');
      }

    },
    dispose() {
      off();
    },
  };
}

/**
 * Multics at a Model 33: a terminal with only capital letters, on a system
 * that kept upper and lower case apart. Multics "uses the USASCII character
 * set in all internal interfaces"; for the Model 33 and 35 "a ... much more
 * painful, set of escape conventions has been devised ... The absence of upper
 * and lower case distinction on these machines is the principal obstacle"
 * (Saltzer and Ossanna, "Remote Terminal Character Stream Processing in
 * Multics", SJCC 1970). As the network interface described them, the same as
 * "existing Multics conventions for direct-dialled Model 33/35 TTY's" (RFC 411,
 * 1972): letters typed are taken as small letters, except a letter right after
 * a backslash, which is a capital.
 *
 * And Multics's line editing on every terminal: # erases the character before
 * it, @ kills the line typed so far (kill before erase); a backslash before
 * either makes it an ordinary character.
 *
 * On output the Model 33 can print only capitals: here a capital is printed
 * after a backslash, the same convention backwards, so the printed record is
 * never ambiguous ("the printed record be unambiguous", ibid.).
 */

/** The line a program reads, from the characters typed on a Model 33. */
export function canonical(typed: string): string {
  const out: string[] = [];
  for (let i = 0; i < typed.length; i++) {
    const c = typed[i];
    if (c === '\\' && i + 1 < typed.length) {
      const n = typed[++i];
      out.push(/[A-Za-z]/.test(n) ? n.toUpperCase() : n);
      continue;
    }
    if (c === '@') {
      out.length = 0;
      continue;
    }
    if (c === '#') {
      out.pop();
      continue;
    }
    out.push(/[A-Za-z]/.test(c) ? c.toLowerCase() : c);
  }
  return out.join('');
}

/** What a Model 33 prints for Multics's text: capitals after a backslash, small letters as the only letters it has. */
export function render(text: string): string {
  let out = '';
  for (const c of text) {
    if (c >= 'A' && c <= 'Z') out += `\\${c}`;
    else if (c >= 'a' && c <= 'z') out += c.toUpperCase();
    else if (c === '\\') out += '\\\\';
    else out += c;
  }
  return out;
}

/** How to type a text on a Model 33 so that Multics reads it back exactly (escapes for capitals, #, @ and \). */
export function typed(text: string): string {
  let out = '';
  for (const c of text) {
    if (c >= 'A' && c <= 'Z') out += `\\${c}`;
    else if (c >= 'a' && c <= 'z') out += c.toUpperCase();
    else if (c === '#' || c === '@' || c === '\\') out += `\\${c}`;
    else out += c;
  }
  return out;
}

/** The printed (escaped) form read back as text: what a person reading the roll understands. */
export function unrender(printed: string): string {
  let out = '';
  for (let i = 0; i < printed.length; i++) {
    const c = printed[i];
    if (c === '\\' && i + 1 < printed.length) {
      out += printed[++i];
      continue;
    }
    out += /[A-Z]/.test(c) ? c.toLowerCase() : c === '←' ? '_' : c === '↑' ? '^' : c;
  }
  return out;
}

/**
 * Fold lines so each prints within the Model 33's 72 columns (counting the
 * backslashes the escapes add): Multics's terminal handling kept output inside
 * the line length; a Model 33 would otherwise pile the rest up in the last column.
 */
export function fold(text: string, width = 72): string {
  return text
    .split('\n')
    .map((l) => {
      const parts: string[] = [];
      let cur = '';
      let w = 0;
      for (const c of l) {
        const cw = render(c).length;
        if (w + cw > width) {
          parts.push(cur);
          cur = '';
          w = 0;
        }
        cur += c;
        w += cw;
      }
      parts.push(cur);
      return parts.join('\n');
    })
    .join('\n');
}

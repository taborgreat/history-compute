/**
 * Checking a copy against its exemplar, letter by letter, the way a corrector
 * does it: a finger on each page, moving on together while the letters agree.
 * At a disagreement he looks for his place again:
 *
 *  - if the pages agree again from the very next letter, one letter was
 *    misread ('sub');
 *  - if the copy picks up the exemplar a little further on, the copy has
 *    something extra here ('ins': a doubled word);
 *  - if the exemplar picks up the copy a little further on, the copy left
 *    something out ('del': a dropped word, a skipped line);
 *
 * taking whichever place is nearest. Pure functions.
 */
export interface Difference {
  kind: 'sub' | 'ins' | 'del';
  /** Position in the exemplar. */
  a: number;
  /** Position in the copy. */
  b: number;
  /** The exemplar's letters here, and the copy's. */
  want: string;
  got: string;
}

/** How far ahead a corrector looks for his place (letters): more than a line. */
const LOOK_AHEAD = 240;
/** Letters that must agree for him to be sure he has found it. */
const SURE = 8;

function agree(A: string[], i: number, B: string[], j: number, n: number): boolean {
  for (let k = 0; k < n; k++) if (A[i + k] !== B[j + k]) return false;
  return true;
}

export function compareLetters(exemplar: string, copy: string): Difference[] {
  const A = Array.from(exemplar);
  const B = Array.from(copy);
  const out: Difference[] = [];
  let i = 0;
  let j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) {
      i++;
      j++;
      continue;
    }
    // one page has run out: the rest of the other is extra or missing
    if (i >= A.length) {
      out.push({ kind: 'ins', a: i, b: j, want: '', got: B.slice(j).join('') });
      break;
    }
    if (j >= B.length) {
      out.push({ kind: 'del', a: i, b: j, want: A.slice(i).join(''), got: '' });
      break;
    }
    // a letter misread: the pages agree again straight after it
    const restAfter = Math.min(SURE, A.length - i - 1, B.length - j - 1);
    if (agree(A, i + 1, B, j + 1, restAfter) && (restAfter > 0 || (A.length - i === 1 && B.length - j === 1))) {
      const last = out[out.length - 1];
      if (last && last.kind === 'sub' && last.a + last.want.length === i && last.b + last.got.length === j) {
        last.want += A[i];
        last.got += B[j];
      } else out.push({ kind: 'sub', a: i, b: j, want: A[i], got: B[j] });
      i++;
      j++;
      continue;
    }
    // find the nearest place where the two agree again
    let ins = -1;
    let del = -1;
    for (let d = 1; d <= LOOK_AHEAD && (ins < 0 || del < 0); d++) {
      if (ins < 0 && j + d <= B.length) {
        const n = Math.min(SURE, A.length - i, B.length - j - d);
        if (n > 0 && agree(A, i, B, j + d, n) && (n === SURE || (A.length - i === n && B.length - j - d === n))) ins = d;
      }
      if (del < 0 && i + d <= A.length) {
        const n = Math.min(SURE, A.length - i - d, B.length - j);
        if (n > 0 && agree(A, i + d, B, j, n) && (n === SURE || (A.length - i - d === n && B.length - j === n))) del = d;
      }
    }
    if (ins > 0 && (del < 0 || ins <= del)) {
      out.push({ kind: 'ins', a: i, b: j, want: '', got: B.slice(j, j + ins).join('') });
      j += ins;
    } else if (del > 0) {
      out.push({ kind: 'del', a: i, b: j, want: A.slice(i, i + del).join(''), got: '' });
      i += del;
    } else {
      // lost: take it as a letter misread and go on
      out.push({ kind: 'sub', a: i, b: j, want: A[i], got: B[j] });
      i++;
      j++;
    }
  }
  return out;
}

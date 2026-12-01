/**
 * Small text helpers for Learn mode's cards, headless so they can be tested:
 * which Bench comes next, and what the spec's Leads-to line says people did
 * about the wall.
 */
import { learnOrder, station, type StationMeta } from '../stations/catalog';

/**
 * The Bench that Next opens. Mirrors the shell's onNext(): the next station in
 * the Learn order, else the mission's own `next`. Undefined at the end (N).
 */
export function nextInLearn(id: string, missionNext?: string): string | undefined {
  return learnOrder[learnOrder.indexOf(id) + 1] ?? missionNext;
}

/** Position in the Learn order: { n: 12, of: 66 }, or n = 0 for a dev bench outside it. */
export function learnPosition(id: string): { n: number; of: number } {
  return { n: learnOrder.indexOf(id) + 1, of: learnOrder.length };
}

export interface LeadsNotes {
  /** The stations the Leads-to line names, each with its bracketed note if it has one. */
  items: { id: string; note: string | null }[];
  /** The sentences after the list of stations: why the next machines came. */
  why: string;
}

/**
 * Splits a Leads-to line. 'A3, B1, D2. One message at a time per wire…' gives
 * A3, B1, D2 and the sentence after; 'B4, D2 (Shannon studied exactly these
 * relay circuits), H5.' keeps D2's note. A line that names no station
 * ('the idea of stored control…') is all `why`.
 */
export function leadsNotes(meta: Pick<StationMeta, 'leadsTo' | 'leadsToText'>): LeadsNotes {
  const text = (meta.leadsToText ?? '').trim();
  if (!meta.leadsTo.length) return { items: [], why: text };
  const m = /^(.*?)\.(?:\s+|$)([\s\S]*)$/.exec(text);
  const head = m ? m[1] : text;
  const why = m ? m[2].trim() : '';
  const items = meta.leadsTo.map((id) => {
    const code = station(id)?.code ?? id.toUpperCase();
    const note = new RegExp(`(?:^|[\\s,])${code}\\s*\\(([^)]*)\\)`).exec(head)?.[1]?.trim() ?? null;
    return { id, note };
  });
  return { items, why };
}

/** The first sentence of a paragraph, kept short. */
export function firstSentence(text: string, max = 170): string {
  const t = (text ?? '').trim();
  const first = /^[\s\S]*?[.!?](?=\s+[A-Z(*_"“]|\s*$)/.exec(t)?.[0] ?? t;
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '') + '…';
}

/** 'key, battery, …' → 'Key, battery, …' */
export function capitalise(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

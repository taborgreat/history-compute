/**
 * M3's mission (spec: "Copy a page for another monastery, with no errors,
 * before the courier leaves. Each copy takes hours, and one slip changes the
 * text. The wall: copying is slow, and every copy can drift from the original.").
 *
 * The page is the opening of the Prologue of the Rule of Saint Benedict (about
 * 530), copied in every Benedictine house.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, hours } from '../../core/time';
import { ROUTES, type CopyModel } from './model';

type Ctx = MissionContext<CopyModel>;

/** Regula Benedicti, Prologue 1–4 (the text as modern editions print it). */
export const RULE_PROLOGUE =
  'Ausculta, o fili, praecepta magistri, et inclina aurem cordis tui, et admonitionem pii patris libenter excipe et efficaciter comple, ut ad eum per oboedientiae laborem redeas, a quo per inoboedientiae desidiam recesseras. Ad te ergo nunc mihi sermo dirigitur, quisquis abrenuntians propriis voluntatibus, Domino Christo vero regi militaturus, oboedientiae fortissima atque praeclara arma sumis. In primis, ut quidquid agendum inchoas bonum, ab eo perfici instantissima oratione deposcas.';

/** The bench opens at seven, after Prime; the courier leaves for St. Gall at Terce (nine). */
export const OPENS = 7;
export const COURIER_HOUR = 9;

export const pageMission: MissionDef<CopyModel> = {
  id: 'page',
  version: 'v2',
  brief:
    'St. Gall has asked Reichenau for a copy of the opening of the Rule of Saint Benedict. Copy the page letter by letter (hold the space bar, or press on the page), have the corrector check it against the exemplar and put every slip right, and fold and seal it before the courier leaves at Terce, nine o’clock. It must reach St. Gall without a single error.',
  setup(thread) {
    thread.setPlaces({ you: ROUTES.v2.from, friend: ROUTES.v2.to });
    thread.write(RULE_PROLOGUE);
  },
  start(c) {
    c.sim.clockStart = OPENS;
    c.model.setCourierLeaves(hours(COURIER_HOUR - OPENS));
  },
  goals: [
    { text: 'Copy the page, letter by letter', done: (c: Ctx) => c.model.phase !== 'copying' && c.model.at >= c.model.exemplar.length },
    {
      text: 'The corrector checks it letter by letter against the exemplar, and every slip is put right',
      done: (c: Ctx) => c.model.found !== null && c.model.sheet.slips().open === 0 && c.model.copyText() === c.model.exemplar,
    },
    { text: 'It is folded, sealed and in the courier’s bag when he leaves at nine', done: (c: Ctx) => c.model.journey !== null },
    { text: 'St. Gall reads it, letter for letter as the exemplar', done: (c: Ctx) => c.model.readAtFarEnd !== null && c.model.readAtFarEnd === c.model.exemplar.replace(/ +/g, ' ').trim() },
  ],
  wall: {
    hit: (c: Ctx) => c.model.phase === 'left without it',
    text(c: Ctx) {
      const m = c.model;
      const s = m.stats();
      const lib = m.library();
      if (m.phase === 'left without it')
        return `The courier left for St. Gall at ${formatTimeOfDay(COURIER_HOUR)} without your page: you had ${m.at} of ${m.exemplar.length} letters. At ${m.config.lettersPerHour} letters an hour a page takes ${formatDuration(s.perPage)}, and nobody can hurry a hand. Copying is slow.`;
      const slips = s.slips;
      const kinds = Object.entries(slips.byKind)
        .filter(([, n]) => n)
        .map(([k, n]) => `${n} ${k}`)
        .join(', ');
      return (
        `Your page is ${s.letters} letters: ${s.copyTime !== null ? formatDuration(s.copyTime) : 'hours'} of writing at about ${m.config.lettersPerHour} letters an hour, ${formatDuration(s.perPage)} for a full page. ` +
        `${slips.made ? `Your hand slipped ${slips.made} time${slips.made > 1 ? 's' : ''} (${kinds}); ` : 'This time your hand made no slip; '}the corrector compared it letter by letter${s.checkTime !== null ? ` for ${formatDuration(s.checkTime)}` : ''} and it went out true. ` +
        `But the next copy, made from yours, will have its own slips, and the one after that more: every copy can drift from the original. ` +
        `And the library grows only as fast as hands copy: ${lib.volumes} volumes on the shelf, one more every ${Math.round(lib.daysPerVolume)} days. Printing would make the same page a thousand times, identical.`
      );
    },
  },
  next: 'm4',
};

export const missions = [pageMission];

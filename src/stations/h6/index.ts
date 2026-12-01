/**
 * H6 · Email, UUCP and Usenet (1971–1980): Tomlinson's @ between two TENEX
 * machines at BBN; four Unix machines that call each other at night over
 * Bell 103 modems, passing on queued mail and news; a bang-path letter that
 * hops machine to machine as the calls allow.
 *
 *   model.ts    the machines and their calls (src/systems/net/uucp.ts), 1971's pair, Wire and Paper
 *   view.ts     the bench; code.ts L.sys and the spools; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createUucpNet, type H6Model } from './model';
import { THEN } from './then';
import { buildUucpView } from './view';

export default defineStation<H6Model>({
  id: 'h6',
  model: createUucpNet,
  view: buildUucpView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  tour: [
    { target: 'bbn-1971', view: '1971 at BBN', text: '1971: Ray Tomlinson mails between two PDP-10s that stand side by side, joined only through the ARPANET. FRIEND@BBN-TENEXB: a user, an @, a host.' },
    { target: 'machine-alder', view: 'alder (yours)', text: '1979: your machine, alder, is not on the ARPANET. It has a modem, a calling unit and UUCP. A letter for another machine waits in its spool: the cards beside it.' },
    { target: 'line-alder-birch', view: 'The lines', text: 'At the hour in its L.sys, alder dials birch. The two uucicos log in, start the g protocol, and copy the spool’s files across: checksummed packets of 64 bytes.' },
    { target: 'machine-dogwood', view: 'dogwood (your friend’s)', text: 'Each machine takes the first name off the path and passes the letter on at its next call: birch!cedar!dogwood!friend. Run the clock through the night and watch it go.' },
    { text: 'The calls happen when each machine’s schedule says, not when the letter is ready: open the Code lens to change who calls whom, and when.' },
  ],
  speeds: { presets: [1, 60, 600, 3600], initial: 600 },
  then: THEN,
});

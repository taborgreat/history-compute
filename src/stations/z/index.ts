/**
 * Z · The 1986 lab (where every branch meets): five people on VT100s share
 * a VAX-11/780 running 4.3BSD; pat has a Sun (I5's) on the Ethernet; a band
 * printer, a modem for UUCP at night, a coffee machine, and a clock running
 * from day into night. Everything here is carried from an earlier Bench.
 *
 *   model.ts    the VAX (systems/unix with make, lpr, ps, mail and UUCP; H7's sockets), the terminals, pat's Sun
 *               (systems/sun), the day, the message
 *   people.ts   the people's day; project.ts the code they work on; lab.ts the names and files kept by hand
 *   view.ts     the room; parts.ts the carried parts; code.ts; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountLabCode } from './code';
import { missions } from './missions';
import { createLab, type ZModel } from './model';
import { THEN } from './then';
import { buildLabView } from './view';

export default defineStation<ZModel>({
  id: 'z',
  model: createLab,
  view: buildLabView,
  code: { kind: 'program', mount: mountLabCode },
  missions,
  tour: [
    { view: 'The lab', text: 'A university lab in October 1986. Five people share one VAX from VT100 terminals; pat, at the back, has a Sun workstation. Everything in the room came from an earlier Bench: the keyboards, the serial lines, the time-sharing, Unix, the disks, the modem, the Ethernet.' },
    { target: 'your terminal', view: 'Your terminal', text: 'Your VT100 (tty00) on the VAX. Log in as you, then try who, ps aux, uptime, make, lpr, Mail. The others are working: at five to eleven everyone runs make at once, and the machine slows for all of them.' },
    { target: 'vax', view: 'The VAX', text: 'The VAX-11/780 running 4.3BSD: about a million instructions a second, shared five ways by the scheduler, its disks and its tape beside it. Open it up (Inside) to see who is running, the load average through the day, and the printer driver’s count.' },
    { target: 'line-printer', view: 'The printer', text: 'The band printer. lpr puts a file in the spool; lpd prints it. Look at ann’s listing after half past one: a stray scrap of text comes out after it. The Paper lens walks the printer driver step by step: find the interrupt that lands between cnt = lp_count and lp_count = cnt.' },
    { target: 'modem', view: 'The modem', text: 'At night cron runs uucico, the calling unit dials hostvax at the other university, and the two Bell 103s whistle: the day’s mail for other machines goes out, and theirs comes in.' },
    { target: 'sun', view: 'The Sun', text: 'pat’s Sun-3/50 (I5’s): its own Unix, a screen of 1152 × 900 dots with windows, the Sun keyboard, an optical mouse on its pad. Mail for pat comes from the VAX over the Ethernet: the VAX’s sendmail opens a TCP socket to the Sun and speaks SMTP, including what came in over UUCP in the night. pat reads it in the mail tool (try the view “pat’s mail tool, close”).' },
    { text: 'Run the clock into the evening: the room empties, raj stays, and his compile flies. Your mission: get the team’s letter to your friend at hostvax by eight tomorrow morning.' },
  ],
  speeds: { presets: [1, 10, 60, 600, 3600], initial: 10 },
  then: THEN,
});

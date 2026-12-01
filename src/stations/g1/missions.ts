/**
 * G1's mission (spec: "Pick the right track before it leaves the screen. The
 * wall: huge, military, one purpose."). Your message rides as the remarks of
 * your flight plan; your friend, on the identification desk, has to designate
 * your aircraft with the light gun before it crosses out of the display.
 * Goals are read from the model and the message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { G1Model } from './model';

type Ctx = MissionContext<G1Model>;

function yourTrack(c: Ctx) {
  const f = c.model.friend();
  return f ? c.model.tracks.find((t) => t.aircraft === f.id) : undefined;
}

function picked(c: Ctx): boolean {
  const f = c.model.friend();
  return !!f && c.model.picks.some((p) => p.item?.aircraft === f.id && p.firedAt !== null);
}

function onDisplay(c: Ctx): boolean {
  const t = yourTrack(c);
  return !!t?.plan && c.model.dd.lines.some((l) => l.startsWith(`TRACK ${t.number}`)) && c.model.dd.lines.some((l) => l.startsWith('REMARKS'));
}

export const pickTheTrack: MissionDef<G1Model> = {
  id: 'pick-the-track',
  brief:
    'Your friend is on the identification desk at a SAGE direction center tonight, and you are flying past the sector with your message in the remarks of your flight plan. The flight plan comes in by teletype; your aircraft is the new radar return in the north-east with no track number. Designate it with the light gun before it leaves the screen: click it to hold the gun there and pull the trigger, and watch the gun wait for the beam. Slow the clock down to see it.',
  setup(thread) {
    thread.setPlaces({ you: 'aloft, Boston to New York', friend: 'a SAGE direction center' });
  },
  start(c) {
    c.model.sendFlightPlan();
  },
  goals: [
    { text: 'Your flight plan comes in by teletype and is filed in the computer', done: (c) => c.model.plan.status === 'filed' },
    { text: 'The light gun picks your aircraft: by the beam’s timing, not by where you clicked', done: picked },
    {
      text: 'The computer pairs your new track with your flight plan, and the digital display shows your message, before your aircraft leaves the screen',
      done: (c) => {
        const f = c.model.friend();
        return !!f && c.model.onScreen(f) && onDisplay(c);
      },
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const pk = m.picks.find((p) => p.firedAt !== null && p.item?.aircraft === m.friend()?.id);
      const wait = pk && pk.firedAt !== null ? formatDuration(pk.firedAt - pk.pulledAt) : null;
      const proc = pk && pk.processedAt !== null && pk.firedAt !== null ? formatDuration(pk.processedAt - pk.firedAt) : null;
      return (
        `${wait ? `The gun waited ${wait} for the beam to come round to your aircraft’s bright blip, and the program took ${proc ?? 'a few seconds'} more to read it from the manual-input drum. ` : ''}` +
        `Real time, 1950s style: the whole picture rewritten every 2.5 s, ${m.radarLine.sent} radar reports in on the telephone line at 1,300 bits a second, and your message on the digital display. ` +
        `It took a computer the size of a building to do it. Each direction center had two AN/FSQ-7s, one always on standby: almost 60,000 vacuum tubes with their input and output equipment, 250 tons a machine, up to 3 megawatts, about a hundred consoles. ` +
        `Twenty-four were built. They did one thing, track aircraft and direct the fight, for the Air Force alone. Nobody else could use one, and nobody could use it for anything else.`
      );
    },
  },
  next: 'g2',
};

export const missions = [pickTheTrack];

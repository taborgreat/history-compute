/**
 * H8's mission (spec: "Send your message to friend@host.example instead of a
 * number. Then the host moves to a new address, and the next message still
 * arrives. The wall: Messages still have to be sent to someone. What about
 * putting something up once, for anyone to read?"). Goals are read from the
 * message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { ipText, toIp } from '../../systems/net/tcpip';
import type { H8Model, Lookup } from './model';
import { ORG } from './world';

export const MISSION_TEXT = 'Sent to your name, not your number. Write back to mine.';

type Ctx = MissionContext<H8Model>;

/** A lookup that went all the way: the root, EXAMPLE.'s server, then HOST.EXAMPLE's, which answered. */
export function walkedTheTree(l: Lookup): boolean {
  const s = l.walk?.steps ?? [];
  const at = (zone: string, outcome: string) => s.some((x) => x.zone.toUpperCase() === zone && x.outcome === outcome);
  return !l.fromCache && at('', 'referral') && at('EXAMPLE', 'referral') && at('HOST.EXAMPLE', 'answer');
}

function firstLetterByName(c: Ctx): boolean {
  const m = c.model;
  return m.lookups.some(walkedTheTree) && m.letters.some((l) => !l.afterMove && l.deliveredAt !== null && l.deliveredTo === toIp(ORG.host.old));
}

function nextLetterFollowed(c: Ctx): boolean {
  return c.model.letters.some((l) => l.afterMove && l.deliveredAt !== null && l.deliveredTo === toIp(ORG.host.new));
}

export const byNameMission: MissionDef<H8Model> = {
  id: 'by-name',
  brief:
    'It is 1 September 1987. Your friend’s machine has a name in the Domain Name System: HOST.EXAMPLE. Mail your message to friend@HOST.EXAMPLE, with no number anywhere, and watch the lab’s name server find the address down the tree. Then your friend’s system manager moves the machine to the new building and a new address. Send again, to the same name.',
  setup(thread) {
    thread.setPlaces({ you: 'LAB.EXAMPLE', friend: 'HOST.EXAMPLE' });
    thread.write(MISSION_TEXT);
  },
  goals: [
    {
      text: 'Mail your message to friend@HOST.EXAMPLE: the lab’s named asks the root, then EXAMPLE.’s server, then HOST.EXAMPLE’s, and your letter is delivered',
      done: firstLetterByName,
    },
    { text: 'HOST.EXAMPLE moves to the new building and a new address (Move): only its own name server’s zone file changes', done: (c) => c.model.moved },
    { text: 'Your next letter, to the same name, still arrives: at the new address', done: nextLetterFollowed },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const walk = m.lookups.find(walkedTheTree);
      const steps = walk?.walk?.steps ?? [];
      const cached = m.lookups.filter((l) => l.fromCache).length;
      const after = m.letters.find((l) => l.afterMove && l.deliveredAt !== null);
      const stale = after ? after.attempts.filter((a) => a.addr === toIp(ORG.host.old)).length : 0;
      const waited = after && after.deliveredAt !== null ? after.deliveredAt - after.queuedAt : null;
      const parts: string[] = [];
      if (walk && walk.t1 !== null) {
        parts.push(`Your first letter’s name took ${steps.length} questions down the tree (${steps.map((s) => s.server).join(' → ')}) and ${formatDuration(walk.t1 - walk.t0)}; ${cached ? `${cached} later lookup${cached === 1 ? '' : 's'} came straight from the lab’s cache, asking nobody` : 'the next one would have come straight from the lab’s cache'}.`);
      }
      parts.push(`When HOST.EXAMPLE moved, one line changed, in one zone file on ${ORG.ns.name}: the root servers and EXAMPLE.’s server never knew.`);
      if (after) {
        parts.push(
          stale
            ? `Your next letter found the old address, ${ORG.host.old}, still in the lab’s cache: nobody answered there, so it waited in sendmail’s queue, ${waited !== null ? formatDuration(waited) : 'a while'} in all, until the cached answer’s hour ran out; then named asked again, and the letter followed the name to ${ipText(after.deliveredTo ?? toIp(ORG.host.new))}.`
            : `Your next letter found nothing for HOST.EXAMPLE in the lab’s cache, so named asked again at once and the letter went straight to ${ipText(after.deliveredTo ?? toIp(ORG.host.new))}.`,
        );
      }
      parts.push(`HOSTS.TXT still says ${m.hostsSays() ?? ORG.host.old}.`);
      parts.push('But every letter still had to be sent to someone, one copy at a time, by name or by number. What about putting something up once, at a name, for anyone to read?');
      return parts.join(' ');
    },
  },
  next: 'h9',
};

export const missions = [byNameMission];

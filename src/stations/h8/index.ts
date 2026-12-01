/**
 * H8 · DNS: names instead of numbers (1983–1987). Your lab's workstation
 * mails your message to friend@HOST.EXAMPLE; the lab's name server finds
 * the address by walking the tree (root → EXAMPLE. → HOST.EXAMPLE) and keeps
 * it in its cache. Then HOST.EXAMPLE moves, and only its own server changes.
 *
 *   world.ts    the internet of 1 September 1987: the real root servers, the bench's EXAMPLE. names, the files
 *   (SMTP as sendmail 5.52 spoke it is in src/systems/net/smtp.ts, shared with Z)
 *   model.ts    the name servers, the stub resolver, sendmail, the move; Wire and Paper
 *   view.ts     the bench; code.ts the configuration; missions.ts; then.ts
 *
 * The DNS itself is shared: src/systems/net/dns.ts.
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createDns, type H8Model } from './model';
import { THEN } from './then';
import { buildDnsView } from './view';

export default defineStation<H8Model>({
  id: 'h8',
  model: createDns,
  view: buildDnsView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  tour: [
    { target: 'workstation', view: 'Your lab', text: 'Your workstation. Its mail program sends to friend@HOST.EXAMPLE: a name, with no number in it. To find the number it asks the lab’s name server, once, with RD set: “find it for me”.' },
    { target: 'named', view: 'Your lab', text: 'The lab’s VAX runs named. It walks the tree for every machine in the lab, and keeps each answer in its cache for as long as the answer’s TTL allows: the cards count down.' },
    { target: 'roots', view: 'The root servers', text: 'The root servers of 1987: SRI-NIC.ARPA, A.ISI.EDU, C.ISI.EDU and BRL-AOS.ARPA. Asked for HOST.EXAMPLE, the root doesn’t know the address, but it knows who answers for EXAMPLE.' },
    { target: 'tld', view: 'EXAMPLE.', text: 'The server for EXAMPLE., the top level. It hands HOST.EXAMPLE on to your friend’s organization’s own server.' },
    { target: 'org', view: 'Your friend’s organization', text: 'NS.HOST.EXAMPLE answers for HOST.EXAMPLE with authority. When the machine moves to the new building, this is the only server that changes.' },
    { target: 'hosts-txt', view: 'HOSTS.TXT', text: 'The old way: HOSTS.TXT, one table of every host, fetched by FTP from the NIC. It still says where HOST.EXAMPLE was.' },
    { text: 'Press Send your message. Open the Wire lens to see each question and answer go down the tree, and the Paper lens for the lookup as rows: asked whom, asked what, got what, cached for how long.' },
  ],
  speeds: { presets: [1 / 20, 1 / 4, 1, 10, 100, 1000], initial: 1 / 4 },
  then: THEN,
});

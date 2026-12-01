/**
 * H4 · TCP/IP (the 1974 paper; the split of 1978; the switch on 1 January
 * 1983): your computer on an Ethernet, a gateway, a leased line that loses
 * packets, your friend's computer. TCP numbers every byte, acknowledges it
 * and sends again what is lost; IP carries each segment hop by hop.
 *
 *   eras.ts     the three versions: the protocol, the Ethernet, the addresses
 *   model.ts    the internet (on src/systems/net/tcpip.ts), the two programs, Wire and Paper
 *   view.ts     the bench; code.ts the configuration; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createTcpIp, type H4Model } from './model';
import { THEN } from './then';
import { buildTcpIpView } from './view';

export default defineStation<H4Model>({
  id: 'h4',
  model: createTcpIp,
  view: buildTcpIpView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  versions: {
    v1: { glow: ['stack-A', 'stack-B', 'stack-GW', 'gateway'] },
    v2: { glow: ['stack-A', 'stack-B', 'stack-GW'] },
    v3: { glow: ['ethernet', 'stack-A', 'stack-B', 'flag-day'] },
  },
  tour: [
    { target: 'host-A', view: 'Your computer', text: 'Your computer, on an Ethernet. Its TCP numbers every byte of the file it sends, and keeps each one until it is acknowledged.' },
    { target: 'ethernet', text: 'The Ethernet: one shared cable. IP rides on it inside an Ethernet frame addressed to the gateway.' },
    { target: 'gateway', view: 'The gateway', text: 'The gateway (today we say router) joins two different networks. It looks only at the IP header: which network is this for? Then it sends the datagram on, one hop nearer.' },
    { target: 'loss-knob', view: 'The leased line', text: 'The leased line loses packets to noise: the knob sets how many. Click it to change it. A lost segment is never acknowledged, so TCP sends it again.' },
    { target: 'host-B', view: 'Your friend’s computer', text: 'Your friend’s computer puts the bytes back in order by their numbers, holds any that come early, and writes the file.' },
    { text: 'Press Send. Open the Wire lens to see every segment with its numbers, hop by hop: the lost ones end in a cross, and the same bytes go again in amber.' },
  ],
  speeds: { presets: [1 / 100, 1 / 10, 1 / 2, 1, 10], initial: 1 / 10 },
  then: THEN,
});

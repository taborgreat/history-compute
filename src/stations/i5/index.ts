/**
 * I5 · Sun workstations (1982–1986).
 *
 *   lab.ts       the lab: two Sun-3/50s and a Sun-3/160S file server on one Ethernet; /etc/hosts, fstab, exports
 *   model.ts     the people, the message's ten steps, the Wire and Paper lenses, auto-carry
 *   operator.ts  a person at a Sun: steps on the real keyboard and mouse
 *   view*.ts     the bench in 3D (the Suns, their keyboards and mice, the server, the cable, the people)
 *   code.ts      the Code lens: the files that make the network (hosts, fstab, exports, .suntools) and the mounts
 *   missions.ts  read your mail from someone else's workstation; then.ts
 *
 * Built here and shared: systems/sun (the workstation and the file server), systems/windows (the
 * window system), systems/unix/nfs (NFS, Sun RPC, XDR), the optical mouse (parts/mouse/optical.ts),
 * the Sun keyboard layout ('sun-3').
 */
import { defineStation } from '../../contracts/station';
import { mountI5Code } from './code';
import { missions } from './missions';
import { createI5, type I5Model } from './model';
import { THEN } from './then';
import { buildI5View } from './view';

export default defineStation<I5Model>({
  id: 'i5',
  model: createI5,
  view: buildI5View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountI5Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'sun1', view: 'Your Sun', text: 'A Sun-3/50: a 68020, four megabytes, and a screen of 1152 × 900 dots, every one a bit in its main memory. You logged in at its console; your .profile, read from the server, started the window system, and your ~/.suntools opened a shell, an editor and the mail tool.' },
    { target: 'sun1-screen', view: 'Your Sun’s screen', text: 'Point at the screen: the Sun’s optical mouse slides on its pad and its counts move the cursor. Drag a window by its title bar; the keyboard goes to the window under the pointer. Right-click the background for the menu.' },
    { target: 'fs', view: 'The bench', text: 'The file server: your home directory and everyone’s mail are on its disk. Each Sun mounted them by NFS when it booted. Open the Wire lens: every file you read is a Sun RPC call and its reply, in UDP datagrams on the Ethernet.' },
    { target: 'sun2', text: 'Your friend’s Sun. Send your message from the mail tool on yours: it goes to the server by SMTP; your friend’s mail tool reads it from the server over NFS.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 10], initial: 1 },
  then: THEN,
});

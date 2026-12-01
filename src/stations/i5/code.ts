/**
 * I5's Code lens. A Sun on a network isn't programmed to share its files;
 * it is configured, in files: /etc/hosts (the names, typed by hand), each
 * Sun's /etc/fstab (what to mount from where), the server's /etc/exports
 * (what to let them), and each person's ~/.suntools (which windows, where),
 * which lives on the server. Live beside them: what each Sun has mounted,
 * the calls it has made and what its caches saved, and the last NFS call
 * taken apart field by field, as its XDR lays it out.
 */
import { section } from '../../ui/controls';
import { h } from '../../ui/dom';
import { hexOf, nfsMounts, readAuthUnix, xidText, procName, AUTH_UNIX, type RpcEvent } from '../../systems/unix/nfs';
import type { ViewContext } from '../../contracts/station';
import { ETC_HOSTS, EXPORTS, FSTAB, USERS } from './lab';
import type { I5Model } from './model';
import './i5.css';

/** An RPC call's header, word by word (RFC 1057 §8). */
function callFields(e: RpcEvent): [string, string][] {
  const c = e.call;
  if (!c) return [];
  const out: [string, string][] = [
    ['xid', `0x${xidText(c.xid)}: the caller’s number for this call; the reply carries it back`],
    ['msg_type', '0: CALL'],
    ['rpcvers', '2'],
    ['prog · vers · proc', `${c.prog} · ${c.vers} · ${c.proc}: ${procName(c.prog, c.proc)}`],
    ['cred', c.cred.flavor === AUTH_UNIX ? 'AUTH_UNIX (1)' : `flavor ${c.cred.flavor}`],
  ];
  if (c.cred.flavor === AUTH_UNIX) {
    try {
      const a = readAuthUnix(c.cred.body);
      out.push(['  stamp · machinename', `${a.stamp} · "${a.machinename}"`], ['  uid · gid · gids', `${a.uid} · ${a.gid} · [${a.gids.join(', ')}]`]);
    } catch {
      /* not readable */
    }
  }
  out.push(['verf', 'AUTH_NULL (0), no body'], ['arguments', `${c.args.length} bytes: ${hexOf(c.args, 48)}`]);
  return out;
}

export function mountI5Code(el: HTMLElement, _ctx: ViewContext, model: I5Model): { update(): void; dispose(): void } {
  const pre = (text: string) => h('pre', { class: 'i5-file' }, text);
  const dim = (text: string) => h('div', { class: 'i5-dim' }, text);

  // ---- the files ----------------------------------------------------------------------------------------------------------------
  const files = section(
    'The names: /etc/hosts',
    dim('The same lines on every machine in the lab, each machine its own copy, kept up to date by hand. Every name a program uses (mount’s “fs”, the mail tool’s “mailhost”) is looked up here, a line at a time.'),
    pre(ETC_HOSTS),
  );
  const mounts = section(
    'What each Sun mounts: /etc/fstab',
    dim('At boot, mount -vat nfs reads this: for each line, it asks the server’s portmapper where mountd is, asks mountd for the directory’s file handle, and gives the handle to the kernel.'),
    pre(FSTAB),
    h('div', { class: 'i5-sub' }, 'What the server lets them have: /etc/exports (on fs)'),
    dim('mountd reads it for every MOUNT request: the directory, then the machines that may mount it (by their names in /etc/hosts).'),
    pre(EXPORTS),
  );
  const tools = section('Your windows: ~/.suntools (on the server, so they follow you)', dim('suntools reads it when you log in: each line a tool, its place (-Wp), its size (-Ws in dots, -Ww and -Wh in characters), its label (-Wl), and for a shell window, a program to run in it.'));
  const toolFiles = h('div');
  tools.append(toolFiles);

  // ---- live ------------------------------------------------------------------------------------------------------------------------
  const live = section('Mounted now, and what the caches saved');
  const liveBox = h('div');
  live.append(liveBox);
  const last = section('The last NFS call, field by field (Sun RPC, XDR)');
  const lastBox = h('div');
  last.append(lastBox);

  el.append(live, last, files, mounts, tools);

  let lastCall: RpcEvent | null = null;
  const offs = [model.lab.sun1.rpc, model.lab.sun2.rpc].map((r) =>
    r.events.on((e) => {
      if (e.what === 'send call' && e.prog === 100003) lastCall = e;
    }),
  );
  let shown = '';
  const update = () => {
    const key = `${model.nfs.length}|${lastCall?.xid ?? 0}`;
    if (key === shown) return;
    shown = key;
    // the people's .suntools, as the server holds them now
    toolFiles.replaceChildren(...USERS.map((u) => h('div', null, h('div', { class: 'i5-sub' }, `${u.home}/.suntools`), pre(model.lab.fs.unix.fs.readFile(`${u.home}/.suntools`) ?? '(none)'))));
    // the mounts
    const rows: HTMLElement[] = [];
    for (const d of Object.values(model.desks)) {
      for (const m of nfsMounts(d.sun.unix)) {
        const calls = Object.entries(m.counts).map(([p, n]) => `${n} ${p}`).join(', ') || 'none yet';
        rows.push(h('tr', null, h('td', null, d.id), h('td', null, `${m.id} on ${m.on}`), h('td', null, calls), h('td', null, `${m.saved.getattr} getattr, ${m.saved.read} read, ${m.saved.lookup} lookup`)));
      }
    }
    liveBox.replaceChildren(h('table', { class: 'i5-table' }, h('tr', null, h('th', null, 'Sun'), h('th', null, 'Mounted'), h('th', null, 'Calls made'), h('th', null, 'Answered by its caches')), ...rows));
    // the last call
    const c = lastCall;
    if (!c) lastBox.replaceChildren(dim('No NFS call yet.'));
    else lastBox.replaceChildren(dim(`${c.label}: ${c.bytes} bytes in one UDP datagram from ${c.host}, port ${c.from.port} to port ${c.to.port}`), h('table', { class: 'i5-table' }, ...callFields(c).map(([k, v]) => h('tr', null, h('td', { class: 'i5-mono' }, k), h('td', null, v)))));
  };
  update();
  return {
    update,
    dispose() {
      for (const off of offs) off();
    },
  };
}

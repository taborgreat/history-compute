/**
 * NFS on the lenses: every RPC call and reply as an arrow on a Wire-lens
 * sequence track, from the moment it was sent to the moment the other
 * machine had it whole, labelled with what it says (decoded from its XDR):
 *
 *   CALL  xid 6f3a0012  NFS READ fh 1.27 at 0, 8192 bytes
 *   REPLY xid 6f3a0012  NFS_OK 812 bytes
 *
 * A call that never arrives is drawn crossed out when it is sent again.
 * Labels for the Ethernet's frames (`describeRpcDatagram`, for an
 * IpNode's `describe`) say the same in a word or two.
 */
import type { SequenceTrack } from '../../../core/wire';
import type { Time } from '../../../core/time';
import type { IpAddr, IpDatagram } from '../../net/tcpip';
import type { UdpDatagram } from '../../net/udp';
import { decodeRpc, describeCall, procName, replyFailure, type RpcEvent, type RpcHost } from './rpc';

export const RPC_COLORS = { call: '#ffb347', reply: '#7ee081', error: '#ff6b6b', retransmit: '#ff9f43', mount: '#c3a6ff' } as const;

export interface TraceRpcOptions {
  /** The lane for an address (null: not drawn). */
  lane: (addr: IpAddr) => string | null;
  /** Only these programs (default: all). */
  progs?: number[];
  /** Called with each arrow as it is drawn (for a Paper lens, a counter). */
  onArrow?: (a: RpcArrow) => void;
}

export interface RpcArrow {
  kind: 'call' | 'reply';
  xid: number;
  t0: Time;
  t1: Time;
  from: string;
  to: string;
  label: string;
  prog: number;
  proc: number;
  bytes: number;
  lost: boolean;
  failure: string | null;
  event: RpcEvent;
}

/** The xid as the lens shows it: eight hex digits. */
export const xidText = (xid: number) => xid.toString(16).padStart(8, '0');

/** Draw every call and reply among these machines. Returns a function that stops. */
export function traceRpc(hosts: RpcHost[], seq: SequenceTrack, o: TraceRpcOptions): () => void {
  const sent = new Map<string, { e: RpcEvent; drawn: boolean }>();
  const keyOf = (kind: 'call' | 'reply', e: RpcEvent) => (kind === 'call' ? `c/${e.xid}/${e.from.addr}/${e.attempt}` : `r/${e.xid}/${e.to.addr}`);
  const want = (prog: number) => !o.progs || o.progs.includes(prog);
  const offs = hosts.map((h) =>
    h.events.on((e) => {
      if (!want(e.prog)) return;
      if (e.what === 'send call' || e.what === 'retransmit') {
        // the attempt before this one, never received: lost
        if (e.what === 'retransmit') {
          const prev = sent.get(`c/${e.xid}/${e.from.addr}/${e.attempt - 1}`);
          if (prev && !prev.drawn) {
            draw('call', prev.e, prev.e.t + (e.t - prev.e.t) / 2, true);
            prev.drawn = true;
          }
        }
        sent.set(keyOf('call', e), { e, drawn: false });
        return;
      }
      if (e.what === 'send reply') {
        sent.set(keyOf('reply', e), { e, drawn: false });
        return;
      }
      if (e.what === 'receive call') {
        // which attempt this is: the newest sent with this xid from this address
        for (let a = 12; a >= 1; a--) {
          const s = sent.get(`c/${e.xid}/${e.from.addr}/${a}`);
          if (s && !s.drawn) {
            draw('call', s.e, e.t, false);
            s.drawn = true;
            break;
          }
        }
        return;
      }
      if (e.what === 'receive reply') {
        const s = sent.get(`r/${e.xid}/${e.to.addr}`);
        if (s && !s.drawn) {
          // the reply's label comes from the client's side, which knows the call
          draw('reply', { ...s.e, label: e.label, call: e.call ?? s.e.call }, e.t, false);
          s.drawn = true;
        }
      }
    }),
  );
  function draw(kind: 'call' | 'reply', e: RpcEvent, t1: Time, lost: boolean): void {
    const from = o.lane(e.from.addr);
    const to = o.lane(e.to.addr);
    if (!from || !to) return;
    const failure = kind === 'reply' && e.reply ? replyFailure(e.reply, e.call) : null;
    const body = kind === 'call' ? (e.call ? describeCall(e.call) : procName(e.prog, e.proc)) : e.label.replace(/^.*⇠ /, '');
    const label = `${kind === 'call' ? 'CALL' : 'REPLY'} ${xidText(e.xid)} ${kind === 'reply' ? `${procName(e.prog, e.proc).replace(/^\S+ /, '')} ⇠ ` : ''}${body}${e.attempt > 1 && kind === 'call' ? ' (again)' : ''}`;
    const color = lost ? RPC_COLORS.error : kind === 'call' ? (e.attempt > 1 ? RPC_COLORS.retransmit : RPC_COLORS.call) : failure ? RPC_COLORS.error : RPC_COLORS.reply;
    seq.send({ t0: e.t, t1, from, to, label, lost, color, detail: label });
    o.onArrow?.({ kind, xid: e.xid, t0: e.t, t1, from, to, label, prog: e.prog, proc: e.proc, bytes: e.bytes, lost, failure, event: e });
  }
  return () => {
    for (const off of offs) off();
  };
}

/** A datagram's label on the Ethernet, if it carries RPC (for IpNode.describe): 'NFS READ call', 'NFS reply'. */
export function describeRpcDatagram(dg: IpDatagram): { label?: string; color?: string } | null {
  if (dg.protocol !== 17) return null;
  const p = dg.payload as UdpDatagram | { fragment: true } | Uint8Array;
  if (!p || p instanceof Uint8Array || 'fragment' in p) return null;
  const u = p as UdpDatagram;
  if (!u.data || u.data.length < 8) return null;
  try {
    const m = decodeRpc(u.data);
    if (m.kind === 'call') return { label: `${procName(m.call.prog, m.call.proc)} call`, color: RPC_COLORS.call };
    return { label: `RPC reply ${xidText(m.reply.xid)}`, color: RPC_COLORS.reply };
  } catch {
    return null;
  }
}

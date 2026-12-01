/**
 * A mail host: takes letters by SMTP (TCP port 25: systems/net/smtp) and
 * puts each one in the recipient's mailbox, /usr/spool/mail/name, as the
 * Seventh Edition's mail did: a line "From sender date", then the letter.
 *
 * In the bench's lab the file server is the mail host, and the
 * workstations mount its /usr/spool/mail to read their mail. A
 * workstation hands its letters to the mail host rather than writing into
 * the mounted spool itself: the super-user on a workstation is nobody on the
 * server ("the server maps uid 0 to -2", Sun, 1986), so /bin/mail there could
 * not make or change other people's mailboxes.
 *
 * Simplification (named in the Then panel): the far sendmail is not run as
 * a process; the letter goes into the mailbox file at once, and the disk's
 * time for it is not counted.
 */
import { Emitter } from '../../core/emitter';
import { SmtpServer, type Received } from '../net/smtp';
import { ctime } from '../unix/clock';
import type { UnixInet } from '../unix/net/inet';
import type { UnixSystem } from '../unix/system';
import { rfc822Date } from '../windows/programs';

export interface Delivered {
  /** The recipient's name, the mailbox, and the letter as it went in. */
  user: string;
  box: string;
  letter: string;
  received: Received;
  t: number;
}

export interface MailHost {
  server: SmtpServer;
  /** Every letter put in a mailbox here. */
  delivered: Emitter<Delivered>;
  /** Every line of every conversation ('in' from the sender, 'out' to it). */
  lines: Emitter<{ dir: 'in' | 'out'; line: string; t: number }>;
  dispose(): void;
}

export function acceptMail(unix: UnixSystem, inet: UnixInet): MailHost {
  const delivered = new Emitter<Delivered>();
  const lines = new Emitter<{ dir: 'in' | 'out'; line: string; t: number }>();
  const e = unix.edition;
  const sim = unix.sim;
  const server = new SmtpServer(inet.tcp, {
    hostname: () => unix.kernel.hostname,
    users: unix.users.filter((u) => u.uid >= 4).map((u) => u.name),
    date: () => rfc822Date(unix.kernel.unixTime(), e.tz),
    onLine: (dir, line) => lines.emit({ dir, line, t: sim.now }),
    onMessage: (r) => {
      const name = r.rcpt.split('@')[0].toLowerCase();
      const u = unix.users.find((x) => x.name.toLowerCase() === name);
      if (!u) return;
      const box = e.mailbox(u.name, unix.home(u));
      const old = unix.fs.readFile(box) ?? '';
      // a line of the letter that starts "From " would look like the next letter's start: it gets a '>' (as mail delivery did)
      const body = r.data.replace(/^From /gm, '>From ').replace(/\n*$/, '\n');
      const letter = `From ${r.from} ${ctime(unix.kernel.unixTime(), e.tz)}${body}\n`;
      unix.fs.mkdir(box.split('/').slice(0, -1).join('/'), {});
      unix.fs.writeFile(box, old + letter, { mode: 0o600, uid: u.uid, gid: u.gid ?? 1 });
      delivered.emit({ user: u.name, box, letter, received: r, t: sim.now });
    },
  });
  return {
    server,
    delivered,
    lines,
    dispose() {
      server.dispose();
      delivered.clear();
      lines.clear();
    },
  };
}

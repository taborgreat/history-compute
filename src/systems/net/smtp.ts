/**
 * Mail by name: SMTP (Jon Postel, RFC 821, August 1982) over TCP port 25,
 * as sendmail 5.52 (4.3BSD, 1986) spoke it. Built at H8 (a workstation's
 * sendmail looks the host up by name, opens a connection to the address it
 * gets, and hands the letter over; the far sendmail puts it in the
 * mailbox), lifted here for Z, whose VAX hands the lab's mail to the Sun
 * over the lab's Ethernet the same way.
 *
 *   import { SmtpServer, smtpSend, arpaDate } from '../../systems/net/smtp';
 *   new SmtpServer(tcp, { hostname: () => 'HOST', users: ['friend'], date: () => arpaDate(d, h), onMessage: (r) => … });
 *   smtpSend(tcp, addr, { helo, from, to, headers, chars }, (outcome) => …, (dir, line) => …);
 *
 *   S: 220 HOST.EXAMPLE Sendmail 5.52 ready at Tue, 1 Sep 87 14:00:03 PDT
 *   C: HELO WS.LAB.EXAMPLE
 *   S: 250 HOST.EXAMPLE Hello WS.LAB.EXAMPLE, pleased to meet you
 *   C: MAIL FROM:<you@LAB.EXAMPLE>
 *   S: 250 Sender ok
 *   C: RCPT TO:<friend@HOST.EXAMPLE>
 *   S: 250 Recipient ok
 *   C: DATA
 *   S: 354 Enter mail, end with "." on a line by itself
 *   C: (the letter: RFC 822 headers, a blank line, the text; a line starting with "." gets another)
 *   C: .
 *   S: 250 Ok
 *   C: QUIT
 *   S: 221 HOST.EXAMPLE closing connection
 *
 * The replies are sendmail 5.52's own (srvrsmtp.c and collect.c, and the
 * greeting "$j Sendmail $v ready at $b" of its configuration).
 */
import { weekday, type CalendarDate } from '../../core/calendar';
import type { Time } from '../../core/time';
import type { IpAddr, Tcp, TcpConnection } from './tcpip';

export const SMTP_PORT = 25;
export const SENDMAIL_VERSION = '5.52';

/** A finished letter as the far sendmail took it. */
export interface Received {
  from: string;
  rcpt: string;
  /** The whole message as it came (headers and text), lines joined with \n, dots un-stuffed. */
  data: string;
  /** Only the text after the headers. */
  body: string;
  t: Time;
}

/** The far end: listens on port 25 and keeps what it is given. */
export class SmtpServer {
  readonly received: Received[] = [];
  private readonly stop: () => void;

  constructor(
    readonly tcp: Tcp,
    readonly o: {
      hostname: () => string;
      /** Users with a mailbox here. */
      users: string[];
      /** RFC 822 date for the greeting ($b). */
      date: () => string;
      /** The letter has been taken (after the final ".", before "250 Ok" goes back). */
      onMessage: (r: Received) => void;
      /** Every line sent and received, for the Wire lens. */
      onLine?: (dir: 'in' | 'out', line: string) => void;
    },
  ) {
    this.stop = tcp.listen(SMTP_PORT, (c) => this.serve(c));
  }

  private serve(c: TcpConnection): void {
    const o = this.o;
    const host = o.hostname();
    const say = (line: string) => {
      o.onLine?.('out', line);
      c.write(line + '\r\n');
    };
    let buf = '';
    let state: 'command' | 'data' = 'command';
    let from = '';
    let rcpt = '';
    let dataLines: string[] = [];
    const sim = this.tcp.node.net.sim;
    const command = (line: string) => {
      o.onLine?.('in', line);
      const verb = line.slice(0, 4).toUpperCase();
      if (verb === 'HELO') say(`250 ${host} Hello ${line.slice(5).trim()}, pleased to meet you`);
      else if (verb === 'MAIL') {
        from = /<([^>]*)>/.exec(line)?.[1] ?? '';
        say('250 Sender ok');
      } else if (verb === 'RCPT') {
        rcpt = /<([^>]*)>/.exec(line)?.[1] ?? '';
        const user = rcpt.split('@')[0].toLowerCase();
        if (o.users.some((u) => u.toLowerCase() === user)) say('250 Recipient ok');
        else {
          rcpt = '';
          say('550 Addressee unknown');
        }
      } else if (verb === 'DATA') {
        if (!from) say('503 Need MAIL command');
        else if (!rcpt) say('503 Need RCPT (recipient)');
        else {
          state = 'data';
          dataLines = [];
          say('354 Enter mail, end with "." on a line by itself');
        }
      } else if (verb === 'QUIT') {
        say(`221 ${host} closing connection`);
        c.close();
      } else if (verb === 'RSET') {
        from = rcpt = '';
        say('250 Reset state');
      } else if (verb === 'NOOP') say('200 OK');
      else say('500 Command unrecognized');
    };
    const dataLine = (line: string) => {
      if (line === '.') {
        o.onLine?.('in', '.');
        const data = dataLines.join('\n');
        const blank = dataLines.indexOf('');
        const body = blank >= 0 ? dataLines.slice(blank + 1).join('\n') : data;
        const r: Received = { from, rcpt, data, body, t: sim.now };
        this.received.push(r);
        o.onMessage(r);
        state = 'command';
        from = rcpt = '';
        say('250 Ok');
        return;
      }
      o.onLine?.('in', line);
      dataLines.push(line.startsWith('.') ? line.slice(1) : line);
    };
    c.data.on(() => {
      buf += String.fromCharCode(...c.read());
      for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (state === 'data') dataLine(line);
        else command(line);
      }
    });
    c.ended.on(() => c.close());
    c.opened.on(() => say(`220 ${host} Sendmail ${SENDMAIL_VERSION} ready at ${o.date()}`));
  }

  dispose(): void {
    this.stop();
  }
}

export type SmtpOutcome = { ok: true; t: Time } | { ok: false; t: Time; why: string; code?: number };

/** One delivery attempt: connect, the conversation, QUIT. */
export interface SmtpAttempt {
  conn: TcpConnection;
  /** Where the letter's text starts in the bytes this side sends, and where each of its characters ends. */
  textStart: number | null;
  charEnds: number[];
  done: SmtpOutcome | null;
}

/**
 * The sending side: open a connection to `addr` port 25 and give the far
 * sendmail one letter. `cb` hears how it went; `onLine` every line.
 */
export function smtpSend(
  tcp: Tcp,
  addr: IpAddr,
  letter: { helo: string; from: string; to: string; headers: string[]; chars: string[] },
  cb: (r: SmtpOutcome) => void,
  onLine?: (dir: 'in' | 'out', line: string) => void,
): SmtpAttempt {
  const sim = tcp.node.net.sim;
  const conn = tcp.connect(addr, SMTP_PORT);
  const att: SmtpAttempt = { conn, textStart: null, charEnds: [], done: null };
  let written = 0;
  const put = (s: string, show = true) => {
    if (show) for (const l of s.replace(/\r\n$/, '').split('\r\n')) onLine?.('out', l);
    conn.write(s);
    written += s.length;
  };
  const finish = (r: SmtpOutcome) => {
    if (att.done) return;
    att.done = r;
    cb(r);
  };
  let step: 'greeting' | 'helo' | 'mail' | 'rcpt' | 'data' | 'text' | 'quit' | 'done' = 'greeting';
  let buf = '';
  const reply = (line: string) => {
    onLine?.('in', line);
    // a "250-" line continues; the last line of a reply has a space after the code
    if (/^\d{3}-/.test(line)) return;
    const code = Number(line.slice(0, 3));
    const good = code >= 200 && code < 400;
    if (!good) {
      put('QUIT\r\n');
      step = 'quit';
      finish({ ok: false, t: sim.now, why: line, code });
      return;
    }
    switch (step) {
      case 'greeting':
        step = 'helo';
        put(`HELO ${letter.helo}\r\n`);
        break;
      case 'helo':
        step = 'mail';
        put(`MAIL FROM:<${letter.from}>\r\n`);
        break;
      case 'mail':
        step = 'rcpt';
        put(`RCPT TO:<${letter.to}>\r\n`);
        break;
      case 'rcpt':
        step = 'data';
        put('DATA\r\n');
        break;
      case 'data': {
        step = 'text';
        // the letter: headers, a blank line, the text (CR LF line ends; a leading "." doubled), then "."
        let s = letter.headers.map((h) => h + '\r\n').join('') + '\r\n';
        att.textStart = written + s.length;
        let at = att.textStart;
        let lineStart = true;
        for (const ch of letter.chars) {
          let piece: string;
          if (ch === '\n') piece = '\r\n';
          else piece = (lineStart && ch === '.' ? '.' : '') + byteChar(ch);
          lineStart = ch === '\n';
          s += piece;
          at += piece.length;
          att.charEnds.push(at);
        }
        s += (letter.chars.length && letter.chars[letter.chars.length - 1] === '\n' ? '' : '\r\n') + '.\r\n';
        for (const l of s.replace(/\r\n$/, '').split('\r\n')) onLine?.('out', l);
        put(s, false);
        break;
      }
      case 'text':
        step = 'quit';
        put('QUIT\r\n');
        finish({ ok: true, t: sim.now });
        break;
      case 'quit':
        step = 'done';
        conn.close();
        break;
      case 'done':
        break;
    }
  };
  conn.data.on(() => {
    buf += String.fromCharCode(...conn.read());
    for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      reply(line);
    }
  });
  conn.ended.on(() => conn.close());
  conn.closed.on(({ error }) => {
    if (!att.done) finish({ ok: false, t: sim.now, why: error === 'timed out' ? 'Connection timed out' : (error ?? 'connection closed') });
  });
  return att;
}

/** One character as the one byte SMTP carries: ASCII (anything else as '?'; SMTP of 1982 is 7-bit). */
export function byteChar(ch: string): string {
  const c = ch.codePointAt(0) ?? 63;
  return c < 128 && (c >= 32 || c === 9) ? ch : '?';
}

/** RFC 822 date as sendmail wrote it ($b): 'Tue, 1 Sep 87 14:05:03 PDT'. */
export function arpaDate(d: CalendarDate, hoursOfDay: number, zone = 'PDT'): string {
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = weekday(d);
  const s = Math.floor(hoursOfDay * 3600);
  const hh = String(Math.floor(s / 3600) % 24).padStart(2, '0');
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${wd[day]}, ${d.day} ${mo[d.month - 1]} ${String(d.year).slice(-2)} ${hh}:${mm}:${ss} ${zone}`;
}

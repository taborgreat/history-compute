/**
 * I3 · Engelbart's mouse and the 1968 demonstration, headless.
 *
 *   the mouse (src/parts/mouse): two wheels on potentiometers → two voltages
 *   the input-device controller: every 30 ms it reads the A/D converter, the
 *     mouse's buttons and the keyset, and writes them into memory; the mouse's
 *     two numbers go straight to the display generator as the tracking spot's
 *     position ("the bug"), with no work for the CPU (NASA CR-1270)
 *   NLS: structured statements, links in parentheses, a split display: the
 *     message frozen at the top, the scanning frame below a dotted line
 *   commands: typed as the first letters of their words (J L is Jump Link),
 *     then the thing pointed at is selected with the right-hand button
 *
 * A side station: the message is shown (it is statement 1A of the mail file),
 * not carried.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { ms, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { createMouse, type Mouse, MOUSE_SRI_1968 } from '../../parts/mouse';
import { chordPicture, decodeKeyset, encodeKeyset, Keyset } from './keyset';
import { charAt, DISPLAY, type DisplayLine, findStatement, layoutStatements, type Link, linkAt, type NlsFile } from './nls';

/** The controller reads the devices this often (NASA CR-1270: "about 30 milliseconds"). */
export const SAMPLE_INTERVAL: Time = ms(30);
/** Where the mouse sits on the bench table (x, z), m. */
export const MOUSE_HOME: [number, number] = [0.42, 0.22];

export interface Bug {
  x: number;
  y: number;
}

export type CommandState = 'none' | 'jump' | 'jump link' | 'jump return';

export interface Sample {
  t: Time;
  x: number;
  y: number;
}

export interface NlsModel extends StationModel {
  readonly mouse: Mouse;
  readonly keyset: Keyset;
  readonly changed: Emitter<void>;
  /** The tracking spot, display units (1024 × 768), as the display generator was last told. */
  readonly bug: Bug;
  /** The last A/D reading the controller took. */
  readonly reading: Sample;
  /** Readings taken (every 30 ms). */
  readonly samples: number;
  /** What is on the display now. */
  lines(): DisplayLine[];
  readonly command: CommandState;
  /** The command line's words, as NLS spelled them out. */
  readonly feedback: string;
  /** The link the scanning frame shows (after a jump), or null. */
  readonly showing: Link | null;
  /** The jump made, when. */
  readonly followedAt: Time | null;
  /** The bug has been over a link (at a reading). */
  readonly pointedAtLink: boolean;
  /** The command Jump Link has been given. */
  readonly commandGiven: boolean;
  /** The character under the bug ('' for none). */
  underBug(): string;
  /** Type a character, from the keyboard or the keyset. */
  type(ch: string): void;
  /** Escape: command delete. */
  cancel(): void;
  /** The files: the mail with the message, and the notes. */
  readonly files: Record<string, NlsFile>;
}

export function createNls(ctx: ModelContext): NlsModel {
  const { sim, courier, wire, paper } = ctx;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  const mouse = createMouse(sim, MOUSE_SRI_1968, MOUSE_HOME);
  const keyset = new Keyset(sim);
  // later keyset cards: the middle mouse button held while chording gives capitals
  keyset.upper = () => mouse.buttons[1];

  // ---- the files -------------------------------------------------------------------------------------
  const message = () => (courier.message?.text ?? '').replace(/\s+/g, ' ').trim() || '(no message)';
  const files: Record<string, NlsFile> = {
    MAIL: {
      name: 'MAIL',
      statements: [
        { number: '1', text: '(MESSAGE) For your friend, from you' },
        { number: '1A', text: message() },
        { number: '1B', text: 'The way to my house is in my notes: (NOTES, ROUTE)' },
      ],
    },
    NOTES: {
      name: 'NOTES',
      statements: [
        { number: '1', text: '(NOTES) Notes, kept on the shared machine' },
        { number: '2', text: '(ROUTE) The way to my house' },
        { number: '2A', text: 'From the station, walk up the hill to the church.' },
        { number: '2B', text: 'Turn left at the church: the third house, with the blue door.' },
        { number: '3', text: '(LIST) To bring: the map, and a lamp for the walk back.' },
      ],
    },
  };

  // ---- the display ---------------------------------------------------------------------------------------
  let command: CommandState = 'none';
  let feedback = '';
  let showing: Link | null = null;
  let followedAt: Time | null = null;
  let pointedAtLink = false;
  let commandGiven = false;

  const lines = (): DisplayLine[] => {
    files.MAIL.statements[1].text = message();
    const out: DisplayLine[] = [];
    const top = feedback || `MAIL · shared with your friend at SRI${showing ? ` · showing (${showing.file}, ${showing.name})` : ''}`;
    out.push({ row: 0, col: 0, text: top, kind: 'feedback', frame: 'top', spans: [] });
    // the frozen statements: the message
    const upper = layoutStatements(files.MAIL.statements, 2, 9, 'upper');
    out.push(...upper);
    const ruleRow = Math.max(...upper.map((l) => l.row), 2) + 2;
    out.push({ row: ruleRow, col: 0, text: '- '.repeat(DISPLAY.cols / 2).trimEnd(), kind: 'rule', frame: 'upper', spans: [] });
    // the scanning frame
    if (showing) {
      const f = files[showing.file];
      const i = f ? findStatement(f, showing.name) : -1;
      if (f && i >= 0) {
        const head = f.statements[i].number;
        // the statement and what is under it
        const sub = f.statements.slice(i).filter((s, k) => k === 0 || s.number.startsWith(head));
        out.push({ row: ruleRow + 1, col: 0, text: `${f.name}`, kind: 'hint', frame: 'lower', spans: [] });
        out.push(...layoutStatements(sub, ruleRow + 2, DISPLAY.rows - ruleRow - 3, 'lower'));
      } else out.push({ row: ruleRow + 2, col: 5, text: `? no statement ${showing.name} in ${showing.file}`, kind: 'hint', frame: 'lower', spans: [] });
    } else {
      out.push({ row: ruleRow + 2, col: 5, text: 'Below the line: the scanning frame.', kind: 'hint', frame: 'lower', spans: [] });
      out.push({ row: ruleRow + 3, col: 5, text: 'Jump on a link, and what it points to appears here.', kind: 'hint', frame: 'lower', spans: [] });
    }
    return out;
  };

  // ---- the tracking spot ----------------------------------------------------------------------------------
  const maxCode = mouse.codeMax;
  const toBug = (x: number, y: number): Bug => ({
    // the X number places the spot across; the Y number up the screen (the display is 4:3)
    x: (x / maxCode) * (DISPLAY.width - 1),
    y: ((maxCode - y) / maxCode) * (DISPLAY.height - 1),
  });
  const first = mouse.read();
  let reading: Sample = { t: 0, x: first.x, y: first.y };
  let bug = toBug(first.x, first.y);
  let samples = 0;

  // ---- commands --------------------------------------------------------------------------------------------
  const setFeedback = (s: string) => {
    feedback = s;
    changed.emit();
  };
  const type = (ch: string) => {
    const c = ch.toLowerCase();
    if (command === 'none') {
      if (c === 'j') {
        command = 'jump';
        setFeedback('JUMP (to) — L: link, R: return');
      } else setFeedback(`? ${ch.toUpperCase()}: no command on this bench starts with it (J L: Jump Link)`);
      return;
    }
    if (command === 'jump') {
      if (c === 'l') {
        command = 'jump link';
        commandGiven = true;
        setFeedback('JUMP LINK — point the bug at a link and press the right-hand button');
      } else if (c === 'r') {
        command = 'none';
        showing = null;
        setFeedback('');
      } else setFeedback(`JUMP ? — L: link, R: return (not ${ch.toUpperCase()})`);
      return;
    }
    setFeedback(`JUMP LINK — select a link with the right-hand button (or Escape)`);
  };
  const cancel = () => {
    command = 'none';
    setFeedback('');
  };
  const select = () => {
    const hit = linkAt(lines(), bug.x, bug.y);
    if (command !== 'jump link') {
      setFeedback(hit ? 'To follow a link: Jump Link (type J, L), then select it' : 'SELECT: nothing to do (type J L to jump on a link)');
      return;
    }
    if (!hit) {
      setFeedback('JUMP LINK — the bug is not on a link: point at one, then select');
      return;
    }
    showing = hit.span.link;
    followedAt = sim.now;
    command = 'none';
    feedback = '';
    changed.emit();
  };

  // ---- the input-device controller: every 30 ms ------------------------------------------------------------
  wire.span = 3e6;
  const tracks: Record<string, WireTrack> = {
    xv: wire.track({ id: 'x-volts', label: 'X wheel: potentiometer wiper', kind: 'analog', unit: 'V', min: 0, max: 10, interp: 'linear', color: '#ffb347' }),
    xc: wire.track({ id: 'x-code', label: 'X: A/D reading every 30 ms', kind: 'analog', min: 0, max: maxCode, color: '#ffc861' }),
    yv: wire.track({ id: 'y-volts', label: 'Y wheel: potentiometer wiper', kind: 'analog', unit: 'V', min: 0, max: 10, interp: 'linear', color: '#6fd3ff' }),
    yc: wire.track({ id: 'y-code', label: 'Y: A/D reading every 30 ms', kind: 'analog', min: 0, max: maxCode, color: '#9fdcff' }),
    buttons: wire.track({ id: 'buttons', label: 'Mouse buttons', kind: 'digital', high: 'down', low: 'up' }),
    keys: wire.track({ id: 'keyset', label: 'Keyset', kind: 'digital', high: 'keys down', low: 'up', color: '#7ee081' }),
  };
  offs.push(tracks.xv.bind(mouse.xOut), tracks.yv.bind(mouse.yOut));
  tracks.xc.push(first.x);
  tracks.yc.push(first.y);
  tracks.buttons.push(false);
  tracks.keys.push(false);

  paper.define('The controller reads the devices', [
    { key: 'xturns', label: 'X wheel turns', hint: 'from the middle of its potentiometer', predict: false },
    { key: 'yturns', label: 'Y wheel turns', predict: false },
    { key: 'xv', label: 'X volts', hint: 'the wiper: 0 V at one stop, 10 V at the other' },
    { key: 'yv', label: 'Y volts' },
    { key: 'xc', label: 'X A/D', hint: 'the converter’s number, 0–1023' },
    { key: 'yc', label: 'Y A/D' },
    { key: 'bx', label: 'Bug x', hint: 'across the display, 0–1023' },
    { key: 'by', label: 'Bug y', hint: 'down the display, 0–767 (up the table is up the screen)' },
    { key: 'buttons', label: 'Buttons', hint: 'left, middle, right: ▼ down' },
    { key: 'under', label: 'Under the bug', hint: 'the character there, or a link', predict: false },
  ]);

  let lastButtons = mouse.buttons.map(() => false);
  let lastKeysDown = false;
  // "Bits are added ... to indicate when ... a switch has changed state during the sample period":
  // a button pressed and let go between two readings is still seen
  const pressedSince = mouse.buttons.map(() => false);
  mouse.buttonSignals.forEach((sig, i) => offs.push(sig.on((c) => c.value && (pressedSince[i] = true))));
  const sample = () => {
    const r = mouse.read();
    const moved = r.x !== reading.x || r.y !== reading.y;
    reading = { t: sim.now, x: r.x, y: r.y };
    samples++;
    const pressed = pressedSince.map((p, i) => p || (mouse.buttons[i] && !lastButtons[i]));
    pressedSince.fill(false);
    const buttonsChanged = pressed.some((p) => p) || mouse.buttons.some((b, i) => b !== lastButtons[i]);
    if (moved) {
      // formatted as a beam-positioning instruction for the display generator: the spot moves with no help from the CPU
      bug = toBug(r.x, r.y);
      tracks.xc.push(r.x);
      tracks.yc.push(r.y);
      tracks.xc.mark(sim.now, sim.now + SAMPLE_INTERVAL, String(r.x), 0);
      tracks.yc.mark(sim.now, sim.now + SAMPLE_INTERVAL, String(r.y), 0);
    }
    const hit = linkAt(lines(), bug.x, bug.y);
    if (hit) pointedAtLink = true;
    if (buttonsChanged) {
      tracks.buttons.push(mouse.buttons.some((b) => b));
      // the right-hand button, pressed since the last reading: select
      if (pressed[2]) {
        tracks.buttons.mark(sim.now, sim.now + SAMPLE_INTERVAL, 'select', 1);
        select();
      }
      if (pressed[0]) {
        tracks.buttons.mark(sim.now, sim.now + SAMPLE_INTERVAL, 'command delete', 1);
        cancel();
      }
      lastButtons = [...mouse.buttons];
    }
    const keysDown = keyset.down.some((d) => d);
    if (keysDown !== lastKeysDown) {
      tracks.keys.push(keysDown);
      lastKeysDown = keysDown;
    }
    if (moved || buttonsChanged)
      paper.row({
        xturns: +mouse.turns(0).toFixed(3),
        yturns: +mouse.turns(1).toFixed(3),
        xv: +mouse.voltage(0).toFixed(3),
        yv: +mouse.voltage(1).toFixed(3),
        xc: r.x,
        yc: r.y,
        bx: Math.round(bug.x),
        by: Math.round(bug.y),
        buttons: mouse.buttons.map((b) => (b ? '▼' : '▲')).join(''),
        under: hit ? `link (${hit.span.link.file}, ${hit.span.link.name})` : charAt(lines(), bug.x, bug.y).trim() ? `“${charAt(lines(), bug.x, bug.y)}”` : '',
      });
    if (moved || buttonsChanged) changed.emit();
  };
  offs.push(sim.every(SAMPLE_INTERVAL, sample, 'the controller reads the mouse, its buttons and the keyset'));

  // chords from the keyset are typed like keys
  offs.push(
    keyset.chord.on((e) => {
      tracks.keys.mark(e.t, e.t + SAMPLE_INTERVAL, `${chordPicture(e.chord)} ${e.letter ?? '·'}`, 1);
      if (e.letter) type(e.upper ? e.letter.toUpperCase() : e.letter);
    }),
    keyset.changed.on(() => changed.emit()),
    mouse.changed.on(() => changed.emit()),
  );

  // ---- the adapter (a side station: it shows the message, it does not carry it) ----------------------------
  const does: Record<Step, Doer> = {
    write: 'none',
    encode: 'machine', // keys and chords into the machine's characters
    send: 'none',
    carry: 'none',
    route: 'none',
    hold: 'machine', // the structured file on the SDS 940's disk
    deliver: 'none',
    decode: 'machine', // the display generator draws the characters
    understand: 'person', // your friend, on the shared screen at SRI
    reply: 'none',
  };
  const adapter: StationAdapter = {
    does,
    code: 'NLS text; letters on the keyset as five-key chords (binary 1–26)',
    encode: encodeKeyset,
    decode: decodeKeyset,
  };

  const state = (): Record<string, unknown> => ({
    'X wheel': `${mouse.turns(0).toFixed(2)} turns`,
    'Y wheel': `${mouse.turns(1).toFixed(2)} turns`,
    'A/D reading': `${reading.x}, ${reading.y}`,
    bug: `${Math.round(bug.x)}, ${Math.round(bug.y)}`,
    'readings taken': samples,
    command,
    showing: showing ? `(${showing.file}, ${showing.name})` : 'the message only',
  });

  return {
    mouse,
    keyset,
    changed,
    adapter,
    get bug() {
      return bug;
    },
    get reading() {
      return reading;
    },
    get samples() {
      return samples;
    },
    lines,
    get command() {
      return command;
    },
    get feedback() {
      return feedback;
    },
    get showing() {
      return showing;
    },
    get followedAt() {
      return followedAt;
    },
    get pointedAtLink() {
      return pointedAtLink;
    },
    get commandGiven() {
      return commandGiven;
    },
    underBug: () => charAt(lines(), bug.x, bug.y),
    type,
    cancel,
    files,
    state,
    dispose() {
      for (const off of offs) off();
      mouse.dispose();
      changed.clear();
    },
  };
}

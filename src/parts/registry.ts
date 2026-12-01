/**
 * Every part in the library, by its one id. Owned by the lead; building agents
 * ADD entries for parts born at their stations (never edit someone else's).
 *
 * The carried parts are spec 1.3, verbatim: born at one Bench, the same object
 * when they show up again.
 */
import type { PartSpec } from '../contracts/part';

export const PARTS: PartSpec[] = [
  // --- carried parts (spec 1.3) ------------------------------------------
  {
    id: 'relay',
    name: 'Relay',
    bornAt: 'a2',
    showsUpAt: ['b3', 'd2', 'd3', 'd4'],
    carried: true,
    rule: 'A small electromagnet with a light iron armature on a lever. When the current in its coil rises above the pull-in level, the armature is pulled to its front stop in a few milliseconds, and its contacts work a second, separate circuit with its own battery: front contacts close, back contacts open. It lets go only when the current falls below a lower drop-out level, and a spring pulls it back. The current in a coil rises and falls gradually, so a pulse too short never pulls it in. Born as the repeater for long telegraph lines; later the switch logic machines were built from.',
  },
  {
    id: 'punched-card',
    name: 'Punched card',
    bornAt: 'c1',
    showsUpAt: ['c3', 'c4', 'f3'],
    carried: true,
    rule: 'A stiff card with holes in fixed positions. A hole lets a needle, pin or brush through; no hole stops it. The pattern of holes is the data or the instruction.',
  },
  {
    id: 'paper-tape',
    name: 'Paper tape',
    bornAt: 'a5',
    showsUpAt: ['d6', 'a7', 'f1'],
    carried: true,
    rule: 'A strip of paper with one row of holes per character, across the tape, beside a row of small sprocket holes that pull it along. A hole is a mark (1); no hole is a space (0). Five holes across for teleprinter code, eight for ASCII.',
  },
  {
    id: 'five-unit-code',
    name: '5-unit code',
    bornAt: 'a4',
    showsUpAt: ['a5', 'd6'],
    carried: true,
    rule: 'Every character is the same length: five on/off units, so 32 patterns. A shift pattern switches between letters and figures. Fixed length is what let machines send and receive without a person decoding.',
  },
  {
    id: 'start-stop',
    name: 'Start and stop bits',
    bornAt: 'a5',
    showsUpAt: ['a7', 'h5'],
    carried: true,
    rule: 'The line rests at mark. A start unit (space) wakes the receiver, which samples each unit in the middle of its slot, and a stop unit (mark) ends the character. The receiver only has to keep time for one character, so small speed differences don\'t matter.',
  },
  {
    id: 'teletype-33',
    name: 'Teletype Model 33',
    bornAt: 'a7',
    showsUpAt: ['g3', 'g5'],
    carried: true,
    rule: 'An ASCII teleprinter: 110 baud, 11 units a character, 10 characters a second, capitals only. It prints what comes back down the line, so with echo off your own typing doesn\'t print. The ASR model adds an 8-hole tape punch and reader.',
  },
  {
    id: 'dial-pulses',
    name: 'Dial pulses',
    bornAt: 'b3',
    showsUpAt: ['h5'],
    carried: true,
    rule: 'A spring returns the rotary dial at a governed speed, breaking the line current once per number: one break for 1, ten for 0, about ten breaks a second. A longer pause separates digits.',
  },
  {
    id: 'flip-flop',
    name: 'Flip-flop',
    bornAt: 'd5',
    showsUpAt: ['e2'],
    carried: true,
    rule: 'Two switching elements wired so each holds the other off. One is on and one is off: that is one stored bit, held for as long as there is power. A pulse on an input flips it.',
  },
  {
    id: 'magnetic-recording',
    name: 'Magnetic recording',
    bornAt: 'e2',
    showsUpAt: ['e4', 'z'],
    carried: true,
    rule: 'A bit is the direction a small patch of a magnetic surface is magnetized. A write head sets it as the surface moves past; a read head senses the change. You wait for the patch to come around under the head.',
  },
  {
    id: 'keyboard-qwerty',
    name: 'The keyboard (QWERTY)',
    bornAt: 'a3b',
    showsUpAt: ['a5', 'a7', 'i1', 'i4', 'n'],
    carried: true,
    rule: 'One key per character in the Sholes and Glidden layout. Shift selects the other character on each key. Return is two motions: the carriage back to the margin (carriage return) and the paper up one line (line feed).',
  },
  {
    id: 'glyphs',
    name: 'Fonts (glyphs)',
    bornAt: 'i1',
    showsUpAt: ['i4', 'i6', 'n'],
    carried: true,
    rule: 'A character code picks a picture of the letter: a fixed grid of dots in a ROM, a bitmap at one size, or an outline of curves filled at any size.',
  },
  {
    id: 'byte',
    name: 'The byte',
    bornAt: 'f4',
    showsUpAt: ['j1', 'h4'],
    carried: true,
    rule: 'Eight bits, the unit of memory addresses since System/360. Each byte has its own address; a word is several bytes in a row.',
  },
  {
    id: 'message',
    name: 'The message',
    bornAt: 'm1',
    showsUpAt: [],
    carried: true,
    rule: 'One message from one person to another, and the reply, moving through ten steps: write, encode, send, carry, route, hold, deliver, decode, understand, reply. Each machine changes which steps a machine does and which a person does.',
  },

  // --- basic parts (spec 2.3), not carried between stations ----------------
  {
    id: 'battery',
    name: 'Battery',
    bornAt: 'a2',
    showsUpAt: [],
    carried: false,
    rule: 'Cells in series push current around a closed circuit. Each cell adds its voltage (a Grove cell about 1.96 V) and its own internal resistance, so the more current flows, the more of the voltage is lost inside the battery.',
  },
  {
    id: 'key',
    name: 'Telegraph key',
    bornAt: 'a2',
    showsUpAt: [],
    carried: false,
    rule: 'A spring-loaded lever. Pressing it closes its front contact (and opens a back contact, if it has one); letting go opens it again. How long it is held down is the signal: a short press is a dot, a longer one a dash.',
  },
  {
    id: 'wire',
    name: 'Line wire',
    bornAt: 'a2',
    showsUpAt: [],
    carried: false,
    rule: 'A long wire has resistance that grows with every mile (No. 9 iron wire, about 18 Ω a mile), so the longer the line, the weaker the current that arrives. One wire is enough: each end is joined to a plate in damp ground, and the earth carries the current back.',
  },
  {
    id: 'sounder',
    name: 'Sounder',
    bornAt: 'a2',
    showsUpAt: [],
    carried: false,
    rule: 'An electromagnet pulls a heavy brass lever down against a stop with a click while current flows; a spring lifts it against the upper stop with a clack when the current stops. The operator hears the time between click and clack: short is a dot, long a dash.',
  },
  {
    id: 'register',
    name: 'Morse register',
    bornAt: 'a2',
    showsUpAt: [],
    carried: false,
    rule: 'Clockwork draws a paper strip past three steel points on a lever. While current flows, an electromagnet pulls the lever and the points press the paper into grooves in a roller, embossing a raised line: short for a dot, long for a dash. The strip keeps the message, to be read by eye.',
  },
  {
    id: 'lamp',
    name: 'Lamp',
    bornAt: 'd2',
    showsUpAt: [],
    carried: false,
    rule: 'A filament glows when enough current flows through it. Brightness follows the power: current squared times resistance.',
  },
  {
    id: 'switch',
    name: 'Switch',
    bornAt: 'd2',
    showsUpAt: [],
    carried: false,
    rule: 'Two contacts that are either touching (closed: current can flow) or apart (open).',
  },
];

/*
 * Parts that aren't listed above register themselves: a part folder may hold a
 * `spec.ts` exporting `spec: PartSpec` (or an array). Agents add parts that way,
 * so no two agents ever edit this file at once. Entries above win on a clash.
 */
const collected = import.meta.glob<{ spec: PartSpec | PartSpec[] }>('./*/spec.ts', { eager: true });
for (const mod of Object.values(collected)) {
  for (const p of Array.isArray(mod.spec) ? mod.spec : [mod.spec]) if (p && !PARTS.some((q) => q.id === p.id)) PARTS.push(p);
}

const byId = new Map(PARTS.map((p) => [p.id, p]));

export function partSpec(id: string): PartSpec | undefined {
  return byId.get(id);
}

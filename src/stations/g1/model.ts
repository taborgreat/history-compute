/**
 * G1 · SAGE (from 1958): a situation display console at a direction center,
 * on the descendant of MIT's Whirlwind, the AN/FSQ-7.
 *
 *  - A long-range radar on Cape Cod sweeps once every 12 s (5 rpm). As the
 *    beam passes each aircraft, its range (¼ mile) and azimuth (1/4,096 of a
 *    turn) go to the direction center as a digital message over a telephone
 *    line at 1,300 bits a second.
 *  - Every 2.5 s the display system rewrites the whole picture from the
 *    computer's display drums, one message after another: the coastline, the
 *    radar blips of the last seven scans (the newest bright), the tracks (a
 *    bright locator dot, a number, a heading line).
 *  - The light gun (src/parts/light-pen): pull the trigger and it waits for
 *    the next bright spot drawn under it. Its photocell's pulse comes while the
 *    display is drawing that spot, and the display system knows which message
 *    it was drawing at that instant: the pick is decided by TIME. The program
 *    takes the entry from the manual-input drum at its next subframe (5 s).
 *  - The message: your friend is on the identification desk. Your message
 *    rides as the remarks of your flight plan, sent by teletype from the Air
 *    Movement Identification Service; when your friend designates your
 *    aircraft with the light gun, the computer pairs the new track with your
 *    flight plan and shows it on the digital display.
 */
import { decodeIta2, encodeIta2, ita2Decoder } from '../../codes/ita2';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { serialLink, FORMATS, charTime } from '../../core/serial';
import { boolSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { CrtFace } from '../../parts/crt/model';
import { LIGHT_GUN_SAGE, LightPen } from '../../parts/light-pen';
import { charDots } from './charactron';
import { coastRuns, RADAR, RANGE_NMI, toFace } from './geo';

/** The whole picture is rewritten every 2½ seconds (Everett, Zraket and Benington, 1957). */
export const DISPLAY_CYCLE: Time = sec(2.5);
/** The search radar turns at 5 rpm: one scan every 12 s. */
export const SCAN: Time = sec(12);
/** Radar data on the telephone line: 1,300 bits a second. */
export const LINE_BPS = 1300;
/** The program takes in manual inputs once a subframe: about every 5 s. */
export const SUBFRAME: Time = sec(5);
/** Blips of the last seven scans are drawn, oldest to newest. */
export const TRAIL = 7;
/** Intensities: the newest blips and the track locator dots bright; everything else normal. */
export const BRIGHT = 1;
export const NORMAL = 0.45;

export type ItemKind = 'map' | 'blip' | 'locator' | 'label' | 'vector';

export interface DisplayItem {
  /** Place in this cycle's drawing order, from 1. */
  n: number;
  cycle: number;
  kind: ItemKind;
  /** When it is drawn: offset into the 2.5 s cycle. */
  at: Time;
  /** The spots the beam strikes for it, all at once, in face units. */
  pts: { x: number; y: number }[];
  bright: boolean;
  aircraft?: number;
  track?: number;
  /** Blips: scans old (0 = the newest). */
  age?: number;
  text: string;
}

export interface Report {
  t: Time;
  scan: number;
  /** Range in quarter miles and azimuth in 4,096ths of a turn, as they went down the line. */
  rangeQ: number;
  azQ: number;
  /** Where the computer puts it (sector miles), from the quantized range and azimuth. */
  x: number;
  y: number;
}

export interface Aircraft {
  id: number;
  name: string;
  /** Position at t0 (sector miles) and velocity (miles per second). */
  x0: number;
  y0: number;
  t0: Time;
  vx: number;
  vy: number;
  alt: number;
  friend: boolean;
  /** Reports the direction center has received, oldest first. */
  reports: Report[];
  gone: boolean;
}

export interface Track {
  number: number;
  aircraft: number;
  status: 'friendly' | 'unknown';
  /** The flight plan paired with it. */
  plan: boolean;
  /** Last position (sector miles) and velocity (miles per second) from the reports. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  since: Time;
  /** How it started: 'crosstold' from the next sector, or 'designated' with the light gun. */
  origin: 'crosstold' | 'designated';
}

export interface Pick {
  pulledAt: Time;
  firedAt: Time | null;
  /** The message the display was drawing when the pulse came. */
  item: DisplayItem | null;
  processedAt: Time | null;
  result: string;
}

export interface FlightPlan {
  /** What the AMIS teletype is sending (header and remarks). */
  header: string;
  remarks: string;
  /** What has arrived at the direction center, decoded. */
  received: string;
  status: 'none' | 'arriving' | 'filed';
  /** Paired with this track. */
  track: number | null;
  /** The remarks, as they will read on the digital display. */
  remarksReceived: string;
}

export interface G1Model extends StationModel {
  readonly face: CrtFace;
  readonly gun: LightPen<DisplayItem>;
  readonly aircraft: Aircraft[];
  readonly tracks: Track[];
  readonly changed: Emitter<void>;
  /** The display: this cycle's messages, and the one being drawn now. */
  readonly display: { cycle: number; start: Time; items: DisplayItem[]; current: DisplayItem | null };
  /** Antenna azimuth now, degrees clockwise from north. */
  antenna(): number;
  /** Hold the gun against the face at (x, y), face units; null takes it away. */
  aimGun(x: number | null, y?: number): void;
  /** Pull the trigger: the gun waits for the next bright spot drawn under it. */
  pullTrigger(): void;
  readonly picks: Pick[];
  /** The digital display's lines. */
  readonly dd: { lines: string[]; at: Time };
  readonly plan: FlightPlan;
  /** The AMIS teletype sends your flight plan, its remarks your message (up to maxChars of it). */
  sendFlightPlan(maxChars?: number): void;
  /** Your friend's aircraft. */
  friend(): Aircraft | null;
  /** Where an aircraft is now (sector miles). */
  position(a: Aircraft, t?: Time): { x: number; y: number };
  /** Its newest blip on the face, or null. */
  newestBlip(a: Aircraft): { x: number; y: number } | null;
  /** Is it still inside the display? */
  onScreen(a: Aircraft, t?: Time): boolean;
  /** When it will leave the display (sim time), or null. */
  leavesAt(a: Aircraft): Time | null;
  /** The radar's telephone line (for the Wire lens and the view). */
  readonly radarLine: { busyUntil: Time; sent: number };
  /** The console's category switches (from the next cycle). */
  readonly categories: { map: boolean; radar: boolean; tracks: boolean };
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written in the Reading
  encode: 'machine', // the AMIS teleprinter turns the flight plan's keys into five-unit code
  send: 'machine', // start-stop on the teletype line
  carry: 'machine', // a leased line to the direction center
  route: 'machine', // the computer pairs the flight plan with the track
  hold: 'machine', // the flight plan on the computer's drum
  deliver: 'person', // your friend designates your aircraft with the light gun
  decode: 'machine', // the digital display writes the remarks in characters
  understand: 'person', // your friend reads them
  reply: 'none',
};

const AMIS_CODE = 'ITA2 (US Teletype) on the AMIS teletype line';

function quantize(dx: number, dy: number): { rangeQ: number; azQ: number; x: number; y: number } {
  const range = Math.hypot(dx, dy);
  let az = Math.atan2(dx, dy); // clockwise from north
  if (az < 0) az += 2 * Math.PI;
  const rangeQ = Math.min(1023, Math.round(range * 4));
  const azQ = Math.round((az / (2 * Math.PI)) * 4096) % 4096;
  const r = rangeQ / 4;
  const a = (azQ / 4096) * 2 * Math.PI;
  return { rangeQ, azQ, x: RADAR.x + r * Math.sin(a), y: RADAR.y + r * Math.cos(a) };
}

export function createG1(ctx: ModelContext): G1Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1959, month: 3, day: 12 };
  sim.clockStart = 23;
  const changed = new Emitter<void>();
  // P14: a purple flash, then an orange glow that lasts (the SD tube's phosphor)
  const face = new CrtFace(sim, { mode: 'points', persistenceUs: sec(2.2), maxPoints: 2600 });
  const gun = new LightPen<DisplayItem>(sim, { ...LIGHT_GUN_SAGE, aperture: 0.04 });
  const rng = sim.rng;

  // --- the air: aircraft crossing the sector ---------------------------------------------------------
  const aircraft: Aircraft[] = [];
  const tracks: Track[] = [];
  let nextId = 1;
  let nextTrack = 31;
  const add = (o: Omit<Aircraft, 'id' | 'reports' | 'gone' | 't0'> & { t0?: Time }): Aircraft => {
    const a: Aircraft = { id: nextId++, reports: [], gone: false, t0: o.t0 ?? sim.now, ...o };
    aircraft.push(a);
    return a;
  };
  const position = (a: Aircraft, t: Time = sim.now) => ({ x: a.x0 + a.vx * ((t - a.t0) / 1e6), y: a.y0 + a.vy * ((t - a.t0) / 1e6) });
  const onScreen = (a: Aircraft, t: Time = sim.now) => {
    const p = position(a, t);
    return Math.hypot(p.x, p.y) <= RANGE_NMI * 1.04;
  };
  const leavesAt = (a: Aircraft): Time | null => {
    const p = position(a);
    const sp = Math.hypot(a.vx, a.vy);
    if (!sp) return null;
    const dx = a.vx / sp;
    const dy = a.vy / sp;
    const b = p.x * dx + p.y * dy;
    const c = p.x * p.x + p.y * p.y - (RANGE_NMI * 1.04) ** 2;
    const s = -b + Math.sqrt(Math.max(0, b * b - c));
    return sim.now + (s / sp) * 1e6;
  };
  // the traffic already crossing, each already a track (crosstold from the next sector)
  const kn = (knots: number) => knots / 3600;
  const traffic = (x: number, y: number, headingDeg: number, knots: number, alt: number, name: string) => {
    const h = (headingDeg * Math.PI) / 180;
    return add({ name, x0: x, y0: y, vx: kn(knots) * Math.sin(h), vy: kn(knots) * Math.cos(h), alt, friend: false });
  };
  const startTraffic = () => {
    traffic(-45, 30, 75, 280, 9000, 'an airliner out of Boston');
    traffic(30, -55, 330, 240, 6000, 'a Navy patrol aircraft');
    traffic(-70, -20, 60, 320, 14000, 'an airliner bound for Europe');
    traffic(55, 25, 250, 420, 31000, 'an interceptor on a training flight');
  };
  startTraffic();
  const friendPath = () => {
    // your aircraft: just into radar cover in the north-east, crossing a corner of the display (about 11 minutes)
    const h = (150 * Math.PI) / 180;
    return add({ name: 'your aircraft (flight plan 7)', x0: 64, y0: 70, vx: kn(400) * Math.sin(h), vy: kn(400) * Math.cos(h), alt: 8000, friend: true });
  };
  // the flight plan, by teletype from the Air Movement Identification Service (filled in below)
  const plan: FlightPlan = { header: 'FP7 BOS IDL 8000 RMKS ', remarks: '', received: '', status: 'none', track: null, remarksReceived: '' };
  let friendAircraft = friendPath();
  // seven scans of history before the bench opens, so every trail is there from the start
  const radarAzAt = (t: Time) => (((t % SCAN) + SCAN) % SCAN) / SCAN * 360;
  for (const a of aircraft) {
    for (let k = TRAIL; k >= 1; k--) {
      const tScan = -k * SCAN;
      const p = position(a, tScan);
      const q = quantize(p.x - RADAR.x, p.y - RADAR.y);
      const azDeg = (q.azQ / 4096) * 360;
      a.reports.push({ t: tScan + (azDeg / 360) * SCAN, scan: -k, ...q });
    }
  }
  for (const a of aircraft) if (!a.friend) newTrack(a, 'crosstold');

  function newTrack(a: Aircraft, origin: Track['origin']): Track {
    const last = a.reports[a.reports.length - 1];
    const prev = a.reports[a.reports.length - 2];
    const dt = last && prev ? (last.t - prev.t) / 1e6 : 1;
    const t: Track = {
      number: origin === 'crosstold' ? 10 + Math.floor(rng.next() * 20) : nextTrack++,
      aircraft: a.id,
      status: a.friend ? 'unknown' : 'friendly',
      plan: false,
      x: last?.x ?? a.x0,
      y: last?.y ?? a.y0,
      vx: last && prev ? (last.x - prev.x) / dt : a.vx,
      vy: last && prev ? (last.y - prev.y) / dt : a.vy,
      since: sim.now,
      origin,
    };
    if (origin === 'crosstold') while (tracks.some((x) => x.number === t.number)) t.number++;
    tracks.push(t);
    return t;
  }

  // --- the Wire lens ---------------------------------------------------------------------------------
  wire.span = sec(3);
  const radarSig = boolSignal(sim, 'radar line');
  const tRadar = wire.track({ id: 'radar', label: 'Radar → direction center (telephone line, 1,300 bits/s)', kind: 'digital', high: '1', low: '0' });
  tRadar.bind(radarSig);
  const tty = serialLink(sim, FORMATS.teleprinter60wpm, 'AMIS teletype line');
  const tTty = wire.track({ id: 'tty', label: 'AMIS teletype → direction center (ITA2, 45.45 baud)', kind: 'digital', high: 'mark', low: 'space' });
  tTty.bind(tty.line);
  const tSd = wire.track({ id: 'sd', label: 'Situation display: bright messages drawn', kind: 'digital', high: 'bright', low: '' });
  const tGun = wire.track({ id: 'gun', label: 'Light gun photocell', kind: 'digital', high: 'pulse', low: '' });
  tGun.bind(gun.photocell);
  const tTrig = wire.track({ id: 'trigger', label: 'Light gun armed (trigger pulled)', kind: 'digital', high: 'armed', low: '' });
  tSd.push(0, 0);
  tTrig.push(0, 0);
  gun.triggered.on(({ t, armed }) => tTrig.push(armed ? 1 : 0, t));

  // --- the radar: reports as the beam passes, sent down the telephone line ------------------------------------
  const radarLine = { busyUntil: 0, sent: 0 };
  const bitUs = 1e6 / LINE_BPS;
  const sendReport = (r: Report, a: Aircraft) => {
    const bits = [1, ...Array.from({ length: 10 }, (_, i) => (r.rangeQ >> (9 - i)) & 1), ...Array.from({ length: 12 }, (_, i) => (r.azQ >> (11 - i)) & 1)];
    bits.push(bits.reduce((s, b) => s + b, 0) % 2);
    const start = Math.max(sim.now, radarLine.busyUntil);
    const end = start + bits.length * bitUs;
    radarLine.busyUntil = end;
    bits.forEach((b, i) => {
      sim.at(start + i * bitUs, () => radarSig.set(b === 1), 'radar line bit');
      tRadar.mark(start + i * bitUs, start + (i + 1) * bitUs, String(b), 0);
    });
    sim.at(end, () => radarSig.set(false), 'radar message ends');
    tRadar.mark(start, end, `range ${(r.rangeQ / 4).toFixed(2)} mi, azimuth ${((r.azQ / 4096) * 360).toFixed(1)}°`, 1);
    // the direction center has it when the last bit is in
    sim.at(end, () => {
      a.reports.push(r);
      while (a.reports.length > TRAIL) a.reports.shift();
      radarLine.sent++;
      const tr = tracks.find((t) => t.aircraft === a.id);
      if (tr) {
        const prev = a.reports[a.reports.length - 2];
        const dt = prev ? (r.t - prev.t) / 1e6 : 0;
        if (dt > 0) {
          tr.vx = (r.x - prev.x) / dt;
          tr.vy = (r.y - prev.y) / dt;
        }
        tr.x = r.x;
        tr.y = r.y;
      }
      changed.emit();
    }, 'a radar report arrives');
  };
  // the sweep, sector by sector: each aircraft is reported as the beam crosses it
  const SECTORS = 64;
  let scanNo = 0;
  const sweep = (k: number) => {
    const t0 = sim.now;
    const a0 = (k / SECTORS) * 360;
    const a1 = ((k + 1) / SECTORS) * 360;
    if (k === 0) scanNo++;
    for (const a of aircraft) {
      if (a.gone) continue;
      const p = position(a, t0);
      let az = (Math.atan2(p.x - RADAR.x, p.y - RADAR.y) * 180) / Math.PI;
      if (az < 0) az += 360;
      if (az < a0 || az >= a1) continue;
      const t = t0 + ((az - a0) / 360) * SCAN;
      const sc = scanNo;
      sim.at(t, () => {
        if (a.gone) return;
        const q = quantize(position(a).x - RADAR.x, position(a).y - RADAR.y);
        if (q.rangeQ >= 1023) return; // beyond the radar's reach
        sendReport({ t: sim.now, scan: sc, ...q }, a);
      }, 'the radar beam passes an aircraft');
    }
    sim.at(t0 + SCAN / SECTORS, () => sweep((k + 1) % SECTORS), 'the antenna turns');
  };
  // start the sweep where the history left off
  sim.at(0, () => sweep(0));

  // traffic comes and goes: aircraft that leave are replaced, crosstold as tracks
  const offAir = () => {
    for (const a of aircraft) {
      if (a.gone || onScreen(a)) continue;
      a.gone = true;
      const i = tracks.findIndex((t) => t.aircraft === a.id);
      if (i >= 0) tracks.splice(i, 1);
      if (!a.friend) {
        const ang = rng.next() * Math.PI * 2;
        const hdg = ((ang * 180) / Math.PI + 180 + (rng.next() - 0.5) * 60 + 360) % 360;
        const n = traffic(Math.sin(ang) * RANGE_NMI, Math.cos(ang) * RANGE_NMI, hdg, 220 + Math.floor(rng.next() * 200), 4000 + Math.floor(rng.next() * 30) * 1000, 'an aircraft crosstold from the next sector');
        newTrack(n, 'crosstold');
      }
    }
  };
  sim.every(sec(4), offAir, 'traffic comes and goes');

  // --- the display: every 2.5 s, the whole picture, one message after another ------------------------------
  const coast = coastRuns().map((run) => run.map((p) => toFace(p)));
  const display = { cycle: 0, start: 0, items: [] as DisplayItem[], current: null as DisplayItem | null };
  /** The console's category switches: which kinds of message this console shows (from the next cycle). */
  const categories = { map: true, radar: true, tracks: true };
  const WINDOWS: Record<'map' | 'radar' | 'tracks', [number, number]> = { map: [0.04, 0.3], radar: [0.34, 0.66], tracks: [0.7, 0.96] };
  paper.define('The light gun: one row per bright message the display draws', [
    { key: 'cycle', label: 'cycle', hint: 'Which 2.5 s rewrite of the picture', predict: false },
    { key: 'at', label: 'ms in', hint: 'When in the cycle the beam draws it', predict: false },
    { key: 'item', label: 'message', predict: false },
    { key: 'x', label: 'x', predict: false },
    { key: 'y', label: 'y', predict: false },
    { key: 'under', label: 'under the gun?', hint: 'Is the spot inside the patch the gun’s photocell sees?' },
    { key: 'cell', label: 'photocell', hint: 'Does the photocell fire? (only if the trigger is pulled and it sees a bright spot)' },
    { key: 'got', label: 'the computer records', hint: 'What the display was drawing when the pulse came' },
  ]);
  const buildCycle = () => {
    const items: DisplayItem[] = [];
    const n = display.cycle;
    const spread = (list: Omit<DisplayItem, 'n' | 'cycle' | 'at'>[], [w0, w1]: [number, number]) => {
      list.forEach((it, i) => items.push({ ...it, n: 0, cycle: n, at: DISPLAY_CYCLE * (w0 + ((w1 - w0) * (i + 0.5)) / Math.max(1, list.length)) }));
    };
    if (categories.map)
      spread(
        coast.map((pts, i) => ({ kind: 'map' as const, pts, bright: false, text: `coastline ${i + 1}` })),
        WINDOWS.map,
      );
    const blips: Omit<DisplayItem, 'n' | 'cycle' | 'at'>[] = [];
    for (const a of aircraft) {
      if (a.gone) continue;
      const rs = a.reports;
      rs.forEach((r, i) => {
        const age = rs.length - 1 - i;
        const fresh = age === 0 && sim.now - r.t <= SCAN * 1.05;
        const tr = tracks.find((t) => t.aircraft === a.id);
        blips.push({ kind: 'blip', pts: [toFace(r)], bright: fresh, aircraft: a.id, track: tr?.number, age, text: `blip, ${age === 0 ? 'newest' : `${age} scan${age > 1 ? 's' : ''} old`}${tr ? `, track ${tr.number}` : ', no track'}` });
      });
    }
    if (categories.radar) spread(blips, WINDOWS.radar);
    const trk: Omit<DisplayItem, 'n' | 'cycle' | 'at'>[] = [];
    for (const t of tracks) {
      const p = toFace(t);
      trk.push({ kind: 'locator', pts: [p], bright: true, aircraft: t.aircraft, track: t.number, text: `track ${t.number}: locator dot` });
      trk.push({ kind: 'label', pts: charDots(String(t.number), p.x + 0.02, p.y + 0.015), bright: false, aircraft: t.aircraft, track: t.number, text: `track ${t.number}: its number` });
      const sp = Math.hypot(t.vx, t.vy);
      if (sp > 0) {
        // the heading line: where it will be in two minutes
        const end = toFace({ x: t.x + t.vx * 120, y: t.y + t.vy * 120 });
        const pts = Array.from({ length: 6 }, (_, k) => ({ x: p.x + ((end.x - p.x) * (k + 1)) / 6, y: p.y + ((end.y - p.y) * (k + 1)) / 6 }));
        trk.push({ kind: 'vector', pts, bright: false, aircraft: t.aircraft, track: t.number, text: `track ${t.number}: heading line` });
      }
    }
    if (categories.tracks) spread(trk, WINDOWS.tracks);
    items.forEach((it, i) => (it.n = i + 1));
    return items;
  };
  const drawItem = (it: DisplayItem) => {
    display.current = it;
    const level = it.bright ? BRIGHT : NORMAL;
    for (const p of it.pts) face.plot(p.x, p.y, level);
    if (it.bright) {
      tSd.push(1);
      tSd.push(0, sim.now + ms(4));
      tSd.mark(sim.now, sim.now + ms(4), it.kind === 'blip' ? `blip${it.track ? ' ' + it.track : ''}` : `track ${it.track}`, 1);
      const p = it.pts[0];
      const under = gun.sees(p.x, p.y);
      paper.row({
        cycle: it.cycle,
        at: Math.round((sim.now - display.start) / 1000),
        item: it.text,
        x: +p.x.toFixed(3),
        y: +p.y.toFixed(3),
        under: under ? 'yes' : 'no',
        cell: under && gun.armed ? 'pulse' : '—',
        got: under && gun.armed ? (it.track ? `track ${it.track}` : `a blip with no track (aircraft ${it.aircraft})`) : '',
      });
    }
  };
  const startCycle = () => {
    display.start = sim.now;
    display.items = buildCycle();
    for (const it of display.items) sim.at(display.start + it.at, () => drawItem(it), `display: ${it.text}`);
    sim.at(display.start + DISPLAY_CYCLE, () => {
      display.cycle++;
      display.current = null;
      startCycle();
    }, 'the display cycle');
    changed.emit();
  };
  sim.at(0, startCycle);
  gun.watch(face, () => display.current);

  // --- the light gun, the manual inputs, and the digital display ---------------------------------------------
  const picks: Pick[] = [];
  const dd = { lines: ['SAGE  DIGITAL DISPLAY', '', 'LIGHT GUN READY'], at: 0 };
  let selected: number | null = null;
  let armTimeout: EventHandle | null = null;
  const ddTrack = (t: Track, a: Aircraft | undefined, fresh: boolean): string[] => {
    const hdg = ((Math.atan2(t.vx, t.vy) * 180) / Math.PI + 360) % 360;
    const lines = [
      `TRACK ${t.number}  ${t.status === 'friendly' ? 'FRIENDLY' : 'UNKNOWN'}${fresh ? '  NEW' : ''}`,
      `SPEED ${Math.round(Math.hypot(t.vx, t.vy) * 3600)} KT  HDG ${String(Math.round(hdg)).padStart(3, '0')}`,
      `ALT ${a ? a.alt : '----'} FT`,
    ];
    if (t.plan) lines.push('FLIGHT PLAN 7  BOS-IDL', `REMARKS ${plan.remarksReceived}`);
    else if (a?.friend) lines.push(plan.status === 'none' ? 'NO FLIGHT PLAN' : 'FLIGHT PLAN 7 NOT YET FILED');
    else lines.push(t.origin === 'crosstold' ? 'CROSSTOLD FROM NEXT SECTOR' : 'NO FLIGHT PLAN');
    return lines;
  };
  const showDd = (lines: string[]) => {
    // a DD message is written in 20.48 ms
    sim.after(ms(20.48), () => {
      dd.lines = lines;
      dd.at = sim.now;
      changed.emit();
    }, 'the digital display writes');
  };
  gun.hit.on((h) => {
    if (armTimeout) sim.cancel(armTimeout);
    armTimeout = null;
    const pk = picks[picks.length - 1];
    if (!pk || pk.firedAt !== null) return;
    pk.firedAt = h.t;
    pk.item = h.item;
    tGun.mark(h.t, h.t + ms(3), h.item ? `drawing: ${h.item.text}` : '?', 1);
    // the program takes the entry from the manual-input drum at its next subframe
    const at = Math.ceil((sim.now + 1) / SUBFRAME) * SUBFRAME;
    sim.at(at, () => processPick(pk), 'the program reads the light gun entry');
    changed.emit();
  });
  const processPick = (pk: Pick) => {
    pk.processedAt = sim.now;
    const it = pk.item;
    const a = it?.aircraft !== undefined ? aircraft.find((x) => x.id === it.aircraft) : undefined;
    if (!it || !a || a.gone) {
      pk.result = 'nothing there any more';
      showDd(['LIGHT GUN', 'NO TARGET']);
      return;
    }
    let t = tracks.find((x) => x.aircraft === a.id);
    const fresh = !t;
    if (!t) t = newTrack(a, 'designated');
    selected = t.number;
    if (a.friend && plan.status === 'filed' && !t.plan) correlate(t);
    pk.result = fresh ? `new track ${t.number} started on that blip` : `track ${t.number} selected`;
    showDd(ddTrack(t, a, fresh));
    if (a.friend && t.plan) delivered(t);
    changed.emit();
  };

  // --- the flight plan by teletype from the Air Movement Identification Service ---------------------------
  const rxDecoder = ita2Decoder({ variant: 'us-tty', shift: 'letters' });
  tty.rx.received.on((c) => {
    const ch = rxDecoder.push(c.code);
    if (!ch) return;
    plan.received += ch;
    const hdr = plan.header.length;
    if (plan.received.length > hdr && ch !== '\r' && ch !== '\n') plan.remarksReceived = plan.received.slice(hdr).replace(/[\r\n]/g, '');
    tTty.mark(c.t - charTime(FORMATS.teleprinter60wpm), c.t, ch === '\r' ? 'CR' : ch === '\n' ? 'LF' : ch === ' ' ? '␣' : ch, 1);
    if (ch === '\n') filed();
    changed.emit();
  });
  let sentRemarks = 0;
  const filed = () => {
    plan.status = 'filed';
    courier.record('hold', 'machine', 'the AN/FSQ-7, its drum', `flight plan 7, remarks: ${plan.remarksReceived}`);
    const t = tracks.find((x) => x.aircraft === friendAircraft.id);
    if (t) {
      correlate(t);
      if (selected === t.number) {
        showDd(ddTrack(t, friendAircraft, false));
        delivered(t);
      }
    }
    if (autoOperator) operatorDesignates();
  };
  const correlate = (t: Track) => {
    t.plan = true;
    t.status = 'friendly';
    plan.track = t.number;
    courier.record('route', 'machine', 'the AN/FSQ-7', `flight plan 7 paired with track ${t.number}`);
  };
  let deliveredFor = '';
  const delivered = (t: Track) => {
    if (deliveredFor === plan.remarksReceived) return;
    deliveredFor = plan.remarksReceived;
    const text = plan.remarksReceived;
    courier.record('deliver', 'person', 'your friend, with the light gun', `track ${t.number} picked by the beam’s timing`);
    courier.record('decode', 'machine', 'the digital display', text);
    // your friend reads it: about a third of a second a character (assumed)
    sim.after(ms(800 + 300 * text.length), () => {
      const already = courier.message?.received ?? '';
      const fresh = text.slice(Math.min(text.length, Math.max(0, receivedHere)));
      if (fresh) courier.receive(fresh);
      receivedHere = text.length;
      courier.record('understand', 'person', 'your friend', (courier.message?.received ?? already).trim());
      changed.emit();
    }, 'your friend reads the digital display');
  };
  let receivedHere = 0;
  // the teletypist sends from a prepared tape at the line's full speed: one character as the last one ends
  const ttyQueue: { code: number; char: string; remark: boolean }[] = [];
  const encoded: string[] = [];
  /** Characters of the remarks the teleprinter has no key for: counted as gone (they are left out) when the tape ends. */
  let unsendable = 0;
  const ttyNext = () => {
    const c = ttyQueue.shift();
    if (!c) return;
    tty.tx.send(c.code);
    encoded.push(c.code.toString(2).padStart(5, '0'));
    if (!ttyQueue.length && unsendable) {
      courier.advance(unsendable);
      unsendable = 0;
    }
    if (c.remark) {
      courier.advance(Array.from(c.char).length);
      sentRemarks++;
      courier.record('encode', 'machine', 'the AMIS teleprinter', encoded.slice(-40).join(' '));
      courier.record('send', 'machine', 'the teletype line (start-stop, 45.45 baud)', `${sentRemarks} of the remarks’ characters sent`);
      courier.record('carry', 'machine', 'a leased teletype line to the direction center', 'five-unit code, start and stop units');
    }
    changed.emit();
  };
  tty.tx.sent.on(() => ttyNext());
  const sendFlightPlan = (maxChars?: number) => {
    if (plan.status === 'arriving') return;
    const rest = Array.from(courier.remaining());
    const take = maxChars === undefined ? rest : rest.slice(0, maxChars);
    plan.remarks = take.join('').replace(/[\r\n]/g, ' ');
    plan.received = '';
    plan.remarksReceived = '';
    plan.status = 'arriving';
    sentRemarks = 0;
    receivedHere = 0;
    deliveredFor = '';
    rxDecoder.shift = 'letters';
    const headLen = Array.from(plan.header).length;
    let count = 0;
    let remarkUnits = 0;
    for (const u of encodeIta2(plan.header + plan.remarks + '\n', { variant: 'us-tty', shift: 'letters' })) {
      const isChar = !!u.char && u.char !== '\r' && u.char !== '\n';
      if (isChar) count++;
      const remark = isChar && count > headLen;
      if (remark) remarkUnits++;
      ttyQueue.push({ code: codeOf(u), char: u.char, remark });
    }
    unsendable = Math.max(0, take.length - remarkUnits);
    if (tty.tx.idle) ttyNext();
    changed.emit();
  };

  // --- the auto-operator (Learn demos and auto-carry): your friend designates your aircraft ----------------
  let autoOperator = false;
  const operatorDesignates = () => {
    const a = friendAircraft;
    if (!onScreen(a) || a.gone) {
      friendAircraft = friendPath();
      sim.after(SCAN * 2, operatorDesignates, 'the operator waits for the new blips');
      return;
    }
    const tr = tracks.find((t) => t.aircraft === a.id);
    if (tr?.plan && deliveredFor === plan.remarksReceived) return;
    // finding the blip and raising the gun to it: about two seconds (assumed)
    sim.after(sec(2), () => {
      const p = model.newestBlip(a);
      if (!p) {
        sim.after(SCAN, operatorDesignates);
        return;
      }
      model.aimGun(p.x, p.y);
      model.pullTrigger();
      // if the gun did not fire (the blip moved on), try again after a scan
      sim.after(SCAN, () => {
        const done = tracks.find((t) => t.aircraft === a.id)?.plan && deliveredFor === plan.remarksReceived;
        if (!done && autoOperator) operatorDesignates();
      }, 'the operator checks');
    }, 'the operator raises the light gun');
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: AMIS_CODE,
    encode: (text) => encodeIta2(text, { variant: 'us-tty' }),
    decode: (units: Unit[]) => decodeIta2(units, { variant: 'us-tty' }),
    carry(opts = {}) {
      autoOperator = true;
      if (plan.status === 'arriving') return;
      sendFlightPlan(opts.maxChars);
    },
  };

  const model: G1Model = {
    face,
    gun,
    aircraft,
    tracks,
    changed,
    display,
    antenna: () => radarAzAt(sim.now),
    aimGun(x, y) {
      gun.aimAt(x, y);
      changed.emit();
    },
    pullTrigger() {
      if (!gun.aim) return;
      gun.pull();
      picks.push({ pulledAt: sim.now, firedAt: null, item: null, processedAt: null, result: 'waiting for the beam' });
      if (armTimeout) sim.cancel(armTimeout);
      // nothing bright under it for two whole cycles: give up
      armTimeout = sim.after(DISPLAY_CYCLE * 2, () => {
        armTimeout = null;
        if (!gun.armed) return;
        gun.release();
        const pk = picks[picks.length - 1];
        if (pk && pk.firedAt === null) pk.result = 'nothing bright under the gun';
        showDd(['LIGHT GUN', 'NO TARGET UNDER THE GUN']);
      }, 'the light gun gives up');
      changed.emit();
    },
    picks,
    dd,
    plan,
    sendFlightPlan,
    friend: () => friendAircraft,
    position,
    newestBlip(a) {
      const r = a.reports[a.reports.length - 1];
      return r ? toFace(r) : null;
    },
    onScreen,
    leavesAt,
    radarLine,
    categories,
    adapter,
    state() {
      const f = friendAircraft;
      const last = picks[picks.length - 1];
      return {
        'display cycle': display.cycle,
        drawing: display.current?.text ?? '—',
        antenna: `${radarAzAt(sim.now).toFixed(0)}°`,
        tracks: tracks.length,
        'light gun': gun.armed ? 'armed: waiting for the beam' : 'not armed',
        'last pick': last ? last.result : '—',
        'flight plan': plan.status,
        'your aircraft': f.gone || !onScreen(f) ? 'off the display' : `${Math.round(Math.hypot(position(f).x, position(f).y))} mi from the middle`,
        'your track': tracks.find((t) => t.aircraft === f.id)?.number ?? 'none yet',
        'digital display': dd.lines.join(' / '),
      };
    },
    dispose() {
      gun.dispose();
      changed.clear();
    },
  };
  return model;
}

function codeOf(u: Unit): number {
  if (u.bits && u.bits.length === 5) return u.bits.reduce((v, b, i) => v + (b << i), 0);
  let n = 0;
  [...u.code].forEach((c, i) => {
    if (c === '1') n |= 1 << i;
  });
  return n;
}


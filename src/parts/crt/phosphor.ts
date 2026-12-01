/**
 * Phosphors: what a cathode-ray tube's screen is coated with, by their
 * registered numbers (RMA, later EIA/JEDEC "P" numbers). A phosphor glows in
 * one colour while the beam strikes it (fluorescence: the FLASH) and goes on
 * glowing after the beam has gone (phosphorescence: the AFTERGLOW). The radar
 * screens P7 and P14 are two layers ("cascade" screens): a fast zinc sulphide
 * layer flashes blue or purple where the beam strikes, and its light excites
 * a slow zinc-cadmium sulphide layer behind it that keeps a yellow-green (P7)
 * or orange (P14) afterglow for seconds, so a radar's sweep or a slowly
 * redrawn picture stays on the screen. Headless data: the model takes its
 * afterglow time from here, the view its colours.
 *
 * Persistence is the time the light takes to fall to 10% of its peak, in the
 * classes of the JEDEC/EIA tables: very short under 1 µs; short 1–10 µs;
 * medium short 10 µs – 1 ms; medium 1–100 ms; long 100 ms – 1 s; very long
 * 1 s and over (C. E. Rash et al., "Visual Helmet-Mounted Displays", in
 * Helmet-Mounted Displays, USAARL 2009, ch. 4). The times here are values
 * inside each phosphor's class; the cascade screens fade by an inverse power
 * law, so a faint tail lasts far longer ("over a minute in low ambient
 * illumination" for P7), which the bench's exponential fade leaves out.
 *
 *   P1   Zn₂SiO₄:Mn (willemite): green, peak 525 nm; medium, about 20 ms to 10%.
 *   P4   ZnS:Ag + (Zn,Cd)S:Ag: white, peaks about 440 and 565 nm; medium short
 *        to medium (a television screen: not over 7% of peak 33 ms after the beam).
 *   P7   ZnS:Ag on ZnS:CdS:Cu (86:14): blue-white flash (440 nm; "short" in the
 *        RETMA list, medium short by the classes above), yellow-green
 *        afterglow (558 nm, long).
 *   P14  ZnS:Ag on ZnS:CdS:Cu (75:25: more cadmium, so orange): purple flash
 *        (440 nm, short to medium short), orange afterglow (601 nm, medium long
 *        to long; "used where the repetition rate is 2–4 seconds").
 *   P31  ZnS:Cu (or ZnS:Cu,Ag): yellowish green, peak about 530 nm; medium
 *        short (0.01–1 ms to 10%): the fast oscilloscope screen.
 *
 * Sources: the RMA/EIA registrations as compiled in P. Jankowiak, "Cathode
 * Ray Tube Phosphors of Interest to the Experimenter" (rev. 2010: RCA and
 * Tektronix data, J. Whitaker's tables, and W. T. Dyall, "A Study of the
 * Persistence Characteristics of Various Cathode Ray Tube Phosphors", MIT RLE
 * Technical Report 56, 1948); S. Shionoya and W. M. Yen (eds.), Phosphor
 * Handbook (CRC, 1999), ch. 6, as tabled in Wikipedia's "Phosphor"; L. E.
 * Garner, "The Tube Family Tree", Popular Electronics, June 1963 (P7 and P14).
 * The colours are sRGB stand-ins for each band, not measurements.
 */
import type { Time } from '../../core/time';

export type PhosphorId = 'P1' | 'P4' | 'P7' | 'P14' | 'P31';

export type PersistenceClass = 'very short' | 'short' | 'medium short' | 'medium' | 'long' | 'very long';

export type Rgb = readonly [number, number, number];

export interface PhosphorSpec {
  id: PhosphorId;
  composition: string;
  /** The colour while the beam strikes (fluorescence), sRGB 0–255. */
  flash: Rgb;
  /** The colour it goes on glowing in (phosphorescence), sRGB 0–255. */
  afterglow: Rgb;
  /** Peak wavelengths, nm: the flash's and the afterglow's (the same band on a one-layer screen). */
  peakNm: { flash: number; afterglow: number };
  /** The flash's and the afterglow's JEDEC persistence classes. */
  classes: { flash: PersistenceClass; afterglow: PersistenceClass };
  /** Time for the flash to fall to 10% of its peak, µs (a one-layer screen: the same as the afterglow). */
  flash10: Time;
  /** Time for the afterglow to fall to 10% of its peak, µs. */
  afterglow10: Time;
  /**
   * The time constant of an exponential fade that reaches 10% at `afterglow10`
   * (afterglow10 / ln 10): a CrtFace's `persistenceUs` for this screen.
   */
  persistenceUs: Time;
  /** The screen unlit, as the bench draws it (CSS colour), and the faint haze of the whole face. */
  screen: string;
  haze: string;
  /** What it was used for. */
  usage: string;
}

const LN10 = Math.log(10);

function spec(s: Omit<PhosphorSpec, 'persistenceUs'>): PhosphorSpec {
  return { ...s, persistenceUs: s.afterglow10 / LN10 };
}

export const PHOSPHORS: Readonly<Record<PhosphorId, PhosphorSpec>> = {
  P1: spec({
    id: 'P1',
    composition: 'Zn₂SiO₄:Mn (willemite)',
    flash: [70, 255, 105],
    afterglow: [70, 255, 105],
    peakNm: { flash: 525, afterglow: 525 },
    classes: { flash: 'medium', afterglow: 'medium' },
    flash10: 20_000,
    afterglow10: 20_000,
    screen: '#04100a',
    haze: 'rgba(40,90,60,0.18)',
    usage: 'general-purpose oscilloscopes, radar and monochrome monitors',
  }),
  P4: spec({
    id: 'P4',
    composition: 'ZnS:Ag + (Zn,Cd)S:Ag',
    flash: [236, 240, 255],
    afterglow: [236, 240, 255],
    peakNm: { flash: 440, afterglow: 565 },
    classes: { flash: 'medium short', afterglow: 'medium short' },
    flash10: 100,
    afterglow10: 100,
    screen: '#06070a',
    haze: 'rgba(70,76,92,0.14)',
    usage: 'black-and-white television and display tubes',
  }),
  P7: spec({
    id: 'P7',
    composition: 'ZnS:Ag on ZnS:CdS:Cu, 86:14 (two layers)',
    flash: [196, 214, 255],
    afterglow: [178, 255, 84],
    peakNm: { flash: 440, afterglow: 558 },
    classes: { flash: 'medium short', afterglow: 'long' },
    flash10: 40,
    afterglow10: 600_000,
    screen: '#050f08',
    haze: 'rgba(52,92,40,0.16)',
    usage: 'radar indicators, early oscilloscopes and point-plotting displays (the PDP-1’s Type 30)',
  }),
  P14: spec({
    id: 'P14',
    composition: 'ZnS:Ag on ZnS:CdS:Cu, 75:25 (two layers)',
    flash: [206, 182, 255],
    afterglow: [255, 132, 40],
    peakNm: { flash: 440, afterglow: 601 },
    classes: { flash: 'medium short', afterglow: 'long' },
    flash10: 100,
    afterglow10: 400_000,
    screen: '#0b0604',
    haze: 'rgba(90,50,20,0.2)',
    usage: 'radar indicators and slowly rewritten displays (SAGE’s situation display)',
  }),
  P31: spec({
    id: 'P31',
    composition: 'ZnS:Cu (or ZnS:Cu,Ag)',
    flash: [130, 255, 96],
    afterglow: [130, 255, 96],
    peakNm: { flash: 530, afterglow: 530 },
    classes: { flash: 'medium short', afterglow: 'medium short' },
    flash10: 40,
    afterglow10: 40,
    screen: '#04100a',
    haze: 'rgba(52,96,48,0.16)',
    usage: 'oscilloscopes from the late 1950s on: bright and fast',
  }),
};

export const PHOSPHOR_IDS: readonly PhosphorId[] = ['P1', 'P4', 'P7', 'P14', 'P31'];

export function isPhosphorId(x: string): x is PhosphorId {
  return (PHOSPHOR_IDS as readonly string[]).includes(x);
}

/**
 * How a spot looks `age` µs after the beam struck it: how much of its light is
 * still the flash's colour (0–1). One-layer screens have no separate flash.
 */
export function flashWeight(p: PhosphorSpec, age: Time, flash10: Time = p.flash10): number {
  if (age < 0) return 0;
  return Math.exp((-age * LN10) / Math.max(1e-9, flash10));
}

/**
 * B1's Code lens: the telephone is not programmable, so this is how it is set
 * up: the line (what it is built of, how long), the battery, your friend, and
 * the speaking rate. A live check works out the current, the voice current and
 * the noise, and the words your friend has caught so far.
 */
import type { ViewContext } from '../../contracts/station';
import { LINE_KINDS, type LineKindId } from '../../parts/telephone/line';
import { SOLID_BACK_CB } from '../../parts/telephone/model';
import { h } from '../../ui/dom';
import { section, segmented, slider, toggle } from '../../ui/controls';
import { LECLANCHE, LIMITS } from './common';
import type { TelephoneLineModel } from './model';
import './b1.css';

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: TelephoneLineModel): () => void {
  const cfg = model.config;
  const check = h('div', { class: 'b1-check' });
  const words = h('div', { class: 'b1-words' });

  const lineSec = section(
    'The line',
    segmented<LineKindId>({
      label: 'Built of',
      value: cfg.line,
      options: (Object.keys(LINE_KINDS) as LineKindId[]).map((k) => ({ value: k, label: LINE_KINDS[k].short, title: `${LINE_KINDS[k].name}. ${LINE_KINDS[k].since}` })),
      hint: 'One wire used the earth for its return, as the telegraph did, and picked up every disturbance in the ground and on the poles. Two wires make a metallic circuit (Carty, 1881); hard-drawn copper (1884) has a sixth of iron’s resistance.',
      onChange: (v) => model.configure({ line: v }),
    }).el,
    slider({
      label: 'Length',
      min: LIMITS.miles[0],
      max: LIMITS.miles[1],
      step: 0.5,
      value: cfg.miles,
      format: (v) => `${v} miles · ${Math.round(v * LINE_KINDS[model.config.line].loopOhmsPerMile)} Ω`,
      hint: 'Bell and Watson talked over about two miles of telegraph wire, Boston to Cambridgeport, on 9 October 1876. Noise grows with every mile of wire.',
      onInput: (v) => model.configure({ miles: v }),
    }).el,
  );
  const batterySec = section(
    'The battery at your end',
    slider({
      label: 'Cells',
      min: LIMITS.cells[0],
      max: LIMITS.cells[1],
      value: cfg.cells,
      format: (v) => `${v} Leclanché cells · ${(v * LECLANCHE.volts).toFixed(1)} V`,
      hint: 'The battery pushes one steady current around the loop; the carbon transmitters make it rise and fall. More cells, more current, a louder voice — and louder noise.',
      onInput: (v) => model.configure({ cells: v }),
    }).el,
  );
  const peopleSec = section(
    'The people',
    toggle({
      label: 'Your friend is at home',
      value: cfg.friendHome,
      hint: 'If no one lifts the receiver at the far end, the loop stays open and nothing you say goes anywhere.',
      onChange: (v) => model.configure({ friendHome: v }),
    }).el,
    slider({
      label: 'Speaking rate',
      min: LIMITS.rate[0],
      max: LIMITS.rate[1],
      step: 0.5,
      value: cfg.rate,
      format: (v) => `${v} syllables a second`,
      hint: 'About 4 is ordinary English (Cruttenden 2014).',
      onInput: (v) => model.configure({ rate: v }),
    }).el,
  );
  const code = section(
    'The code both ends share',
    h(
      'p',
      null,
      'The voice itself. Nothing is turned into dots, holes or bits: the transmitter turns the sound into a current of the same shape, and the receiver turns it back. Both ends need only speak the same language. With no microphone, the Bench speaks for you: each word lasts as long as its syllables take at the speaking rate, as a voice-like sound (a buzzing pitch shaped by the vowels’ resonances); your friend catches a word when it stands clear of the noise.',
    ),
  );

  const refresh = () => {
    const kind = LINE_KINDS[model.config.line];
    const I = model.workingCurrent();
    const R = model.battery.volts / Math.max(I, 1e-9);
    // a loud voice moves the carbon between about two-thirds and twice its rest value; a typical word, about a third as far
    const dR = SOLID_BACK_CB.ohms * SOLID_BACK_CB.swing * 0.3;
    const voice = (I * dR) / R;
    const noise = model.noiseCurrent();
    const snr = 20 * Math.log10(Math.max(voice, 1e-12) / Math.max(noise, 1e-12));
    const quality = snr > 18 ? ['ok', 'clear'] : snr > 6 ? ['ok', 'noisy, but your friend will mostly hear you'] : ['bad', 'the noise drowns your voice: words will be lost'];
    check.replaceChildren(
      h('p', null, `With both receivers off the hook, ${model.config.cells} cells (${model.battery.volts.toFixed(1)} V) push `, h('b', null, `${(I * 1000).toFixed(1)} mA`), ` around ${Math.round(R)} Ω: the battery, two transmitters (${SOLID_BACK_CB.ohms} Ω each at rest), two receivers (70 Ω each) and ${Math.round(model.line.ohms)} Ω of line.`),
      h(
        'p',
        null,
        'A spoken word swings the current by about ',
        h('b', null, `${(voice * 1000).toFixed(2)} mA`),
        ` rms; ${kind.earthReturn ? 'the earth and the telegraph wires beside it' : 'the line'} add about `,
        h('b', null, `${(noise * 1000).toFixed(3)} mA`),
        ` of noise: the voice stands ${snr.toFixed(0)} dB above it. `,
        h('span', { class: quality[0] }, quality[1] + '.'),
      ),
      I < 0.02 ? h('p', { class: 'bad' }, 'Under 20 mA the carbon hardly works: add cells, or shorten the line.') : h('span'),
    );
    const heard = model.heardWords.slice(-40);
    words.replaceChildren(
      ...(heard.length
        ? heard.map((w) => h('span', { class: w.caught === false ? 'lost' : '' }, `${w.caught === null ? '(' + w.text + ')' : w.caught ? w.text : '…'}${w.snrDb !== null ? `·${w.snrDb.toFixed(0)}dB` : ''} `))
        : [h('span', { class: 'dim' }, 'Nothing said yet.')]),
    );
  };
  refresh();
  const off = model.changed.on(refresh);
  const timer = window.setInterval(refresh, 1000);

  el.append(
    h(
      'div',
      { class: 'b1-code' },
      h('div', { class: 'b1-cols' }, h('div', null, lineSec, batterySec, section('What gets through', check)), h('div', null, peopleSec, code)),
      section('Word by word: what your friend caught (dB: voice above noise)', words),
    ),
  );
  return () => {
    off();
    window.clearInterval(timer);
  };
}

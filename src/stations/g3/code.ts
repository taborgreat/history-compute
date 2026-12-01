/**
 * G3's Code lens. CTSS is configured, not programmed, at this bench: the
 * machine and its supervisor, the scheduler's rules and parameters (as the
 * 1965 listing set them), the load, the users' own MAD programs with what
 * each costs on this machine, and the accounts.
 */
import type { ViewContext } from '../../contracts/station';
import { CtssMultiLevel } from '../../systems/timeshare';
import { codeEditor, section, select, slider, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { G3Model } from './model';
import { PROGRAMS, programTime } from './programs';

export function mountG3Code(el: HTMLElement, _ctx: ViewContext, model: G3Model): () => void {
  const sup = model.sup;
  const v2 = model.version === 'v2';
  const offs: (() => void)[] = [];
  const m = model.machine;

  // ---- the machine and the supervisor ------------------------------------------------------------------------------
  const devs = v2
    ? [
        ['Swapping', 'IBM 7320A drum: waits up to 17.2 ms for the drum to turn, then 8.4 µs a word; when it is full, the IBM 1301 disk'],
        ['Commands from', 'IBM 1301 disk: the arm moves in 50, 120 or 180 ms, up to 34 ms for the disk to turn, then 66.6 µs a word'],
        ['Core for users', `B-core, ${m.userWords.toLocaleString('en-US')} words, every program loaded at location 0 ("onion skin": dump only what the next one needs)`],
      ]
    : [
        ['Swapping', 'IBM 729 II tape, 75 inches a second at 556 characters an inch: a word every 144 µs; the old program written out while the new one is read in, on two channels'],
        ['Core for users', `${m.userWords.toLocaleString('en-US')} words above the supervisor's 5,000; one program at a time`],
      ];
  const machine = section(
    'The machine and its supervisor',
    h('p', null, `${m.name}: ${m.describe}.`),
    h(
      'table',
      { style: 'border-collapse:collapse; font-size:13px;' },
      [['Clock interrupt', `every ${sup.clockPeriod / 1000} ms: read the lines, start commands, wake waiting programs, maybe preempt`], ...devs, ['Supervisor overhead', 'about 5% of the processor with 30 users (Scherr 1965)']].map(([k, v]) =>
        h('tr', null, h('td', { style: 'padding:2px 10px 2px 0; vertical-align:top; color:var(--dim, #999); white-space:nowrap;' }, k), h('td', { style: 'padding:2px 0;' }, v)),
      ),
    ),
  );

  // ---- the scheduler ----------------------------------------------------------------------------------------------------
  const pol = sup.policy;
  const params = h(
    'table',
    { style: 'border-collapse:collapse; font-size:13px; margin:4px 0 8px;' },
    Object.entries(pol.params).map(([k, v]) => h('tr', null, h('td', { class: 'mono', style: 'padding:1px 12px 1px 0;' }, k), h('td', { class: 'mono' }, String(v)))),
  );
  let levels: HTMLElement | null = null;
  if (pol instanceof CtssMultiLevel) {
    levels = h(
      'table',
      { style: 'border-collapse:collapse; font-size:12px;' },
      h('tr', null, h('th', { style: 'text-align:left; padding:1px 8px;' }, 'Level'), ...Array.from({ length: pol.p.maxLevel + 1 }, (_, l) => h('th', { class: 'mono', style: 'padding:1px 6px;' }, String(l)))),
      h('tr', null, h('td', { style: 'padding:1px 8px;' }, 'May run'), ...Array.from({ length: pol.p.maxLevel + 1 }, (_, l) => h('td', { class: 'mono', style: 'padding:1px 6px; text-align:center;' }, `${pol.runTime(l) / 1e6} s`))),
    );
  }
  const entry = h(
    'table',
    { style: 'border-collapse:collapse; font-size:13px; margin-top:6px;' },
    h('tr', null, ...['Program', 'Words', v2 ? 'Enters at' : 'Gets', `Needs on the ${m.name}`].map((t) => h('th', { style: 'text-align:left; padding:1px 10px 1px 0;' }, t))),
    PROGRAMS.map((p) =>
      h(
        'tr',
        null,
        h('td', { class: 'mono', style: 'padding:1px 10px 1px 0;' }, p.name),
        h('td', { class: 'mono', style: 'padding:1px 10px 1px 0;' }, p.words.toLocaleString('en-US')),
        h('td', { class: 'mono', style: 'padding:1px 10px 1px 0;' }, pol instanceof CtssMultiLevel ? `level ${pol.levelFor(p.words)}: ${pol.runTime(pol.levelFor(p.words)) / 1e6} s` : '200 ms turns'),
        h('td', { class: 'mono' }, `${(programTime(p, m) / 1e6).toFixed(2)} s`),
      ),
    ),
  );
  const sched = section(
    v2 ? 'The scheduler: CTSS’s multi-level priority queue (system 1A3, 1965)' : 'The scheduler: a simple round robin (1961)',
    h(
      'p',
      null,
      v2
        ? 'Users who are working or waiting with a new command are kept in nine queues. Everyone at level j runs before anyone at level j+1, and a user at level j may run 2^j quanta. A program that runs out its time without finishing drops to the next level: it runs twice as long, but only when the levels above are empty. One that waits 60 s without running rises a level. A new command enters at a level set by its program’s length, so that loading it is a small part of the time it may run (LEVELF). At a clock interrupt a newcomer of higher priority takes over if the one running has already run longer than the newcomer may.'
        : 'At the end of each quantum the supervisor starts any waiting command; otherwise it runs the working programs in turn, one quantum each; with none, the background job. Only one program is in core, so changing user means writing the old one to tape and reading the new one in, which can take far longer than the quantum itself.',
    ),
    params,
    levels,
    entry,
    h('p', { class: 'dim', style: 'font-size:12px;' }, v2 ? 'From the SCHEDL listing in Saltzer, CTSS Technical Notes (MAC-TR-16, 1965), pp. 42–49: QUANTM = 30 sixtieths of a second, MAXLVL = 8, FULLEN = 4096, FULLVL = 3, EMPLVL = 2, QNTWAT = 3600 sixtieths.' : 'Corbató, Daggett and Daley 1962; the 200 ms quantum is the 1963 guide’s figure.'),
  );

  // ---- the load ------------------------------------------------------------------------------------------------------------
  const heavy = toggle({ label: 'A heavy user (HALE, elsewhere): ORBIT, a minute of computing, over and over', value: model.heavyOn, onChange: (on) => model.setHeavy(on) });
  const loadParts: HTMLElement[] = [heavy.el];
  if (v2 && model.load) {
    const s = slider({
      label: 'Users elsewhere on campus',
      min: 0,
      max: 26,
      value: model.load.count,
      unit: 'users',
      hint: 'Each thinks about 35 s, then types a command that needs 0.88 s of the 7094 on average, in a program of about 6,300 words (Scherr’s measurements, 1964–65). CTSS let about 30 users on at once.',
      onInput: (n) => model.setLoad(n),
    });
    loadParts.unshift(s.el);
    offs.push(model.changed.on(() => s.set(model.load!.count)));
  }
  offs.push(model.changed.on(() => heavy.set(model.heavyOn)));
  const loadSec = section('The load', ...loadParts);

  // ---- the programs ------------------------------------------------------------------------------------------------------
  const ed = codeEditor({ value: PROGRAMS[0].source, readOnly: true, rows: 16 });
  const info = h('p', { class: 'dim', style: 'font-size:12px;' });
  const show = (name: string) => {
    const p = PROGRAMS.find((x) => x.name === name)!;
    ed.set(p.source);
    info.textContent = `${p.name}: ${p.does}. ${p.words.toLocaleString('en-US')} words. Its inner loop runs ${p.steps().toLocaleString('en-US')} times at about ${p.cyclesPerStep} memory cycles a time: ${(programTime(p, m) / 1e6).toFixed(2)} s of the ${m.name} (${m.cycle} µs a cycle).`;
  };
  const pick = select({ label: 'Program', value: PROGRAMS[0].name, options: PROGRAMS.map((p) => ({ value: p.name, label: `${p.name}: ${p.does}` })), onChange: show });
  show(PROGRAMS[0].name);
  const progs = section('The users’ programs (MAD)', pick.el, info, ed.el);

  // ---- the accounts --------------------------------------------------------------------------------------------------------
  const accts = section(
    'The accounts on this bench (made up, in CTSS’s form)',
    h(
      'table',
      { style: 'border-collapse:collapse; font-size:13px;' },
      h('tr', null, ...['Who', 'Problem', 'Programmer', v2 ? 'Name' : '', v2 ? 'Password' : '', 'Program'].map((t) => h('th', { style: 'text-align:left; padding:1px 12px 1px 0;' }, t))),
      model.ctss.accounts.map((a) =>
        h(
          'tr',
          null,
          ...[a.who, a.probn, a.progn, v2 ? a.name : '', v2 ? a.password : '', a.files.find((f) => f.program)?.program ?? ''].map((t) => h('td', { class: 'mono', style: 'padding:1px 12px 1px 0;' }, t)),
        ),
      ),
    ),
  );

  el.append(machine, sched, loadSec, progs, accts);
  return () => {
    for (const off of offs) off();
  };
}

/**
 * Z's Code lens: the lab is programmed in C on the VAX. Here: the printer
 * driver (lp.c), its line running now, and the fix (spl4 round the count);
 * the project's files and their SCCS history; the Makefile; and the files
 * 4.3BSD kept by hand (/etc/hosts, the aliases, L.sys, crontab), with the
 * Sun's own copy of /etc/hosts and pat's ~/.suntools.
 */
import type { ViewContext } from '../../contracts/station';
import { parseSFile } from '../../systems/unix';
import { lpSource } from '../../systems/unix/lpr';
import { codeEditor, section, select, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { ZModel } from './model';
import { PROJECT } from './project';

export function mountLabCode(el: HTMLElement, _ctx: ViewContext, model: ZModel): { update(): void; dispose(): void } {
  const fs = model.unix.fs;
  // ---- the driver ------------------------------------------------------------------------------------------------------------
  const drv = codeEditor({ value: lpSource(model.driver.spl), readOnly: true, rows: 22 });
  const driverStats = h('div', { class: 'mono', style: 'font-size: 12px; margin: 4px 0; opacity: 0.85' });
  const fix = toggle({
    label: 'spl4() round the count (the fix)',
    value: model.driver.spl,
    hint: 'raise the processor’s priority to the printer’s (20) while lpwrite holds lp_count in a register: the printer’s interrupt waits until splx',
    onChange: (on) => {
      model.setSpl(on);
      drv.set(lpSource(on));
    },
  });
  const driver = section('The printer driver, lp.c (the Paper lens walks it)', fix.el, driverStats, drv.el);

  // ---- the project -----------------------------------------------------------------------------------------------------------
  let file = PROJECT[0].file;
  const src = codeEditor({ value: '', readOnly: true, rows: 16 });
  const history = h('div', { class: 'mono', style: 'font-size: 12px; white-space: pre; margin: 4px 0; opacity: 0.9' });
  const pick = select<string>({
    label: 'File',
    value: file,
    options: PROJECT.map((p) => ({ value: p.file, label: `${p.file} (${p.owner})` })),
    onChange: (v) => {
      file = v;
      showFile();
    },
  });
  const showFile = () => {
    const owner = PROJECT.find((p) => p.file === file)!.owner;
    src.set(fs.readFile(`/usr/${owner}/proj/${file}`) ?? fs.readFile(`/usr/you/proj/${file}`) ?? '');
    const s = fs.readFile(`/usr/proj/SCCS/s.${file}`);
    let text = '';
    if (s) {
      try {
        for (const d of parseSFile(s).deltas) text += `${d.sid.padEnd(4)} ${d.date}  ${d.user.padEnd(4)}  ${d.comments.join(' ') || '(first version)'}\n`;
      } catch {
        text = '(the s-file is being written)';
      }
    }
    history.textContent = `SCCS history (/usr/proj/SCCS/s.${file}):\n${text}`;
  };
  const makefile = codeEditor({ value: fs.readFile('/usr/you/proj/Makefile') ?? '', readOnly: true, rows: 10 });
  const project = section('The project: five small programs, kept in SCCS, built by make', pick.el, history, src.el, h('div', { style: 'margin-top: 6px' }, 'Makefile (each person’s directory):'), makefile.el);

  // ---- kept by hand ------------------------------------------------------------------------------------------------------------
  const kept = h('div', { class: 'mono', style: 'font-size: 12px; white-space: pre; line-height: 1.35' });
  const handFiles = ['/etc/hosts', '/usr/lib/aliases', '/usr/lib/uucp/L.sys', '/usr/lib/crontab'];
  // and on pat's Sun: the same /etc/hosts, kept by hand there too, and pat's windows
  const sunFiles: [string, string][] = [
    ['/etc/hosts', 'on the Sun: /etc/hosts (the same lines, kept by hand on every machine)'],
    ['/usr/pat/.suntools', 'on the Sun: ~pat/.suntools (the windows SunView opens)'],
  ];
  const showKept = () => {
    const sunFs = model.sun.unix.fs;
    kept.textContent = [...handFiles.map((f) => `# ${f}\n${(fs.readFile(f) ?? '').replace(/mypasswd/, '********')}`), ...sunFiles.map(([f, what]) => `# ${what}\n${sunFs.readFile(f) ?? ''}`)].join('\n');
  };
  const byHand = section('Kept by hand: every name the lab needs', kept);

  // ---- run -------------------------------------------------------------------------------------------------------------------
  const run = section(
    'Run',
    h(
      'div',
      { style: 'display: flex; gap: 6px; flex-wrap: wrap' },
      h('button', { class: 'btn small', onclick: () => model.everyoneCompiles() }, 'Everyone runs make at once'),
      h('button', { class: 'btn small', onclick: () => model.printProject() }, 'ann prints the project'),
      h('button', { class: 'btn small primary', onclick: () => model.adapter.carry?.() }, 'Send the team’s letter'),
    ),
  );

  el.append(h('div', { class: 'z-code' }, driver, run, project, byHand));
  showFile();
  showKept();
  let lastLine = '';
  let tick = 0;
  return {
    update() {
      const steps = model.lpSteps;
      const s = steps[steps.length - 1];
      if (s && s.line !== lastLine) {
        lastLine = s.line;
        const lines = lpSource(model.driver.spl).split('\n');
        const key = s.line.startsWith('lp_count--') ? 'lp_count--;' : s.line.startsWith('(interrupt') ? 'lpintr()' : s.line;
        const i = lines.findIndex((l) => l.trim().startsWith(key));
        drv.highlight(i >= 0 ? i + 1 : null);
      }
      const st = model.driver.stats;
      driverStats.textContent = `lp_count ${model.driver.count} · in the ring ${model.driver.waiting} · interrupts ${st.interrupts} (held ${st.held}) · lost updates ${st.lostUpdates} (${st.lostChars} characters) · stale characters printed ${st.ghosts}`;
      if (++tick % 30 === 0) {
        showFile();
        showKept();
      }
    },
    dispose() {
      el.replaceChildren();
    },
  };
}

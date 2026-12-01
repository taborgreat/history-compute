/**
 * G5's Code lens. From the Third Edition: a C program in your home
 * directory, checked as you type (the C subset of src/systems/unix/c), put
 * on the disk, and compiled and run on your Model 33 (cc runs c0, c1, as and
 * ld as processes, as the Sixth Edition's did); while a.out runs, its line
 * is highlighted. The listing cc -S would leave shows what it becomes (the
 * stack machine's code, not the PDP-11's). Below: the machine and its
 * scheduler, as configured. In the First Edition there was no C yet.
 */
import type { ViewContext } from '../../contracts/station';
import { cLibraryOf, cMachinesOf, compileC, CError, generate } from '../../systems/unix';
import { line } from '../../systems/timeshare';
import { codeEditor, section } from '../../ui/controls';
import { h } from '../../ui/dom';
import { USERS, type G5Model } from './model';

export function mountG5Code(el: HTMLElement, _ctx: ViewContext, model: G5Model): { update(): void; dispose(): void } {
  const k = model.kernel;
  const ed = model.edition;
  const m = model.unix.machine;
  const word = m.wordBits === 32 ? 4 : 2;
  const file = `/usr/${USERS.you.name}/hello.c`;
  let editor: ReturnType<typeof codeEditor> | null = null;
  let listing: ReturnType<typeof codeEditor> | null = null;
  const status = h('div', { class: 'mono', style: 'font-size:12px; margin:4px 0; color: var(--dim, #9aa);' });

  if (ed.hasCc) {
    const lib = cLibraryOf(k);
    const known = (n: string) => lib.has(n);
    const check = (src: string) => {
      editor?.clearMarks();
      try {
        const obj = compileC(src, word, known);
        status.textContent = `compiles: ${obj.code.length} instructions for the C machine, ${obj.data.length} bytes of data; calls ${obj.calls.join(', ') || 'nothing'} from the library`;
        if (listing) listing.set(generate(src, word, known));
      } catch (err) {
        if (err instanceof CError) {
          status.textContent = `${err.line}: ${err.message}   (as c0 would print it)`;
          if (err.line > 0) editor?.mark(err.line, err.message);
        } else throw err;
      }
    };
    const src0 = model.unix.fs.readFile(file) ?? '';
    editor = codeEditor({ value: src0, rows: 14, onChange: (t) => check(t) });
    listing = codeEditor({ value: '', rows: 10, readOnly: true });
    const save = () => {
      model.unix.fs.writeFile(file, editor!.value, { uid: USERS.you.uid, gid: 1, mode: 0o644 });
      status.textContent = `written to ${file} (${editor!.value.length} bytes)`;
    };
    const run = () => {
      save();
      const you = model.seats[0];
      you.present = true;
      const steps = [];
      if (!k.live.some((p) => p.tty === you.line && p.uid === USERS.you.uid)) steps.push(line(USERS.you.name));
      steps.push(line('cc hello.c'), line(ed.id === 'v7' ? 'a.out bench' : 'a.out'));
      you.op.run(steps);
      status.textContent = 'typing cc hello.c and a.out on tty0: watch the paper (and ps, Inside)';
    };
    el.append(
      section(
        'C: your program, /usr/pat/hello.c',
        h('p', null, `The C language came with the Second and Third Editions (1972–73), and in the summer of 1973 the kernel itself was rewritten in it. This is a subset (int and char, pointers, arrays, functions, if, while, for, switch; printf, getchar, read, write, fork, wait, exec…); ints are ${word * 8} bits, as on the ${m.name}.`),
        editor.el,
        status,
        h('div', { class: 'hud-row' }, h('button', { class: 'btn', onclick: save }, 'Put it on the disk'), h('button', { class: 'btn primary', onclick: run }, 'cc hello.c and run it on tty0')),
      ),
      section('What cc makes of it (cc -S)', h('p', null, 'c0 parses and checks it; c1 writes this listing; as assembles it; ld joins it to the C library. The real cc wrote PDP-11 instructions; this one writes code for a small stack machine, each instruction about half a PDP-11 one.'), listing.el),
    );
    check(src0);
  } else {
    el.append(
      section(
        'No C yet',
        h('p', null, 'In 1971 the First Edition’s programs, and the system itself, were written in PDP-11 assembly language; the manual also lists B, Thompson’s language that came before C, and a FORTRAN. C arrived with the Second and Third Editions (1972–73). Switch to v3 or later to write and compile a C program here.'),
      ),
    );
  }

  // ---- the machine and its system --------------------------------------------------------------------------------
  const rows: [string, string][] = [
    ['Machine', `${m.name}: ${m.describe}`],
    ['Edition', `${ed.name} (${ed.year})`],
    ['Shell', ed.shell === 'bourne' ? 'the Bourne shell: variables, if, for, while, case, $ prompt' : `the Thompson shell, prompt "${ed.prompt.trim()}"`],
    ['Pipes', ed.pipes === 'none' ? 'none yet' : ed.pipes === 'filter' ? 'written >filter> (the Third Edition)' : `| or ^, ${ed.pipeSize} bytes each`],
    ['Clock', `${m.hz} ticks a second (the KW11-L line clock)`],
    ['Core for users', `${Math.round(k.core.size * 2 / 1024)}K bytes; ${k.multiprogramming ? 'several processes at once, each swapped whole when room is needed' : 'one program at a time, swapped to the drum at every change'}`],
    ['Swapping to', model.unix.swapDisk.spec.name],
    ['Scheduler', k.schedName],
    ...Object.entries(k.schedParams).map(([a, b]) => [a, String(b)] as [string, string]),
    ['Terminals', `${model.seats.length} Model 33s: erase ${ed.chars.erase}, kill ${ed.chars.kill}, interrupt RUB OUT, end of file CTRL-D`],
  ];
  el.append(
    section(
      'The machine, as configured',
      h(
        'table',
        { style: 'border-collapse:collapse; font-size:13px;' },
        rows.map(([a, b]) => h('tr', null, h('td', { style: 'padding:2px 10px 2px 0; vertical-align:top; color:var(--dim, #999); white-space:nowrap;' }, a), h('td', { style: 'padding:2px 0;' }, b))),
      ),
    ),
  );

  return {
    update() {
      if (!editor) return;
      // the line the newest a.out is on
      const machines = cMachinesOf(k);
      let line = 0;
      for (const [pid, cm] of machines) {
        const p = k.proc(pid);
        if (p && p.alive && cm.obj.source?.endsWith('hello.c')) line = cm.line;
      }
      editor.highlight(line || null);
    },
    dispose() {},
  };
}

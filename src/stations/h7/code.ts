/**
 * H7's Code lens: the C programs on the two machines' disks, to read and
 * edit. Saving writes the file into the machine's file system (then compile
 * it at that machine's terminal: cc send.c -o send). While one of them runs,
 * the line it is on is marked.
 */
import type { ViewContext } from '../../contracts/station';
import { cMachinesOf, compileC, cLibraryOf, CError } from '../../systems/unix';
import { codeEditor, section, segmented } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { H7Model, Host } from './model';
import './h7.css';

interface FileRef {
  id: string;
  host: 'alder' | 'birch';
  path: string;
  /** The program's name when it runs (cc -o name). */
  prog: string;
  label: string;
}

const FILES: FileRef[] = [
  { id: 'send', host: 'alder', path: '/usr/you/send.c', prog: 'send', label: 'alder: send.c' },
  { id: 'bounce', host: 'alder', path: '/usr/you/bounce.c', prog: 'bounce', label: 'alder: bounce.c' },
  { id: 'recv', host: 'birch', path: '/usr/friend/recv.c', prog: 'recv', label: 'birch: recv.c' },
];

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: H7Model): { update(): void; dispose(): void } {
  let file = FILES[0];
  const host = (): Host => (file.host === 'alder' ? model.alder : model.birch);
  const read = () => host().unix.fs.readFile(file.path) ?? '';
  const status = h('div', { class: 'h7-status' }, '');
  const ed = codeEditor({ value: read(), rows: 26, onChange: () => check() });
  const check = () => {
    ed.clearMarks();
    try {
      compileC(ed.value, 4, (n) => cLibraryOf(host().unix.kernel).has(n));
      status.textContent = `${file.label}: compiles. Save it, then at ${file.host}’s terminal: cc ${file.path.split('/').pop()} -o ${file.prog}`;
    } catch (err) {
      if (err instanceof CError) {
        ed.mark(err.line, err.message);
        status.textContent = `${file.label}: line ${err.line}: ${err.message}`;
      } else status.textContent = String(err);
    }
  };
  const save = h('button', { class: 'btn', type: 'button' }, 'Save to the disk') as HTMLButtonElement;
  save.addEventListener('click', () => {
    const fs = host().unix.fs;
    const old = fs.find(file.path);
    fs.writeFile(file.path, ed.value, { mode: 0o644, uid: old?.uid ?? (file.host === 'alder' ? 100 : 101) });
    status.textContent = `Saved ${file.path} on ${file.host}. Compile it there: cc ${file.path.split('/').pop()} -o ${file.prog}`;
  });
  const reload = h('button', { class: 'btn', type: 'button' }, 'Read it again from the disk') as HTMLButtonElement;
  reload.addEventListener('click', () => {
    ed.set(read());
    check();
  });
  const pick = segmented({
    label: 'File',
    value: file.id,
    options: FILES.map((f) => ({ value: f.id, label: f.label })),
    onChange: (v) => {
      file = FILES.find((f) => f.id === v) ?? FILES[0];
      ed.set(read());
      check();
    },
  });
  el.append(
    section(
      'The C programs',
      h('p', { class: 'h7-hint' }, 'Sockets from C: socket, bind, listen and accept on the server; socket and connect on the client; then read and write, as on any file. The bench’s C has no structs, so bind and connect take the address and the port themselves.'),
      pick.el,
      ed.el,
      h('div', { class: 'h7-row' }, save, reload),
      status,
    ),
  );
  check();
  return {
    update() {
      // the line a running copy of this program is on
      const k = host().unix.kernel;
      const running = k.live.find((p) => p.name === file.prog || (p.name === 'a.out' && p.path.endsWith('a.out')));
      const m = running ? cMachinesOf(k).get(running.pid) : undefined;
      ed.highlight(m ? m.line : null);
    },
    dispose() {},
  };
}

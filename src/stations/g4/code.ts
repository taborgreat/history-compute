/**
 * G4's Code lens. Multics is configured, not programmed, at this bench: the
 * tree with every access control list (live), the users, what each command
 * asks of the tree, a calculator for who may reach what, and the Model 33's
 * escape conventions.
 */
import type { ViewContext } from '../../contracts/station';
import { section, select } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { canonical, render, typed } from './escapes';
import { pathOf, type FsNode } from './fs';
import type { G4Model } from './model';
import { userId } from './multics';

const cell = 'padding:2px 12px 2px 0; vertical-align:top;';

export function mountG4Code(el: HTMLElement, _ctx: ViewContext, model: G4Model): () => void {
  const fs = model.fs;
  const offs: (() => void)[] = [];

  // ---- the tree and its lists --------------------------------------------------------------------------------------
  const treeBox = h('div');
  const drawTree = () => {
    clear(treeBox);
    const rows = fs.all().map((n) =>
      h(
        'tr',
        null,
        h('td', { class: 'mono', style: cell }, pathOf(n) + (n.added.length ? `  (${n.added.join(', ')} is an added name for ${n.name})` : '')),
        h('td', { style: cell }, n.kind === 'dir' ? 'directory' : 'segment'),
        h('td', { class: 'mono', style: cell }, n.acl.map((e) => `${(e.mode || 'null').padEnd(4)} ${e.who}`).join('\n')),
      ),
    );
    treeBox.append(h('table', { style: 'border-collapse:collapse; font-size:12px; white-space:pre;' }, h('tr', null, ...['Path', 'Kind', 'Access control list'].map((t) => h('th', { style: `${cell} text-align:left;` }, t))), rows));
  };
  drawTree();
  offs.push(model.changed.on(drawTree));
  const tree = section(
    'The tree, and every access control list',
    h('p', null, 'Modes: r read; e on a segment execute, on a directory search (look a name up in it); w write a segment, or change a directory’s existing entries and their lists; a add to a segment, or add entries to a directory. "null" is no access. A Person.Project entry with * means anyone in that place; the most specific entry that matches decides.'),
    treeBox,
  );

  // ---- who may reach what ----------------------------------------------------------------------------------------------
  const out = h('pre', { class: 'mono', style: 'font-size:12px; margin:4px 0;' });
  let who = userId(model.users[0]);
  let target = fs.all().find((n) => n.name === 'notes') ?? fs.root;
  const explain = () => {
    const lines: string[] = [];
    const chain: FsNode[] = [];
    for (let x: FsNode | null = target.parent; x; x = x.parent) chain.unshift(x);
    let ok = true;
    for (const d of chain) {
      const m = fs.modeOf(d, who);
      const can = m.mode.includes('e');
      lines.push(`${pathOf(d).padEnd(28)} needs e   has ${(m.mode || 'null').padEnd(4)} ${m.matched ? `(${m.matched.mode || 'null'} ${m.matched.who})` : '(no entry matches)'}  ${can ? 'search' : 'REFUSED'}`);
      if (!can) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const m = fs.modeOf(target, who);
      lines.push(`${pathOf(target).padEnd(28)} has ${(m.mode || 'null').padEnd(4)} ${m.matched ? `(${m.matched.mode || 'null'} ${m.matched.who})` : '(no entry matches)'}  ${m.mode.includes('r') ? 'may read it' : 'may not read it'}`);
    }
    out.textContent = lines.join('\n');
  };
  const whoSel = select({ label: 'Who', value: who, options: model.users.map((u) => ({ value: userId(u), label: `${userId(u)} (${u.who})` })), onChange: (v) => ((who = v), explain()) });
  const pathOpts = () => fs.all().filter((n) => n.parent).map((n) => ({ value: pathOf(n), label: pathOf(n) }));
  let pathSel = select({ label: 'Entry', value: pathOf(target), options: pathOpts(), onChange: (v) => ((target = fs.all().find((n) => pathOf(n) === v) ?? fs.root), explain()) });
  const pathHolder = h('div', null, pathSel.el);
  offs.push(
    model.changed.on(() => {
      const cur = pathOf(target);
      const fresh = select({ label: 'Entry', value: cur, options: pathOpts(), onChange: (v) => ((target = fs.all().find((n) => pathOf(n) === v) ?? fs.root), explain()) });
      clear(pathHolder);
      pathHolder.append(fresh.el);
      pathSel = fresh;
      explain();
    }),
  );
  explain();
  const reach = section('Who may reach what: the walk from the root', whoSel.el, pathHolder, out);

  // ---- the commands ------------------------------------------------------------------------------------------------------
  const cmds: [string, string][] = [
    ['login Person Project', 'asks for the password; your working directory is your home, >udd>Project>Person'],
    ['print_wdir (pwd) · change_wdir (cwd) path', 'cwd needs e on every directory on the way, and on the new one'],
    ['list (ls) [path]', 'r on the directory'],
    ['print (pr) path', 'e on each directory on the way, r on the segment'],
    ['create (cr) · create_dir (cd) path', 'a on the directory it goes in; you get rw (rewa on a directory)'],
    ['edm path', 'Input mode until a line of one period; then w writes (w on the segment, or a on the directory for a new one), q quits'],
    ['set_acl (sa) path mode Person.Project', 'w on the directory holding the entry (its list lives there)'],
    ['list_acl (la) · delete_acl (da) path [Person.Project]', 'r (to list) or w (to delete) on the directory holding it'],
    ['delete (dl) path · logout', 'w on the directory holding it'],
  ];
  const commands = section('The commands, and what they ask of the tree', h('table', { style: 'border-collapse:collapse; font-size:13px;' }, cmds.map(([c, d]) => h('tr', null, h('td', { class: 'mono', style: cell }, c), h('td', { style: cell }, d)))));

  // ---- the users ---------------------------------------------------------------------------------------------------------
  const users = section(
    'The users (made up, in Multics’s form)',
    h(
      'table',
      { style: 'border-collapse:collapse; font-size:13px;' },
      h('tr', null, ...['Who', 'Person.Project', 'Password', 'Home'].map((t) => h('th', { style: `${cell} text-align:left;` }, t))),
      model.users.map((u) => h('tr', null, ...[u.who, userId(u), u.password, u.home].map((t) => h('td', { class: 'mono', style: cell }, t)))),
    ),
  );

  // ---- the conventions ---------------------------------------------------------------------------------------------------
  const ex = ['login Adams Alpha', 'print >udd>Alpha>Adams>notes', 'sa note r Cole.Alpha', 'Meet me at the Coop at 5.'];
  const conv = section(
    'Typing at a Model 33',
    h('p', null, 'The Model 33 has only capitals. Multics reads letters as small letters and a letter after a backslash as a capital; # erases the character before it and @ the whole line (a backslash before either makes it plain). What Multics prints comes out in capitals, with a backslash before each real capital.'),
    h(
      'table',
      { style: 'border-collapse:collapse; font-size:13px;' },
      h('tr', null, ...['You type', 'Multics reads', 'and prints'].map((t) => h('th', { style: `${cell} text-align:left;` }, t))),
      ex.map((t) => h('tr', null, h('td', { class: 'mono', style: cell }, typed(t)), h('td', { class: 'mono', style: cell }, canonical(typed(t))), h('td', { class: 'mono', style: cell }, render(t)))),
    ),
  );

  el.append(tree, reach, commands, users, conv);
  return () => {
    for (const off of offs) off();
    void pathSel;
  };
}

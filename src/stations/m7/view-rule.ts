/**
 * v2 on the bench: a 25 cm slide rule lying in front of the computer (the
 * part's view: drag the slide and the cursor), the book of logarithms open
 * behind it, and the worksheet with the rule's settings and reading.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { normalize } from '../../parts/slide-rule/model';
import { buildSlideRuleView, type SlideRuleView } from '../../parts/slide-rule/view';
import type { LogTable } from './logtable';
import type { RuleComputer } from './rule';
import { fmt } from './tables';
import { buildBook } from './view-tables';

export interface RuleView {
  readonly group: THREE.Group;
  readonly rule: SlideRuleView;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildRuleView(stage: Stage, c: RuleComputer, table: LogTable, at: { rule: [number, number, number]; book: [number, number, number]; sheet: [number, number, number] }): RuleView {
  const g = new THREE.Group();
  g.name = 'rule-bench';
  const rv = buildSlideRuleView(stage, c.rule, {
    name: 'slide-rule',
    onSlide: (x) => c.moveSlide(x),
    onCursor: (x) => c.moveCursor(x),
  });
  rv.object.position.set(...at.rule);
  g.add(rv.object);

  const book = buildBook(stage, table);
  book.group.position.set(...at.book);
  book.show(75, null);
  g.add(book.group);

  const sheet = stage.surface({ width: 0.16, height: 0.22, pxPerMetre: 4200, name: 'worksheet' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.rotation.z = -0.05;
  sheet.mesh.position.set(at.sheet[0], 0.0012, at.sheet[2]);
  g.add(sheet.mesh);
  let drawn = '';
  const draw = () => {
    const j = c.job;
    const sig = j ? `${j.done}:${j.a}:${j.b}` : 'none';
    if (sig === drawn) return;
    drawn = sig;
    const { ctx: x, canvas } = sheet;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = '#f3ecd9';
    x.fillRect(0, 0, W, H);
    const lh = H / 15;
    let y = lh * 1.2;
    const line = (t: string, bold = false, color = '#2b2620') => {
      x.fillStyle = color;
      x.font = `${bold ? '600 ' : ''}${Math.round(lh * 0.55)}px Georgia, serif`;
      x.textAlign = 'left';
      x.fillText(t, W * 0.06, y);
      y += lh;
    };
    if (!j) {
      line('(no question yet)', false, '#8a7a5a');
      sheet.update();
      return;
    }
    const na = normalize(j.a);
    const nb = normalize(j.b);
    line(`${fmt(j.a)} × ${fmt(j.b)}`, true);
    line(`= ${na.m.toFixed(4)} × ${nb.m.toFixed(4)} × 10^${na.e + nb.e}`);
    if (j.done >= 1) line(`${j.index} 1 of C over ${na.m.toFixed(3)} on D`);
    if (j.done >= 2) line(`hairline to ${nb.m.toFixed(3)} on C`);
    if (j.done >= 3 && j.reading) line(`D under the hairline: ${j.reading.shown}`, true);
    if (j.done >= 4 && j.product) {
      line(`× 10^${na.e + nb.e + (j.index === 'right' ? 1 : 0)}: about ${fmt(j.product)}`, true, '#7a1e12');
      line(`(the tables: ${fmt(table.multiply(j.a, j.b).product)})`, false, '#6a5a40');
    }
    sheet.update();
  };

  return {
    group: g,
    rule: rv,
    update() {
      rv.update();
      draw();
    },
    setInside(on) {
      rv.setInside(on);
    },
    dispose() {
      rv.dispose();
    },
  };
}

/**
 * The plugboard (control panel): born at C3 (the wiring panel of Hollerith's
 * 1906 tabulator), the program of C4's IBM accounting machines, the same idea
 * as ENIAC's program cables (D7). Import the model from here, the looks from
 * './view' (3D) and './panel2d' (a flat, clickable drawing for a Code lens):
 *
 *   import { PanelLayout, ControlPanel, Plugboard, PULSE } from '../../parts/plugboard';
 *   import { buildPlugboardView } from '../../parts/plugboard/view';
 *   import { mountPanel2D } from '../../parts/plugboard/panel2d';
 *
 * MODEL (./model.ts)
 *   PanelLayout(name, groups, { canConnect })  the machine's hub field: groups of exits and entries laid out in
 *                                    rows ({ id, label, kind, count, at: [col, row], perRow, common,
 *                                    spans, gapEvery, hint }); hub ids are `${group}.${index}` (1-based);
 *                                    `common` joins hubs inside the machine (IBM's common hubs);
 *                                    `canConnect(a, b)` → true, or false or a reason: the wires the machine
 *                                    can't take (ENIAC: a program hub to a digit hub). layout.refusal(a, b)
 *                                    gives the reason (null: fine); connect, load and field leave those out,
 *                                    and both editors say why
 *   ControlPanel(layout, name, job)  a removable board and its wires: connect(a, b) · disconnect(id) ·
 *                                    unplug(hub) · field(aGroup, aFrom, bGroup, bFrom, n) (n wires side by
 *                                    side) · clear · clone · load(pairs) · toJSON/fromJSON · laid / pulled
 *   Plugboard(layout)                the machine's side: insert(panel) · remove() · route(sources) →
 *                                    Routed (at(hub), live(hub), wires()) · joined(hub) · reaches(exit)
 *   PULSE                            a plain impulse; card machines use one bit per punch row
 *
 * VIEW (./view.ts): buildPlugboardView(stage, layout, { panel, editable, live, upright }) — the board lying
 * face up, its hubs and printed labels, the wires as arched cords (colour by length); drag from hub
 * to hub to plug a wire, click a wire to pull it; in the Inside lens the wires that carried an impulse
 * light up. `upright: true` stands it up (face toward +z, first row at the top, origin at its bottom
 * edge), dragging on its own plane; `view.space` is the board's own space (hubLocal's) either way.
 *
 * PANEL2D (./panel2d.ts): mountPanel2D(el, layout, { panel, ... }) — the same board drawn flat in SVG:
 * click a hub, then another, to plug a wire; click a wire to pull it; a form lays a whole field.
 */
export * from './model';
export { spec } from './spec';

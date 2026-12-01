/** Gate 1 dev bench. See model.ts. */
import * as THREE from 'three';
import { defineStation } from '../../contracts/station';
import { mat, glowMaterial } from '../../parts/materials';
import { bitGrid, codeEditor, section, select, slider } from '../../ui/controls';
import { createTestModel, type TestModel } from './model';

export default defineStation<TestModel>({
  id: '_test',
  model: createTestModel,
  view(ctx, model) {
    const { stage, hud } = ctx;
    const battery = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.08), mat('enamel-green'));
    battery.position.set(-0.3, 0.05, 0);
    battery.castShadow = true;
    battery.name = 'battery';
    stage.tagPart(battery, 'battery');

    const keyBase = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.07), mat('walnut'));
    keyBase.position.set(0, 0.01, 0.05);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.018), mat('brass'));
    lever.position.set(0, 0.035, 0.05);
    lever.castShadow = true;
    const key = new THREE.Group();
    key.name = 'key';
    key.add(keyBase, lever);
    stage.tagPart(key, 'key', () => model.state());

    const bulbMat = glowMaterial(0xffc861, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 24, 16), bulbMat);
    bulb.position.set(0.3, 0.08, 0);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 24, 1, true), mat('brass-dark'));
    shade.position.set(0.3, 0.08, 0);
    shade.userData.casing = true;
    const lamp = new THREE.Group();
    lamp.name = 'lamp';
    lamp.add(bulb, shade);
    stage.tagPart(lamp, 'lamp', () => model.state());

    stage.root.add(battery, key, lamp);
    stage.label(key, 'Key (press K or click)', { offset: [0, 0.07, 0] });

    stage.interact(key, {
      onDown: () => model.press(true),
      onUp: () => model.press(false),
    });
    stage.keys.on('k', { down: () => model.press(true), up: () => model.press(false) });

    const p = hud.panel({ title: 'Gate 1 test bench', corner: 'tr' });
    const setCurrent = hud.readout(p, 'Lamp current', '0 A');
    hud.button(p, 'Carry the message through ten steps', () => model.adapter.carry?.(), { primary: true });
    stage.addView('Close', { position: [0, 0.35, 0.55], target: [0, 0.04, 0] });
    stage.setView('Close', false);

    return {
      frame() {
        lever.rotation.z = model.key.closed ? -0.06 : 0;
        bulbMat.emissiveIntensity = model.lamp.brightness * 3;
        setCurrent(`${model.lamp.current.toFixed(3)} A`);
      },
    };
  },
  code: {
    kind: 'configuration',
    // A tour of the shared controls (src/ui/controls.ts), so agents can see them working.
    mount(el, _ctx, model) {
      const loop = section(
        'The loop',
        slider({ label: 'Battery', min: 1, max: 12, step: 0.5, value: model.battery.emf, unit: 'V', onInput: (v) => model.battery.setVolts(v) }).el,
        select({ label: 'Lamp', value: '12', options: [{ value: '12', label: '12 Ω' }], hint: 'A 12 Ω lamp, rated 3 W.', onChange: () => {} }).el,
      );
      const ed = codeEditor({ value: '; the shared code editor\nLOOP  TAD COUNT\n      ISZ COUNT\n      JMP LOOP\nCOUNT, 0', rows: 6 });
      ed.highlight(3);
      ed.mark(4, 'an example mark, as an assembler error would show');
      const card = Array.from({ length: 4 }, (_, r) => Array.from({ length: 16 }, (_, c) => (r * 5 + c) % 7 === 0));
      const grid = bitGrid({ rows: 4, cols: 16, get: (r, c) => card[r][c], onToggle: (r, c) => (card[r][c] = !card[r][c]), rowLabel: (r) => String(r + 1) });
      el.append(loop, section('Shared editors', ed.el, grid.el));
    },
  },
  missions: [
    {
      id: 'ten-steps',
      brief: 'Carry the message through all ten steps (press the button), and light the lamp with the key.',
      goals: [
        { text: 'Light the lamp with the key', done: (c) => c.model.lamp.brightness > 0.5 },
        { text: 'The message is delivered', done: (c) => c.thread.messages.some((m) => m.trail.some((t) => t.step === 'deliver' && t.station === '_test')) },
        { text: 'A reply comes back', done: (c) => !!c.message?.replyTo },
      ],
      wall: { text: (c) => `Ten steps took ${(c.sim.now / 1e6).toFixed(1)} simulated seconds. This is only the test bench.` },
      next: 'm1',
    },
  ],
  then: {
    simplifications: ['This is a dev bench for checking the harness, not a historical machine.'],
    sources: [],
  },
});

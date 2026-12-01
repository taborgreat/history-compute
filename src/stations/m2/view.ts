/**
 * M2's bench: Uruk on the left, Ur on the right, the road between them as a
 * strip map in front.
 *
 *   Uruk: you (the trader, or the scribe) · tokens or a wet tablet · the stylus · the envelope · the seal
 *   the messenger, who carries it                     Ur: the trader who breaks it open
 *                       the road (a strip map, when he is on it)
 *
 * Everything poses from the model: tokens leaving the tray and marks
 * appearing on the envelope; wedges going into the tablet as the stylus dips;
 * the case closing; the envelope crossing to Ur; the shards when it breaks.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView, PersonAction } from '../../contracts/view';
import { formatDuration, sec } from '../../core/time';
import { mat } from '../../parts/materials';
import type { DoOptions, PersonFigureExt } from '../../parts/people';
import { buildEnvelopeView, buildStylusView, buildTabletView, buildToken, readCount, tagTokens, tally, type TabletView } from '../../parts/writing';
import type { TokenKind } from '../../parts/writing/tokens/model';
import { CLOSE_TIME, HANDOFF_TIME, ROUTE, SEAL_TIME, type ClayModel } from './model';
import './m2.css';

type V3 = [number, number, number];

const URUK_SPOT: V3 = [-0.5, 0, 0.04];
const UR_SPOT: V3 = [0.52, 0, 0.04];
const TRAY: V3 = [-0.68, 0, 0.07];
const SEAL_REST: V3 = [-0.37, 0, 0.11];
const SCRIBE: V3 = [-0.52, 0, -0.1];
const MESSENGER_HOME: V3 = [-0.27, 0, -0.12];
const UR_TRADER: V3 = [0.55, 0, -0.1];
const MAP_AT: V3 = [0, 0, 0.43];

function mat2d(w: number, d: number, x: number, z: number): THREE.Mesh {
  // a reed mat: a flat woven-looking slab
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a8894f';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 8) {
    g.fillStyle = i % 16 ? 'rgba(90,64,30,0.25)' : 'rgba(255,240,200,0.12)';
    g.fillRect(i, 0, 4, 256);
    g.fillRect(0, i, 256, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.004, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
  m.position.set(x, 0.002, z);
  m.receiveShadow = true;
  m.name = 'reed mat';
  return m;
}

export function buildClayView(ctx: ViewContext, model: ClayModel): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const v3 = model.version === 'v3';
  const root = new THREE.Group();
  root.name = 'm2';
  stage.root.add(root);
  root.add(mat2d(0.46, 0.34, URUK_SPOT[0] - 0.04, 0.0), mat2d(0.36, 0.3, UR_SPOT[0], 0.0));

  const place = (text: string, at: V3) => {
    const o = new THREE.Object3D();
    o.position.set(...at);
    root.add(o);
    return stage.label(o, text, { className: 'writing-place' });
  };
  const labels = [place(ROUTE.from, [-0.55, 0.36, -0.16]), place(ROUTE.to, [0.55, 0.36, -0.16])];

  // ---- the clay ---------------------------------------------------------------------------------------------------
  const envView = buildEnvelopeView(stage, model.envelope, { name: 'envelope' });
  root.add(envView.object);
  let tabletView: TabletView | null = null;
  if (model.tablet) {
    tabletView = buildTabletView(stage, model.tablet, { name: 'tablet' });
    root.add(tabletView.object);
    stage.interact(tabletView.object, { cursor: 'pointer', onDown: () => model.hold(true), onUp: () => model.hold(false) });
  }
  const stylusView = v3 ? buildStylusView(stage, model.stylus, { name: 'stylus' }) : null;
  if (stylusView) root.add(stylusView.object);

  // the token tray: the tokens still to count out (v1, v2)
  const tray = new THREE.Group();
  tray.name = 'tokens';
  tray.position.set(...TRAY);
  root.add(tray);
  if (!v3) {
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.012, 28), mat('clay-dry'));
    dish.position.y = 0.006;
    dish.receiveShadow = true;
    tray.add(dish);
    tagTokens(stage, tray, () => ({ 'to count out': model.tokenPlan.length - model.tokensIn, 'in the envelope': model.tokensIn }));
    stage.interact(tray, { cursor: 'pointer', onDown: () => model.hold(true), onUp: () => model.hold(false) });
  }
  const trayTokens: THREE.Object3D[] = [];
  let trayPlan = '';
  const syncTray = () => {
    if (v3) return;
    const key = `${model.tokenPlan.join(',')}|${model.tokensIn}`;
    if (key === trayPlan) return;
    trayPlan = key;
    for (const t of trayTokens) tray.remove(t);
    trayTokens.length = 0;
    // the tokens this message needs, then the trader's stock of the other kinds
    const left: TokenKind[] = model.tokenPlan.slice(model.tokensIn);
    const stock: TokenKind[] = (['sheep', 'grain', 'oil', 'labour'] as TokenKind[]).flatMap((k) => (model.tokenPlan.includes(k) ? [] : [k, k, k]));
    [...left, ...stock].forEach((k, i) => {
      const t = buildToken(k);
      const a = i * 2.39996;
      const r = 0.012 + 0.0095 * Math.sqrt(i);
      t.position.set(Math.cos(a) * Math.min(r, 0.06), 0.012, Math.sin(a) * Math.min(r, 0.06));
      t.rotation.y = a;
      tray.add(t);
      trayTokens.push(t);
    });
  };

  // the cylinder seal
  const seal = new THREE.Group();
  seal.name = 'cylinder seal';
  const sealBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.03, 16).rotateZ(Math.PI / 2), mat('stone'));
  sealBody.castShadow = true;
  seal.add(sealBody);
  seal.position.set(SEAL_REST[0], 0.0075, SEAL_REST[2]);
  root.add(seal);
  stage.label(seal, 'cylinder seal', { offset: [0, 0.02, 0], inside: true, className: 'writing-tag' });

  // ---- the people -------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: v3 ? 'the scribe' : 'you (the trader)', role: v3 ? 'scribe' : 'trader', color: v3 ? '#b9a27a' : '#8e6b3a', position: SCRIBE }) as PersonFigureExt;
  // v3: the scribe sits on the ground, on the reed mat, for the work at the clay (a stool would be out of place
  // here), and gets up to give the letter to the messenger
  let scribeSits = v3;
  if (v3) you.setSeated(true, 'ground');
  const messenger = people.figure({ name: 'the messenger', role: 'messenger', position: MESSENGER_HOME }) as PersonFigureExt;
  const farTrader = people.figure({ name: 'the trader at Ur', role: 'trader', color: '#4b5068', position: UR_TRADER }) as PersonFigureExt;
  stage.interact(messenger.object, { cursor: 'pointer', onClick: () => model.send() });
  const doing = new Map<PersonFigureExt, PersonAction>();
  const act = (f: PersonFigureExt, a: PersonAction, opts?: DoOptions) => {
    if (doing.get(f) === a) return;
    doing.set(f, a);
    f.do(a, opts);
  };
  // v3: the scribe's reed follows the model, along the row to the sign under way (0 the row's start, 1 its end;
  // a new row drops back) and into the clay exactly as the stylus goes in
  const reed: DoOptions = {
    drive: () => {
      if (!tabletView || !model.tablet) return 0;
      return Math.min(1, Math.max(0, tabletView.nextSpot().x / model.tablet.width + 0.5));
    },
    down: () => model.stylus.press.at(),
  };
  stage.interact(envView.object, {
    cursor: 'pointer',
    onClick: () => {
      if (model.phase === 'encoded') model.seal();
    },
  });

  let journey: JourneyView | null = null;
  let shownJourney: number | null = null;

  // ---- cameras -------------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0, 0.78, 1.2], target: [0, 0.03, -0.02] });
  stage.addView('Uruk', { position: [-0.3, 0.42, 0.6], target: [-0.47, 0.06, -0.02] });
  stage.addView(v3 ? 'The scribe' : 'The trader', { position: [-0.42, 0.34, 0.42], target: [-0.52, 0.08, -0.02] });
  stage.addView(v3 ? 'The tablet' : 'The envelope', { position: [URUK_SPOT[0] + 0.02, 0.2, URUK_SPOT[2] + 0.16], target: [URUK_SPOT[0], 0.01, URUK_SPOT[2]] });
  if (!v3) stage.addView('The tokens', { position: [TRAY[0] + 0.04, 0.2, TRAY[2] + 0.17], target: [TRAY[0], 0.01, TRAY[2]] });
  stage.addView('The road', { position: [0, 0.42, 1.0], target: [0, 0.0, 0.43] });
  stage.addView('Ur', { position: [0.34, 0.42, 0.62], target: [0.5, 0.06, -0.02] });
  stage.setView('Uruk', false);

  // ---- HUD -----------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: v3 ? 'A letter to Ur' : model.version === 'v2' ? 'Tokens for Ur, marked outside' : 'Tokens for Ur', corner: 'tr', className: 'm2-hud' });
  const signsEl = document.createElement('div');
  signsEl.className = 'm2-hud-signs cuneiform-glyph';
  const translitEl = document.createElement('div');
  translitEl.className = 'm2-hud-translit';
  panel.append(signsEl, translitEl);
  const setWork = hud.readout(panel, v3 ? 'Writing' : 'Counting', '');
  const setClay = v3 ? hud.readout(panel, 'Clay', '') : null;
  const setEnv = hud.readout(panel, 'Envelope', '');
  const setRoad = hud.readout(panel, 'Messenger', '');
  const setUr = hud.readout(panel, 'At Ur', '');
  const hint = document.createElement('div');
  hint.className = 'm2-hint';
  panel.append(hint);
  const btns = document.createElement('div');
  btns.className = 'm2-buttons';
  panel.append(btns);
  const mainBtn = hud.button(btns, '', () => {
    if (model.phase === 'encoding') model.work();
    else if (model.phase === 'encoded') model.seal();
    else if (model.phase === 'sealed') model.send();
  }, { primary: true });
  const breakBtn = hud.button(btns, 'Break it open here', () => model.breakHere(), { title: 'Break the envelope to check what is inside (it can’t then be sent whole)' });
  const allBtn = hud.button(btns, 'Let them do it all', () => model.doAll(), { title: 'The people do every step at their own pace' });

  stage.keys.on(' ', { down: (e) => !e.repeat && model.hold(true), up: () => model.hold(false) });

  // ---- sounds ---------------------------------------------------------------------------------------------------------
  let rate = 1;
  const offs: (() => void)[] = [];
  offs.push(
    model.stylus.pressed.on(() => {
      if (rate < 3) audio.play('thunk', { volume: 0.25, pitch: 1.8 });
    }),
  );
  offs.push(
    model.envelope.changed.on(() => {
      if (rate < 3 && model.envelope.broken) audio.play('thunk', { volume: 0.6, pitch: 0.7 });
    }),
  );

  // ---- every frame ---------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let messengerStage: 'home' | 'to you' | 'leaving' | 'away' | 'arriving' | 'at Ur' = 'home';
  let wasOnRoad = false;
  const tmp = new THREE.Vector3();
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      rate = dt > 0 ? simDt / dt : 1;
      model.refresh();
      syncTray();
      const ph = model.phase;
      const delivered = model.deliveredAt !== null;
      const away = ph === 'on the road';
      const spot = delivered ? UR_SPOT : URUK_SPOT;

      // the clay: at Uruk, gone with the messenger, then at Ur
      envView.object.visible = !away;
      envView.object.position.set(spot[0], v3 ? 0 : model.envelope.size / 2, spot[2]);
      envView.update();
      if (tabletView) {
        tabletView.object.visible = !away;
        tabletView.object.position.set(...spot);
        tabletView.update();
      }
      // the bulla's lid goes on only when closed; till then it is an open bowl beside the tray
      if (stylusView && model.tablet) {
        const writing = ph === 'encoding';
        stylusView.object.visible = writing && !delivered;
        tmp.copy(tabletView!.nextSpot()).add(new THREE.Vector3(...URUK_SPOT));
        stylusView.object.position.copy(tmp);
        stylusView.update();
      }
      // the seal: rolled over the clay in the last moments of closing
      if (ph === 'closing') {
        const closeStart = model.envelope.closedAt ?? null;
        void closeStart;
        seal.position.set(spot[0] + 0.01, (v3 ? 0.028 : model.envelope.size + 0.006), spot[2] + 0.01);
        sealBody.rotation.x += Math.min(simDt, dt * 3) * 2.5;
      } else {
        seal.position.set(SEAL_REST[0], 0.0075, SEAL_REST[2]);
      }

      // the journey map
      if (model.journey && shownJourney !== model.journey.departsAt) {
        shownJourney = model.journey.departsAt;
        journey?.dispose();
        journey = people.journey({ ...model.journey, position: MAP_AT });
      }

      // the people at Uruk
      const busy = model.working.value;
      const sits = v3 && (ph === 'encoding' || ph === 'encoded' || ph === 'closing' || ph === 'sealed' || ph === 'broken early');
      if (sits !== scribeSits) {
        scribeSits = sits;
        you.setSeated(sits, 'ground');
      }
      if (ph === 'encoding' && busy && v3) act(you, 'write', reed);
      else if (ph === 'encoding') act(you, busy ? 'press' : 'idle');
      else if (ph === 'closing') act(you, 'press');
      else if (ph === 'handing') act(you, 'hand-over');
      else if (ph === 'broken early') act(you, 'think');
      else act(you, 'idle');

      // the messenger: comes for it, sets off left, comes in from the right at Ur
      if (ph === 'handing' && messengerStage === 'home') {
        messengerStage = 'to you';
        messenger.walkTo(SCRIBE[0] + 0.14, SCRIBE[2] + 0.04, sec(4));
        act(messenger, 'walk');
      }
      if (messengerStage === 'to you' && !messenger.walking) act(messenger, 'hand-over');
      if (away && !wasOnRoad) {
        messengerStage = 'leaving';
        act(messenger, 'carry');
        messenger.walkTo(-1.2, -0.05, sec(5));
      }
      wasOnRoad = away;
      if (messengerStage === 'leaving' && !messenger.walking) {
        messengerStage = 'away';
        messenger.setVisible(false);
      }
      if (delivered && (messengerStage === 'away' || messengerStage === 'home' || messengerStage === 'leaving')) {
        messengerStage = 'arriving';
        messenger.setVisible(true);
        messenger.walkTo(1.2, -0.05, 0);
        act(messenger, 'carry');
        messenger.walkTo(UR_TRADER[0] - 0.13, UR_TRADER[2] + 0.04, sec(5));
      }
      if (messengerStage === 'arriving' && !messenger.walking) {
        messengerStage = 'at Ur';
        act(messenger, 'hand-over');
      }
      if (messengerStage === 'at Ur' && (ph === 'opening' || ph === 'read')) act(messenger, 'idle');

      // the trader at Ur
      if (ph === 'arrived') act(farTrader, 'hand-over');
      else if (ph === 'opening') act(farTrader, 'press');
      else if (ph === 'read') act(farTrader, v3 ? 'read' : 'think');
      else act(farTrader, 'idle');

      // the HUD
      const wall = performance.now();
      if (wall - hudAt > 100) {
        hudAt = wall;
        if (v3) {
          const done = model.signsDone;
          signsEl.replaceChildren(
            ...model.signPlan.map((s, i) => {
              const sp = document.createElement('span');
              sp.className = i < done ? 'done' : 'todo';
              sp.textContent = s.use.sign.glyph + (i + 1 < model.signPlan.length && model.signPlan[i + 1].word !== s.word ? ' ' : '');
              return sp;
            }),
          );
          translitEl.textContent = model.words.filter((w) => w.word).map((w) => w.word!.translit).join(' ') || 'nothing in the message can be written in these signs';
          const tb = model.tablet!;
          const cur = model.signPlan[done];
          setWork(cur && ph === 'encoding' ? `sign ${done + 1} of ${model.signPlan.length}: ${cur.use.value} (${cur.use.sign.wedges} wedges)` : `${done} signs, ${model.stats().wedges} wedges`);
          const st = tb.state();
          setClay!(st === 'wet' ? `wet · stiffens in ${formatDuration(Math.max(0, tb.workable - tb.age()))}` : st);
        } else {
          const t = tally(model.tokenPlan);
          signsEl.textContent = '';
          translitEl.textContent = t.length ? `${t.map((x) => readCount(x.kind, x.n)).join(', ')}: one token each` : 'no goods counted in this message';
          setWork(`${model.tokensIn} of ${model.tokenPlan.length} tokens${model.version === 'v2' ? `, ${model.envelope.outsideTokens.length} pressed outside` : ''}`);
        }
        const env = model.envelope;
        setEnv(env.broken ? `broken open by ${env.brokenBy}` : env.closed ? 'sealed' : ph === 'closing' ? 'closing it…' : 'open');
        const j = model.journey;
        setRoad(
          ph === 'handing'
            ? 'coming for it'
            : j && model.deliveredAt === null
              ? `on the road: ${formatDuration(Math.max(0, j.arrivesAt - sim.now))} to Ur`
              : model.deliveredAt !== null
                ? `delivered after ${formatDuration(j!.arrivesAt - j!.departsAt)}`
                : 'waiting',
        );
        setUr(model.readAtFarEnd !== null ? `“${model.readAtFarEnd}”${model.checked === true ? ' · the outside matched' : model.checked === false ? ' · the outside did NOT match' : ''}` : ph === 'opening' ? 'breaking it open…' : ph === 'arrived' ? (model.outsideRead ? `the outside says ${model.outsideRead}` : 'it has come') : '—');
        const nothing = v3 ? model.signPlan.length === 0 : model.tokenPlan.length === 0;
        mainBtn.style.display = !nothing && (ph === 'encoding' || ph === 'encoded' || ph === 'sealed') ? '' : 'none';
        mainBtn.textContent = ph === 'encoding' ? (v3 ? 'Press a wedge (space)' : 'Count out a token (space)') : ph === 'encoded' ? (v3 ? 'Wrap it in its envelope and seal it' : 'Close the envelope and seal it') : 'Give it to the messenger';
        breakBtn.style.display = ph === 'sealed' ? '' : 'none';
        allBtn.style.display = !nothing && (ph === 'encoding' || ph === 'encoded' || ph === 'sealed') ? '' : 'none';
        hint.textContent = nothing
          ? v3
            ? 'Nothing in your message can be written in these signs.'
            : 'Your message counts no goods, and tokens can only say how many of what. Write one that does, like “ten sheep owed”, in the Message tab.'
          : ph === 'encoding'
            ? v3
              ? model.tablet!.takesSigns
                ? 'Hold the space bar, or press on the tablet: the reed goes in wedge by wedge.'
                : 'The clay has stiffened: no new signs will take. Start again with fresh clay (⟲).'
              : 'Hold the space bar, or press on the tokens, to count them into the envelope.'
            : ph === 'encoded'
              ? 'Done. Close it up and roll your seal over it.'
              : ph === 'closing'
                ? `Closing the clay round it (${formatDuration(CLOSE_TIME)}), then the seal (${formatDuration(SEAL_TIME)}).`
                : ph === 'sealed'
                  ? 'Sealed. Click the messenger, or the button, to send it.'
                  : ph === 'handing'
                    ? `The messenger takes it and sets out (${formatDuration(HANDOFF_TIME)}).`
                    : ph === 'on the road'
                      ? 'Run the clock at 1 h/s or 1 day/s while he walks.'
                      : ph === 'broken early'
                        ? 'You broke it open: it can’t go now. Start again (⟲) for a whole one.'
                        : '';
      }
    },
    dispose() {
      for (const off of offs) off();
      journey?.dispose();
      envView.dispose();
      tabletView?.dispose();
      stylusView?.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

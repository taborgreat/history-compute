/**
 * The Stage: the 3D bench every station builds on. Owned by the lead.
 *
 * Units are METRES. The table top is at y = 0, centred on the origin, x to the
 * right, z toward the viewer. Put station content in `stage.root`.
 *
 * What it gives a station:
 *  - interact(obj, handlers)    press / release / click / drag / hover on any object
 *  - keys.on(key, {down, up})   keyboard while the bench has focus
 *  - label(obj, text)           a floating HTML label (`occlude: true`: it hides while something solid is in front of it)
 *  - tagPart(obj, partId)       clicking it in the Inside lens shows the part's rule card
 *  - casing objects             obj.userData.casing = true → see-through in the Inside lens
 *  - onMode(cb)                 'use' | 'inside'
 *  - addView / setView          named camera positions ("The relay")
 *  - glow(names)                the version-switch glow
 *  - surface(...)               a canvas drawn onto a plane: paper, screens, chalkboards
 *  - onFrame(cb)                per-frame hook (wall dt, sim now)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Emitter, type Unsub } from '../core/emitter';
import { mat } from '../parts/materials';

export type StageMode = 'use' | 'inside';

export interface StageEvent {
  object: THREE.Object3D;
  point: THREE.Vector3;
  uv: THREE.Vector2 | null;
  native: PointerEvent;
}

export interface StageDragEvent extends StageEvent {
  /** Pointer movement since the last drag event, in CSS pixels. */
  dx: number;
  dy: number;
  /** Where the pointer ray meets the drag plane (horizontal through the press point by default). */
  planePoint: THREE.Vector3 | null;
}

export interface InteractHandlers {
  cursor?: string;
  /** 'horizontal' (default) or 'vertical' (facing the camera) plane for planePoint while dragging. */
  dragPlane?: 'horizontal' | 'vertical';
  onDown?(e: StageEvent): void;
  onUp?(e: StageEvent): void;
  onClick?(e: StageEvent): void;
  onDrag?(e: StageDragEvent): void;
  onHover?(over: boolean): void;
  /** Every pointer move over the object while not pressed (which hub of a plugboard is under the pointer). */
  onMove?(e: StageEvent): void;
  /**
   * false: a click here is the machine's own (aiming a light gun at the scope,
   * pressing a key) and doesn't open the part card in Inside. Default true.
   */
  card?: boolean;
}

export interface KeyHandlers {
  down?(e: KeyboardEvent): void;
  up?(e: KeyboardEvent): void;
  /**
   * true: also get keys typed with Ctrl held (a terminal's control characters:
   * ^D, ^C, ^U, ^S), with `e.ctrlKey` set. Without it a Ctrl key never reaches
   * you. Ctrl+R (reload) and Ctrl+Shift keys (dev tools) stay the browser's.
   */
  ctrl?: boolean;
}

export interface CanvasSurface {
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  /** Call after drawing to upload the canvas. */
  update(): void;
  /** Canvas pixel coordinates for a uv from a StageEvent. */
  toPixels(uv: THREE.Vector2): { x: number; y: number };
}

export interface CameraView {
  position: [number, number, number];
  target: [number, number, number];
  /** How close the camera may be pulled in while this view is chosen, m (default 0.15; a 3 cm chip wants about 0.03). */
  minDistance?: number;
}

export interface PartClick {
  partId: string;
  object: THREE.Object3D;
  state?: () => Record<string, unknown>;
  /** Name and rule for a thing only this Bench has (no registry entry). */
  info?: { name: string; rule: string };
}

interface Registered {
  obj: THREE.Object3D;
  h: InteractHandlers;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer | null;
  readonly controls: OrbitControls | null;
  /** Station content goes here; cleared on dispose. */
  readonly root = new THREE.Group();
  /** The workbench (hide it for stations set elsewhere: a landscape, a room). */
  readonly table: THREE.Group;
  /** DOM overlay above the canvas for HUD panels. */
  readonly hud: HTMLElement;
  /** Fires when a tagged part is clicked in the Inside lens. */
  readonly partClicked = new Emitter<PartClick>();
  readonly webgl: boolean;

  private readonly el: HTMLElement;
  private readonly canvasWrap: HTMLElement;
  private readonly labels: CSS2DRenderer;
  private _mode: StageMode = 'use';
  private readonly modeE = new Emitter<StageMode>();
  private readonly frameE = new Emitter<{ dt: number; now: number }>();
  private readonly registered: Registered[] = [];
  private readonly keyHandlers = new Map<string, Set<KeyHandlers>>();
  private readonly views = new Map<string, CameraView>();
  private readonly raycaster = new THREE.Raycaster();
  /** Labels made with `occlude: true`: checked a few a frame, hidden while something solid is in front of them. */
  private readonly occluding: { lo: CSS2DObject; el: HTMLElement; hidden: boolean }[] = [];
  private readonly occlusionRay = new THREE.Raycaster();
  private occlusionNext = 0;
  private readonly pointer = new THREE.Vector2();
  private hovered: Registered | null = null;
  private pressed: { reg: Registered; x: number; y: number; lastX: number; lastY: number; plane: THREE.Plane; moved: boolean } | null = null;
  private camAnim: { from: CameraView; to: CameraView; t: number; dur: number } | null = null;
  private glows: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; until: number; start: number }[] = [];
  private ghosted = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private disposers: Array<() => void> = [];
  private resizeObs: ResizeObserver | null = null;
  private focused = true;

  constructor(container: HTMLElement) {
    this.el = container;
    this.el.classList.add('stage');
    this.canvasWrap = document.createElement('div');
    this.canvasWrap.className = 'stage-canvas';
    this.el.appendChild(this.canvasWrap);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
    this.camera.position.set(0, 0.75, 1.25);

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      renderer = null;
    }
    this.renderer = renderer;
    this.webgl = !!renderer;

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'stage-labels';

    this.hud = document.createElement('div');
    this.hud.className = 'stage-hud';

    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      this.canvasWrap.appendChild(renderer.domElement);
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.55;
      pmrem.dispose();
    } else {
      const msg = document.createElement('div');
      msg.className = 'stage-nogl';
      msg.textContent = 'This Bench needs WebGL to show the machine in 3D. The lenses below still work.';
      this.canvasWrap.appendChild(msg);
    }
    this.canvasWrap.appendChild(this.labels.domElement);
    this.el.appendChild(this.hud);

    this.scene.background = new THREE.Color(0x15130f);
    this.scene.fog = new THREE.Fog(0x15130f, 6, 14);
    this.addLights();
    this.table = this.buildTable();
    this.scene.add(this.table);
    this.scene.add(this.root);

    if (renderer) {
      const controls = new OrbitControls(this.camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 0.08, 0);
      controls.minDistance = 0.15;
      controls.maxDistance = 6;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.screenSpacePanning = true;
      this.controls = controls;
      this.bindPointer(renderer.domElement);
    } else {
      this.controls = null;
    }
    this.bindKeys();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.el);
    this.resize();
    this.addView('Overview', { position: [0, 0.75, 1.25], target: [0, 0.08, 0] });
  }

  // --- modes -----------------------------------------------------------------
  get mode(): StageMode {
    return this._mode;
  }

  setMode(m: StageMode): void {
    if (m === this._mode) return;
    this._mode = m;
    this.applyCasings();
    this.el.dataset.mode = m;
    this.modeE.emit(m);
  }

  onMode(fn: (m: StageMode) => void): Unsub {
    return this.modeE.on(fn);
  }

  /** Make every object tagged `userData.casing` see-through in Inside mode (call after adding casings later). */
  applyCasings(): void {
    const inside = this._mode === 'inside';
    this.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      let casing = false;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.casing) casing = true;
      if (casing) this.ghost(o as THREE.Mesh, inside);
    });
  }

  /** Make one mesh see-through (true) or restore it (false). */
  ghost(mesh: THREE.Mesh, on: boolean, opacity = 0.12): void {
    if (on) {
      if (this.ghosted.has(mesh)) return;
      this.ghosted.set(mesh, mesh.material);
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = opacity;
        c.depthWrite = false;
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
      mesh.castShadow = false;
    } else {
      const orig = this.ghosted.get(mesh);
      if (!orig) return;
      disposeMaterial(mesh.material);
      mesh.material = orig;
      mesh.castShadow = true;
      this.ghosted.delete(mesh);
    }
  }

  // --- interaction -----------------------------------------------------------
  /** Make an object (and its children) respond to the pointer. */
  interact(obj: THREE.Object3D, h: InteractHandlers): Unsub {
    const reg = { obj, h };
    this.registered.push(reg);
    return () => {
      const i = this.registered.indexOf(reg);
      if (i >= 0) this.registered.splice(i, 1);
    };
  }

  /**
   * Tag an object as a part: in the Inside lens, clicking it shows the part's
   * rule card. Library parts take their name and rule from the registry; for a
   * thing only this Bench has (M4's water clock), pass `info` with its own.
   */
  tagPart(obj: THREE.Object3D, partId: string, state?: () => Record<string, unknown>, info?: { name: string; rule: string }): void {
    obj.userData.partId = partId;
    if (state) obj.userData.partState = state;
    if (info) obj.userData.partInfo = info;
  }

  /**
   * Keyboard while the bench has focus (not while typing in a text field).
   * `key` is e.key ('a', ' ', 'Enter'), or '*' for every key (the wildcard). To
   * bind the asterisk key itself, use the wildcard and check `e.key === '*'`.
   */
  keys = {
    on: (key: string, h: KeyHandlers): Unsub => {
      let set = this.keyHandlers.get(key);
      if (!set) this.keyHandlers.set(key, (set = new Set()));
      set.add(h);
      return () => set!.delete(h);
    },
  };

  /** Whether keyboard events reach the stage (the shell turns this off while a text field has focus). */
  setFocused(f: boolean): void {
    this.focused = f;
  }

  // --- labels, views, glow -----------------------------------------------------
  label(
    obj: THREE.Object3D,
    text: string,
    /** `occlude: true`: the label hides while something solid on the stage stands between it and the camera (CSS2D labels otherwise show through everything). */
    opts: { offset?: [number, number, number]; className?: string; inside?: boolean; occlude?: boolean } = {},
  ): { el: HTMLElement; object: CSS2DObject; set(text: string): void; setVisible(v: boolean): void; dispose(): void } {
    const el = document.createElement('div');
    el.className = 'stage-label' + (opts.className ? ' ' + opts.className : '') + (opts.inside ? ' inside-only' : '');
    el.textContent = text;
    const lo = new CSS2DObject(el);
    const [x, y, z] = opts.offset ?? [0, 0.05, 0];
    lo.position.set(x, y, z);
    obj.add(lo);
    const occ = opts.occlude ? { lo, el, hidden: false } : null;
    if (occ) this.occluding.push(occ);
    return {
      el,
      object: lo,
      set: (t: string) => {
        el.textContent = t;
      },
      // the label renderer sets display every frame from the object's visibility
      setVisible: (v: boolean) => {
        lo.visible = v;
      },
      dispose: () => {
        obj.remove(lo);
        el.remove();
        if (occ) {
          const i = this.occluding.indexOf(occ);
          if (i >= 0) this.occluding.splice(i, 1);
        }
      },
    };
  }

  /** A few occluding labels a frame, in turn: each hides while something solid is between its anchor and the camera. */
  private checkOcclusion(): void {
    const list = this.occluding;
    if (!list.length) return;
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const at = new THREE.Vector3();
    const skip = (m: THREE.Object3D) => this._mode === 'inside' && this.ghosted.has(m as THREE.Mesh);
    for (let k = 0; k < Math.min(list.length, OCCLUSION_CHECKS_PER_FRAME); k++) {
      const item = list[this.occlusionNext++ % list.length];
      const hidden = pointOccluded(this.occlusionRay, eye, item.lo.getWorldPosition(at), [this.root], { skip });
      if (hidden === item.hidden) continue;
      item.hidden = hidden;
      // the label renderer owns `display`; visibility is ours
      item.el.style.visibility = hidden ? 'hidden' : '';
    }
  }

  addView(name: string, v: CameraView): void {
    this.views.set(name, v);
  }

  get viewNames(): string[] {
    return [...this.views.keys()];
  }

  /** The camera view last chosen. */
  currentView = 'Overview';

  setView(name: string, animate = true): void {
    const v = this.views.get(name);
    if (!v) return;
    this.currentView = name;
    if (this.controls) this.controls.minDistance = v.minDistance ?? 0.15;
    const from: CameraView = {
      position: this.camera.position.toArray() as [number, number, number],
      target: (this.controls?.target.toArray() ?? [0, 0, 0]) as [number, number, number],
    };
    if (!animate) {
      this.applyView(v);
      return;
    }
    this.camAnim = { from, to: v, t: 0, dur: 0.7 };
  }

  /** Point the camera so the object fills the view. */
  frame(obj: THREE.Object3D, opts: { margin?: number; elevation?: number } = {}): CameraView {
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.02) * (opts.margin ?? 1.3);
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const elev = opts.elevation ?? 0.55;
    const pos = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev)).multiplyScalar(dist).add(center);
    const v: CameraView = { position: pos.toArray() as [number, number, number], target: center.toArray() as [number, number, number] };
    return v;
  }

  /**
   * Glow objects for a moment (the version switch). Targets are objects or
   * names; a name matches obj.name or obj.userData.partId anywhere under root.
   */
  glow(targets: Array<string | THREE.Object3D>, ms = 2200): void {
    const objs: THREE.Object3D[] = [];
    for (const t of targets) {
      if (typeof t !== 'string') objs.push(t);
      else this.root.traverse((o) => (o.name === t || o.userData.partId === t) && objs.push(o));
    }
    const now = performance.now();
    for (const o of objs) {
      o.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh || this.glows.some((g) => g.mesh === mesh)) return;
        const original = mesh.material;
        const mats = (Array.isArray(original) ? original : [original]).map((x) => {
          const c = x.clone() as THREE.MeshStandardMaterial;
          if ('emissive' in c) c.emissive = new THREE.Color(0xffc861);
          return c;
        });
        mesh.material = Array.isArray(original) ? mats : mats[0];
        this.glows.push({ mesh, original, until: now + ms, start: now });
      });
    }
  }

  // --- surfaces -----------------------------------------------------------------
  /** A canvas drawn onto a plane (lying flat on the table unless rotated): paper, screens, chalkboards. */
  surface(opts: {
    width: number;
    height: number;
    pxPerMetre?: number;
    emissive?: boolean;
    name?: string;
    /** Nearest-neighbour filtering: every canvas pixel stays a sharp square (bit-exact screens, dot grids). */
    crisp?: boolean;
  }): CanvasSurface {
    const ppm = opts.pxPerMetre ?? 2000;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(opts.width * ppm));
    canvas.height = Math.max(2, Math.round(opts.height * ppm));
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer?.capabilities.getMaxAnisotropy() ?? 1;
    if (opts.crisp) {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
    }
    const material = opts.emissive
      ? new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
      : new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.width, opts.height), material);
    mesh.name = opts.name ?? 'surface';
    mesh.receiveShadow = true;
    return {
      mesh,
      canvas,
      ctx,
      texture,
      update: () => {
        texture.needsUpdate = true;
      },
      toPixels: (uv) => ({ x: uv.x * canvas.width, y: (1 - uv.y) * canvas.height }),
    };
  }

  // --- frame loop (driven by the bench shell) ---------------------------------------
  onFrame(fn: (dt: number, now: number) => void): Unsub {
    return this.frameE.on(({ dt, now }) => fn(dt, now));
  }

  /** @internal Called by the shell every animation frame. */
  frameTick(dt: number, simNow: number): void {
    // one broken frame handler must not stop the bench from drawing
    this.frameE.emitSafe({ dt, now: simNow });
    if (this.camAnim) {
      const a = this.camAnim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const u = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2;
      const lerp3 = (p: number[], q: number[]) => p.map((x, i) => x + (q[i] - x) * u) as [number, number, number];
      this.applyView({ position: lerp3(a.from.position, a.to.position), target: lerp3(a.from.target, a.to.target) });
      if (a.t >= 1) this.camAnim = null;
    }
    if (this.glows.length) {
      const now = performance.now();
      this.glows = this.glows.filter((g) => {
        const done = now >= g.until;
        const mats = Array.isArray(g.mesh.material) ? g.mesh.material : [g.mesh.material];
        if (done) {
          for (const m of mats) m.dispose();
          g.mesh.material = g.original;
          return false;
        }
        const u = (now - g.start) / (g.until - g.start);
        const pulse = (0.5 + 0.5 * Math.sin(u * Math.PI * 6)) * (1 - u);
        for (const m of mats) if ('emissiveIntensity' in m) (m as THREE.MeshStandardMaterial).emissiveIntensity = 0.15 + pulse * 0.9;
        return true;
      });
    }
    this.controls?.update();
    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
      this.checkOcclusion();
      this.labels.render(this.scene, this.camera);
    }
  }

  /**
   * @internal Called by the shell between sessions (version switch, reset):
   * removes all station content and every handler a station registered, so a
   * station never has to unsubscribe from the stage itself.
   */
  resetSession(): void {
    for (const c of [...this.root.children]) {
      c.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
      });
      this.root.remove(c);
      disposeTree(c);
    }
    this.registered.length = 0;
    this.occluding.length = 0;
    this.keyHandlers.clear();
    this.frameE.clear();
    this.modeE.clear();
    this.ghosted.clear();
    this.glows = [];
    this.hovered = null;
    this.pressed = null;
    if (this.controls) this.controls.enabled = true;
    for (const k of [...this.views.keys()]) if (k !== 'Overview') this.views.delete(k);
    if (!this.views.has(this.currentView)) this.currentView = 'Overview';
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.resizeObs?.disconnect();
    this.controls?.dispose();
    disposeTree(this.root);
    disposeTree(this.table);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.el.innerHTML = '';
    this.modeE.clear();
    this.frameE.clear();
    this.partClicked.clear();
  }

  // --- internals ----------------------------------------------------------------------
  private applyView(v: CameraView): void {
    this.camera.position.set(...v.position);
    this.controls?.target.set(...v.target);
    this.camera.lookAt(...v.target);
  }

  private resize(): void {
    const w = Math.max(1, this.el.clientWidth);
    const h = Math.max(1, this.el.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer?.setSize(w, h, false);
    if (this.renderer) {
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
    }
    this.labels.setSize(w, h);
  }

  private addLights(): void {
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x2a2218, 0.55);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe7c4, 2.2);
    key.position.set(1.6, 3.2, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -1.6;
    key.shadow.camera.right = 1.6;
    key.shadow.camera.top = 1.2;
    key.shadow.camera.bottom = -1.2;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 8;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.01;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xbcd2ff, 0.5);
    fill.position.set(-2, 1.5, -1);
    this.scene.add(fill);
  }

  private buildTable(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'table';
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 1.4), woodTableMaterial());
    top.position.y = -0.03;
    top.receiveShadow = true;
    g.add(top);
    const legGeo = new THREE.BoxGeometry(0.07, 0.75, 0.07);
    for (const [x, z] of [
      [-1.2, -0.6],
      [1.2, -0.6],
      [-1.2, 0.6],
      [1.2, 0.6],
    ]) {
      const leg = new THREE.Mesh(legGeo, mat('walnut'));
      leg.position.set(x, -0.435, z);
      g.add(leg);
    }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x221d18, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.81;
    floor.receiveShadow = true;
    g.add(floor);
    return g;
  }

  private hit(ev: PointerEvent, list: THREE.Object3D[]): THREE.Intersection | null {
    const r = (this.renderer as THREE.WebGLRenderer).domElement.getBoundingClientRect();
    this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(list, true);
    // skip see-through casings so you can reach the parts inside
    for (const h of hits) {
      if (!h.object.visible) continue;
      if (this._mode === 'inside' && this.ghosted.has(h.object as THREE.Mesh)) continue;
      return h;
    }
    return null;
  }

  private findReg(obj: THREE.Object3D): Registered | null {
    for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
      const r = this.registered.find((x) => x.obj === o);
      if (r) return r;
    }
    return null;
  }

  private findPart(obj: THREE.Object3D): THREE.Object3D | null {
    for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (o.userData.partId) return o;
    return null;
  }

  private bindPointer(dom: HTMLCanvasElement): void {
    const down = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const h = this.hit(ev, [this.root]);
      if (!h) return;
      const reg = this.findReg(h.object);
      const part = this.findPart(h.object);
      if (reg) {
        if (this.controls) this.controls.enabled = false;
        dom.setPointerCapture(ev.pointerId);
        const normal =
          reg.h.dragPlane === 'vertical'
            ? this.camera.getWorldDirection(new THREE.Vector3()).negate()
            : new THREE.Vector3(0, 1, 0);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, h.point);
        this.pressed = { reg, x: ev.clientX, y: ev.clientY, lastX: ev.clientX, lastY: ev.clientY, plane, moved: false };
        reg.h.onDown?.({ object: h.object, point: h.point, uv: h.uv ?? null, native: ev });
      } else if (part && this._mode === 'inside') {
        this.pressed = null;
        this.partClicked.emit({ partId: part.userData.partId, object: part, state: part.userData.partState, info: part.userData.partInfo });
      }
    };
    const move = (ev: PointerEvent) => {
      if (this.pressed) {
        const p = this.pressed;
        const dx = ev.clientX - p.lastX;
        const dy = ev.clientY - p.lastY;
        p.lastX = ev.clientX;
        p.lastY = ev.clientY;
        if (Math.abs(ev.clientX - p.x) + Math.abs(ev.clientY - p.y) > 4) p.moved = true;
        if (p.reg.h.onDrag) {
          const r = dom.getBoundingClientRect();
          this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
          this.raycaster.setFromCamera(this.pointer, this.camera);
          const planePoint = this.raycaster.ray.intersectPlane(p.plane, new THREE.Vector3());
          p.reg.h.onDrag({ object: p.reg.obj, point: planePoint ?? new THREE.Vector3(), uv: null, native: ev, dx, dy, planePoint });
        }
        return;
      }
      const h = this.hit(ev, [this.root]);
      const reg = h ? this.findReg(h.object) : null;
      const part = h && this._mode === 'inside' ? this.findPart(h.object) : null;
      if (reg !== this.hovered) {
        this.hovered?.h.onHover?.(false);
        this.hovered = reg;
        reg?.h.onHover?.(true);
      }
      if (reg?.h.onMove && h) reg.h.onMove({ object: h.object, point: h.point, uv: h.uv ?? null, native: ev });
      dom.style.cursor = reg ? (reg.h.cursor ?? 'pointer') : part ? 'help' : '';
    };
    const up = (ev: PointerEvent) => {
      const p = this.pressed;
      if (!p) return;
      this.pressed = null;
      if (this.controls) this.controls.enabled = true;
      try {
        dom.releasePointerCapture(ev.pointerId);
      } catch {
        /* already released */
      }
      const h = this.hit(ev, [this.root]);
      const e: StageEvent = { object: p.reg.obj, point: h?.point ?? new THREE.Vector3(), uv: h?.uv ?? null, native: ev };
      p.reg.h.onUp?.(e);
      if (!p.moved) {
        p.reg.h.onClick?.(e);
        if (this._mode === 'inside' && h && p.reg.h.card !== false) {
          const part = this.findPart(h.object);
          if (part) this.partClicked.emit({ partId: part.userData.partId, object: part, state: part.userData.partState, info: part.userData.partInfo });
        }
      }
    };
    dom.addEventListener('pointerdown', down);
    dom.addEventListener('pointermove', move);
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    this.disposers.push(() => {
      dom.removeEventListener('pointerdown', down);
      dom.removeEventListener('pointermove', move);
      dom.removeEventListener('pointerup', up);
      dom.removeEventListener('pointercancel', up);
    });
  }

  private bindKeys(): void {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    const dispatch = (e: KeyboardEvent, kind: 'down' | 'up') => {
      if (!this.focused || typing(e) || e.metaKey || e.altKey) return;
      // Ctrl keys go only to handlers that asked for them (terminals); reload and dev tools stay the browser's
      const ctrl = e.ctrlKey;
      if (ctrl && (e.shiftKey || e.key.toLowerCase() === 'r')) return;
      // '*' is the wildcard; when the key pressed IS '*', the two lookups are the
      // same set and must run once, not twice (a wildcard handler checks e.key itself)
      const sets = e.key === '*' ? [this.keyHandlers.get('*')] : [this.keyHandlers.get(e.key), this.keyHandlers.get('*')];
      let handled = false;
      for (const set of sets) {
        if (!set) continue;
        for (const h of set) {
          if (ctrl && !h.ctrl) continue;
          const fn = kind === 'down' ? h.down : h.up;
          if (fn) {
            fn(e);
            handled = true;
          }
        }
      }
      // never take the browser's own keys (reload, dev tools, focus, escape) away from the person
      if (handled && !/^F\d{1,2}$/.test(e.key) && e.key !== 'Tab' && e.key !== 'Escape') e.preventDefault();
    };
    const kd = (e: KeyboardEvent) => dispatch(e, 'down');
    const ku = (e: KeyboardEvent) => dispatch(e, 'up');
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.disposers.push(() => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    });
  }
}

// --- helpers shared by parts and stations ---------------------------------------------

/** Occluding labels checked a frame (each is one ray): with twenty of them, each is looked at every ten frames. */
const OCCLUSION_CHECKS_PER_FRAME = 2;

/** Every material of a mesh lets the eye through: invisible, or transparent and not nearly opaque (glass, a pick shape, a ghosted casing's copy). */
function seeThrough(m: THREE.Material | THREE.Material[]): boolean {
  return (Array.isArray(m) ? m : [m]).every((x) => !x.visible || (x.transparent && x.opacity < 0.95));
}

/**
 * Is `point` hidden from `eye` by something solid under `roots`? A mesh counts if it and every
 * parent are visible, its material isn't see-through, `skip` doesn't leave it out (a casing ghosted in
 * Inside), and it stands in front of the point by more than `tolerance` (default 1 cm), so a label
 * anchored on an object's own surface isn't hidden by that surface. For `label(…, { occlude: true })`;
 * no rendering needed (pure geometry), so it can be tested headless.
 */
export function pointOccluded(
  raycaster: THREE.Raycaster,
  eye: THREE.Vector3,
  point: THREE.Vector3,
  roots: THREE.Object3D[],
  o: { tolerance?: number; skip?: (m: THREE.Object3D) => boolean } = {},
): boolean {
  const dir = point.clone().sub(eye);
  const dist = dir.length();
  const far = dist - (o.tolerance ?? 0.01);
  if (far <= 0) return false;
  raycaster.set(eye, dir.divideScalar(dist));
  raycaster.near = 0;
  raycaster.far = far;
  for (const h of raycaster.intersectObjects(roots, true)) {
    const m = h.object as THREE.Mesh;
    if (!m.isMesh) continue;
    let shown = true;
    for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) shown = false;
    if (!shown || seeThrough(m.material) || o.skip?.(m)) continue;
    return true;
  }
  return false;
}

export function disposeMaterial(m: THREE.Material | THREE.Material[]): void {
  for (const x of Array.isArray(m) ? m : [m]) {
    for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
    x.dispose();
  }
}

/** Dispose geometries, owned materials and textures under an object. Shared library materials are kept. */
export function disposeTree(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (m && !isLibraryMaterial(m)) disposeMaterial(m);
    }
  });
}

function isLibraryMaterial(m: THREE.Material): boolean {
  return !!m.name && mat(m.name) === m;
}

let woodTex: THREE.CanvasTexture | null = null;
function woodTableMaterial(): THREE.MeshStandardMaterial {
  if (!woodTex) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#7a5434';
    g.fillRect(0, 0, c.width, c.height);
    // planks
    for (let p = 0; p < 6; p++) {
      const y0 = (p * c.height) / 6;
      const tone = 0.9 + ((p * 37) % 10) / 50;
      g.fillStyle = `rgba(${Math.round(122 * tone)},${Math.round(84 * tone)},${Math.round(52 * tone)},1)`;
      g.fillRect(0, y0, c.width, c.height / 6);
      // grain
      for (let i = 0; i < 70; i++) {
        const y = y0 + ((i * 53 + p * 17) % (c.height / 6));
        g.strokeStyle = `rgba(40,24,12,${0.05 + ((i * 7) % 10) / 120})`;
        g.lineWidth = 1 + ((i * 3) % 3);
        g.beginPath();
        g.moveTo(0, y);
        for (let x = 0; x <= c.width; x += 32) g.lineTo(x, y + Math.sin((x + i * 40) / 90) * 3);
        g.stroke();
      }
      g.fillStyle = 'rgba(20,12,6,0.55)';
      g.fillRect(0, y0, c.width, 2);
    }
    woodTex = new THREE.CanvasTexture(c);
    woodTex.colorSpace = THREE.SRGBColorSpace;
    woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  }
  return new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62, metalness: 0 });
}

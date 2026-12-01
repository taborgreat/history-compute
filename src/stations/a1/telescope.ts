/**
 * The telescope: what one tower's stationnaire sees of his neighbour. A second
 * camera renders the scene into a render target every frame; the picture is
 * shown in a round eyepiece fixed to the corner of the view (a disc parented
 * to the main camera, drawn over everything). Fog at either tower turns the
 * eyepiece grey: the scene is drawn for it with thick fog.
 *
 * The real telescopes were 30 to 65 power, fixed in wooden housings aimed at
 * the neighbouring towers; at 10–15 km the 4.6 m regulator nearly filled the
 * field. On the bench the eyepiece frames the neighbour's arms the same way.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';

const EYEPIECE_PX = 176;
const MARGIN_PX = 16;

export class Telescope {
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.004, 30);
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly disc: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly holder = new THREE.Group();
  private readonly label: ReturnType<Stage['label']>;
  private readonly fogThick = new THREE.Fog(0xd9dcdd, 0.01, 0.16);
  private fogged = false;
  private cameraWasInScene: boolean;
  private enabled = true;
  /** Pixels from the left edge of the view to the eyepiece (moved right to keep clear of a panel). */
  leftPx = MARGIN_PX;

  constructor(private readonly stage: Stage) {
    this.rt = new THREE.WebGLRenderTarget(384, 384);
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const discMat = new THREE.MeshBasicMaterial({ map: this.rt.texture, depthTest: false, depthWrite: false, transparent: true });
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64), discMat);
    this.disc.renderOrder = 1000;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8a6a2c, depthTest: false, depthWrite: false, transparent: true });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.09, 64), ringMat);
    this.ring.renderOrder = 1001;
    this.holder.add(this.disc, this.ring);
    this.holder.name = 'telescope-eyepiece';
    // the eyepiece rides on the main camera, so it never lags the view
    this.cameraWasInScene = stage.camera.parent === stage.scene;
    if (!this.cameraWasInScene) stage.scene.add(stage.camera);
    stage.camera.add(this.holder);
    const anchor = new THREE.Object3D();
    anchor.position.set(0, -1.18, 0);
    this.holder.add(anchor);
    this.label = stage.label(anchor, '', { className: 'a1-eyepiece-label' });
  }

  /** Aim from one point to another (world space); fogged turns the view to grey. */
  aim(from: THREE.Vector3, to: THREE.Vector3, fogged: boolean, span: number): void {
    this.camera.position.copy(from);
    this.camera.lookAt(to);
    const dist = from.distanceTo(to);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((span / 2) / Math.max(0.01, dist)));
    this.camera.updateProjectionMatrix();
    this.fogged = fogged;
  }

  setLabel(text: string): void {
    this.label.set(text);
  }

  setVisible(on: boolean): void {
    this.enabled = on;
    this.holder.visible = on;
    this.label.el.style.display = on ? '' : 'none';
  }

  private tick = 0;

  /** Draw the telescope's picture (every other frame) and place the eyepiece; call every frame before the stage renders. */
  render(): void {
    const r = this.stage.renderer;
    if (!r || !this.enabled) return;
    const draw = this.tick++ % 2 === 0;
    const scene = this.stage.scene;
    // place the eyepiece in the lower left corner, a fixed size on the screen
    const cam = this.stage.camera;
    const el = r.domElement;
    const hPx = Math.max(1, el.clientHeight);
    const wPx = Math.max(1, el.clientWidth);
    const d = 0.3;
    const halfH = d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const halfW = halfH * cam.aspect;
    const radius = ((EYEPIECE_PX / 2) / hPx) * 2 * halfH;
    const mx = (this.leftPx / wPx) * 2 * halfW;
    const my = (MARGIN_PX / hPx) * 2 * halfH;
    this.holder.position.set(-halfW + mx + radius * 1.09, -halfH + my + radius * 1.09 + (26 / hPx) * 2 * halfH, -d);
    this.holder.scale.setScalar(radius);
    if (!draw) return;
    // the picture
    const savedFog = scene.fog;
    const savedAuto = r.shadowMap.autoUpdate;
    this.holder.visible = false;
    if (this.fogged) scene.fog = this.fogThick;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.render(scene, this.camera);
    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = savedAuto;
    scene.fog = savedFog;
    this.holder.visible = true;
  }

  dispose(): void {
    this.label.dispose();
    this.stage.camera.remove(this.holder);
    if (!this.cameraWasInScene) this.stage.scene.remove(this.stage.camera);
    this.rt.dispose();
    this.disc.geometry.dispose();
    this.ring.geometry.dispose();
    (this.disc.material as THREE.Material).dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

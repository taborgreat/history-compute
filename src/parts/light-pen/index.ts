/**
 * The light gun and the light pen (born at G1 with SAGE's light gun; the same
 * part is I2's light pen on the TX-2). Its PartSpec 'light-pen' is in spec.ts.
 *
 * A photocell aimed at a point-plotting CRT (a CrtFace in 'points' mode, from
 * src/parts/crt). It fires when the beam draws a point under its aperture, and
 * the computer decides WHAT was picked from the timing: what it was drawing
 * when the pulse arrived. The pointer only decides where the pen is held.
 *
 * Headless (model.ts):
 *
 *   import { LightPen, LIGHT_GUN_SAGE, LIGHT_PEN_1960S } from '../../parts/light-pen';
 *   const pen = new LightPen<MyItem>(sim, LIGHT_PEN_1960S);      // or LIGHT_GUN_SAGE, or your own options
 *   const stop = pen.watch(face, (t) => myDisplay.drawingAt(t));  // the computer's side: what it drew at time t
 *   pen.aimAt(x, y);            // face units, the same −1..1 as face.plot(x, y); aimAt(null) takes it away
 *   pen.pull();                 // a gun: arm until the next flash it sees; a pen ('every') is always live
 *   pen.release();              // a gun let go without a pick
 *   pen.hit.on((h) => …);       // { t, flashT, seq, x, y, item }: the pulse's time, the flash that fired it,
 *                               // its place in the drawing order, the coordinates being plotted, your item
 *   pen.flag / pen.clearFlag()  // the computer's light-pen flip-flop (the PDP-1's status bit 0)
 *   pen.photocell               // a boolSignal for the Wire lens: high for `pulse` µs per hit
 *   pen.flashed.on((f) => …)    // every flash on the face, with `seen`: for Paper rows and Inside views
 *   pen.sees(x, y)              // inside the aperture now? (the optics, not the selection)
 *
 * Options (LightPenOptions): kind 'gun' | 'pen'; aperture (face units, radius);
 * latency and pulse (µs); threshold (0–1: SAGE's gun fired only on
 * high-intensity spots); mode 'once' (a trigger pull, one pick) | 'every'.
 *
 * `watch` listens to the face's `plotted` emitter (one listener per pen per
 * face) and stops when the pen stops watching it. A display that plots some
 * other way can call `pen.flash(x, y, intensity)`.
 * The crt view's `faceToWorld(x, y)` and `faceNormal()` give the view below
 * its `faceToWorld` and `faceNormal`.
 *
 * Look (view.ts):
 *
 *   import { buildLightPenView } from '../../parts/light-pen/view';
 *   const v = buildLightPenView(stage, pen, {
 *     look: 'sage-gun' | 'pen',          // SAGE's pistol with its red aiming light, or a slim 1960s pen
 *     faceToWorld: (x, y) => worldPoint, // where face point (x, y) is in the world (for aiming the model)
 *     faceNormal: () => worldDirection,  // the face's outward normal (default +z)
 *     rest: { position, rotation },      // where it lies when not held to the screen (world)
 *     cableFrom: [x, y, z],              // the cable's other end (world), optional
 *     scale: 1,                          // 0.5 for a half-size console
 *   });
 *   stage.root.add(v.object); v.update() every frame; v.setInside(on) from stage.onMode.
 *   Inside: the casing goes clear, the photocell shows, and a cone shows the patch it sees.
 */
export * from './model';
export { spec } from './spec';
